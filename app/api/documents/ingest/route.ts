import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { stepForStatus } from "@/lib/server/api-error";
import {
  anythingLLMDiagnostic,
  AnythingLLMFailure,
  anythingRequest,
  safeAnythingLLMResponseMessage,
} from "@/lib/anythingllm/threads";
import { consumePdfIngestAttempt } from "@/lib/server/rate-limit";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 120;

const MAX_PDF_BYTES = 20 * 1024 * 1024;
const requestSchema = z.object({ documentId: z.uuid() });
const documentSchema = z.object({
  id: z.uuid(),
  user_id: z.uuid(),
  subject_id: z.uuid(),
  file_name: z.string().min(1),
  storage_path: z.string().min(1),
  sha256: z.string().length(64),
  file_size_bytes: z.number().int().positive().nullable(),
  status: z.enum(["pending", "processing", "ready", "failed", "archived"]),
  updated_at: z.string(),
});
const workspaceResponseSchema = z.object({ workspace: z.object({ slug: z.string().min(1) }) });
const uploadResponseSchema = z.object({
  success: z.boolean(),
  error: z.string().nullable().optional(),
  documents: z.array(z.unknown()).optional(),
});
const searchResponseSchema = z.object({
  results: z.array(z.object({
    text: z.string(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })).default([]),
});

class IngestError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ step: stepForStatus(status), message, error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

function safeFailureMessage(error: unknown) {
  if (error instanceof AnythingLLMFailure) {
    if (error.kind === "empty-proof") {
      return "Le document ne contient pas de texte exploitable : la recherche de preuve n’a renvoyé aucun passage.";
    }
    if (error.kind === "network") {
      return "Instance AnythingLLM injoignable (réseau ou délai dépassé). Vérifiez la connexion au service puis réessayez.";
    }
    if (error.httpStatus === 401 || error.httpStatus === 403) {
      return `Clé API AnythingLLM refusée (HTTP ${error.httpStatus}). Vérifiez les accès configurés côté serveur.`;
    }
    if (error.httpStatus === 502 || error.httpStatus === 503 || error.httpStatus === 504) {
      return "AnythingLLM est indisponible ou surchargé. Attends 1 à 2 minutes puis clique sur Réessayer.";
    }
    if (error.httpStatus !== null && error.httpStatus >= 500) {
      return `Erreur côté AnythingLLM (HTTP ${error.httpStatus}). Réessayez plus tard.`;
    }
    if (error.kind === "config") {
      return "La configuration serveur AnythingLLM est manquante ou invalide.";
    }
    return `AnythingLLM a échoué à l’étape « ${error.step} »${error.httpStatus === null ? "" : ` (HTTP ${error.httpStatus})`}.`;
  }

  return error instanceof IngestError
    ? error.message
    : "Le traitement du document a échoué. Actualisez la liste puis réessayez.";
}

function logAnythingLLMFailure(error: AnythingLLMFailure) {
  console.error("PDF ingestion: échec AnythingLLM", {
    step: error.step,
    httpStatus: error.httpStatus,
    responseMessage: safeAnythingLLMResponseMessage(error.responseMessage, "Aucun détail d’erreur."),
    ...anythingLLMDiagnostic(),
  });
}

async function markFailed(supabase: Awaited<ReturnType<typeof createClient>>, documentId: string, message: string) {
  await supabase.from("documents").update({
    status: "failed",
    error_message: message.slice(0, 2000),
    updated_at: new Date().toISOString(),
  }).eq("id", documentId);
}

async function pause(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function anythingRequestWithRetry(
  path: string,
  init: RequestInit,
  timeoutMs: number,
  step: Parameters<typeof anythingRequest>[3],
) {
  const retryDelays = [5_000, 15_000];

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await anythingRequest(path, init, timeoutMs, step);
    } catch (error) {
      const retryable = error instanceof AnythingLLMFailure
        && error.kind === "http"
        && (error.httpStatus === 502 || error.httpStatus === 503 || error.httpStatus === 504);

      if (!retryable || attempt >= retryDelays.length) throw error;
      await pause(retryDelays[attempt]!);
    }
  }
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  const userId = z.uuid().safeParse(claims?.claims?.sub);

  if (claimsError || !userId.success) return jsonError("Authentification requise.", 401);

  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return jsonError("Corps JSON invalide.", 400);
  }

  const parsedInput = requestSchema.safeParse(input);
  if (!parsedInput.success) return jsonError("Identifiant de document invalide.", 400);

  const { data: rawDocument, error: documentError } = await supabase
    .from("documents")
    .select("id,user_id,subject_id,file_name,storage_path,sha256,file_size_bytes,status,updated_at")
    .eq("id", parsedInput.data.documentId)
    .eq("user_id", userId.data)
    .maybeSingle();

  const parsedDocument = documentSchema.safeParse(rawDocument);
  if (documentError || !parsedDocument.success) return jsonError("Document introuvable.", 404);
  const document = parsedDocument.data;

  if (document.status === "ready") {
    return NextResponse.json({ status: "ready" }, { headers: { "Cache-Control": "no-store" } });
  }
  if (document.status === "archived") return jsonError("Un document archivé ne peut pas être réindexé.", 409);
  if (document.status === "processing" && Date.now() - new Date(document.updated_at).getTime() < 10 * 60_000) {
    return NextResponse.json({ status: "processing" }, { status: 202, headers: { "Cache-Control": "no-store" } });
  }

  const { data: activeDocument, error: activeDocumentError } = await supabase
    .from("documents")
    .select("id,updated_at")
    .eq("user_id", userId.data)
    .eq("status", "processing")
    .neq("id", document.id)
    .limit(1)
    .maybeSingle();
  if (activeDocumentError) return jsonError("Impossible de vérifier les traitements en cours. Réessayez.", 503);
  if (activeDocument) {
    const activeIsStale = Date.now() - new Date(activeDocument.updated_at).getTime() >= 10 * 60_000;
    if (!activeIsStale) {
      return jsonError("Un autre document est déjà en traitement. Attendez sa fin avant d’en importer un nouveau.", 409);
    }

    const { data: staleReleased, error: staleUpdateError } = await supabase.from("documents").update({
      status: "failed",
      error_message: "Le traitement précédent a été interrompu. Vous pouvez réessayer.",
      updated_at: new Date().toISOString(),
    }).eq("id", activeDocument.id)
      .eq("status", "processing")
      .eq("updated_at", activeDocument.updated_at)
      .select("id")
      .maybeSingle();
    if (staleUpdateError) return jsonError("Un ancien traitement est bloqué et n’a pas pu être libéré. Réessayez.", 503);
    if (!staleReleased) {
      return jsonError("Un autre document est déjà en traitement. Attendez sa fin avant d’en importer un nouveau.", 409);
    }
  }

  const rate = consumePdfIngestAttempt(userId.data);
  if (!rate.allowed) {
    const message = `Limite d’import atteinte. Réessayez dans ${rate.retryAfterSeconds} secondes.`;
    await markFailed(supabase, document.id, message);
    return NextResponse.json({ step: "rate-limit", message, error: message, retryAfterSeconds: rate.retryAfterSeconds, limitType: "local" }, {
      status: 429,
      headers: { "Retry-After": String(rate.retryAfterSeconds), "Cache-Control": "no-store" },
    });
  }

  try {
    const expectedPrefix = `${userId.data}/${document.subject_id}/`;
    if (!document.storage_path.startsWith(expectedPrefix) || !document.storage_path.endsWith(".pdf")) {
      throw new IngestError("Le chemin Storage du PDF ne correspond pas à cette matière et à cet utilisateur.");
    }

    const { data: storedPdf, error: downloadError } = await supabase.storage
      .from("coursematerials")
      .download(document.storage_path);
    if (downloadError || !storedPdf) throw new IngestError("Le PDF n’a pas pu être téléchargé depuis le stockage privé.");

    const bytes = Buffer.from(await storedPdf.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_PDF_BYTES) {
      throw new IngestError("La taille du PDF est invalide ou dépasse la limite de 20 Mo.");
    }
    if (bytes.length < 5 || bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
      throw new IngestError("Le contenu du fichier ne possède pas la signature d’un PDF valide.");
    }

    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const { data: duplicate, error: duplicateError } = await supabase
      .from("documents")
      .select("id,status")
      .eq("user_id", userId.data)
      .eq("sha256", sha256)
      .neq("id", document.id)
      .limit(1)
      .maybeSingle();
    if (duplicateError) throw new IngestError("La vérification anti-doublon a échoué.");

    if (duplicate) {
      const { error: removeError } = await supabase.storage.from("coursematerials").remove([document.storage_path]);
      if (removeError) throw new IngestError("Un doublon existe déjà, mais son fichier temporaire n’a pas pu être retiré.");
      const { error: deleteError } = await supabase.from("documents").delete().eq("id", document.id);
      if (deleteError) throw new IngestError("Un doublon existe déjà. Le fichier temporaire a été retiré; actualisez la liste.");
      return NextResponse.json({ duplicate: true, documentId: duplicate.id, status: duplicate.status }, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    const processingTime = new Date().toISOString();
    const { data: claimedDocument, error: processingError } = await supabase.from("documents").update({
      status: "processing",
      error_message: null,
      sha256,
      file_size_bytes: bytes.byteLength,
      updated_at: processingTime,
    }).eq("id", document.id)
      .eq("status", document.status)
      .eq("updated_at", document.updated_at)
      .select("id")
      .maybeSingle();
    if (processingError?.code === "23505") {
      throw new IngestError("Un autre document est déjà en traitement. Attendez sa fin avant d’en importer un nouveau.", 409);
    }
    if (processingError) throw new IngestError("Le statut du document n’a pas pu passer à processing.");
    if (!claimedDocument) {
      return NextResponse.json({ status: "processing" }, { status: 202, headers: { "Cache-Control": "no-store" } });
    }

    const { data: subject, error: subjectError } = await supabase
      .from("subjects")
      .select("id,name,anythingllm_workspace_slug")
      .eq("id", document.subject_id)
      .eq("user_id", userId.data)
      .maybeSingle();
    if (subjectError || !subject) throw new IngestError("La matière associée au document est introuvable.");

    let workspaceSlug = subject.anythingllm_workspace_slug;
    if (!workspaceSlug) {
      const createResponse = await anythingRequestWithRetry("/v1/workspace/new", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `Tuteur-${subject.id}`,
          chatMode: "query",
          topN: 4,
          similarityThreshold: 0,
        }),
      }, 8_000, "création d’espace");
      const parsedWorkspace = workspaceResponseSchema.safeParse(createResponse);
      if (!parsedWorkspace.success) {
        throw new AnythingLLMFailure("création d’espace", "protocol", 200, "AnythingLLM n’a pas retourné de slug d’espace valide.");
      }
      workspaceSlug = parsedWorkspace.data.workspace.slug;

      const { error: saveWorkspaceError } = await supabase.from("subjects").update({
        anythingllm_workspace_slug: workspaceSlug,
        updated_at: new Date().toISOString(),
      }).eq("id", subject.id).eq("user_id", userId.data);
      if (saveWorkspaceError) throw new IngestError("L’espace AnythingLLM a été créé, mais son identifiant n’a pas pu être sauvegardé.");
    }

    const multipart = new FormData();
    multipart.append("file", new Blob([bytes], { type: "application/pdf" }), document.file_name);
    multipart.append("addToWorkspaces", workspaceSlug);
    const uploadResponse = await anythingRequestWithRetry("/v1/document/upload", {
      method: "POST",
      body: multipart,
    }, 30_000, "upload vers AnythingLLM");
    const parsedUpload = uploadResponseSchema.safeParse(uploadResponse);
    if (!parsedUpload.success) {
      throw new AnythingLLMFailure("upload vers AnythingLLM", "protocol", 200, "Réponse d’upload AnythingLLM invalide.");
    }
    if (!parsedUpload.data.success || !parsedUpload.data.documents?.length) {
      throw new AnythingLLMFailure(
        "ajout à l’espace",
        "protocol",
        200,
        safeAnythingLLMResponseMessage(parsedUpload.data.error, "AnythingLLM n’a pas confirmé l’ajout du document à l’espace."),
      );
    }

    let proofFound = false;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const searchResponse = await anythingRequestWithRetry(`/v1/workspace/${encodeURIComponent(workspaceSlug)}/vector-search`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: document.file_name, topN: 4, scoreThreshold: 0 }),
      }, 5_000, "recherche de preuve");
      const parsedSearch = searchResponseSchema.safeParse(searchResponse);
      if (!parsedSearch.success) {
        throw new AnythingLLMFailure("recherche de preuve", "protocol", 200, "Réponse de recherche AnythingLLM invalide.");
      }
      proofFound = parsedSearch.data.results.some((result) => {
        const title = result.metadata?.title;
        const source = result.metadata?.chunkSource;
        const belongsToPdf = [title, source].some((value) => typeof value === "string" && value.toLowerCase().includes(document.file_name.toLowerCase()));
        return belongsToPdf && result.text.trim().length > 0;
      });
      if (proofFound) break;
      if (attempt < 2) await pause(1500);
    }

    if (!proofFound) {
      throw new AnythingLLMFailure(
        "recherche de preuve",
        "empty-proof",
        200,
        "La recherche de preuve n’a renvoyé aucun passage texte associé au document après trois tentatives.",
      );
    }

    const { error: readyError } = await supabase.from("documents").update({
      status: "ready",
      error_message: null,
      updated_at: new Date().toISOString(),
    }).eq("id", document.id);
    if (readyError) throw new IngestError("La preuve de recherche est présente, mais le statut ready n’a pas pu être enregistré.");

    return NextResponse.json({ status: "ready" }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof AnythingLLMFailure) logAnythingLLMFailure(error);
    const message = safeFailureMessage(error);
    await markFailed(supabase, document.id, message);
    return jsonError(message, error instanceof IngestError ? error.status : 502);
  }
}
