"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/client";

const MAX_PDF_BYTES = 20 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;
const INGEST_TIMEOUT_MS = 75_000;
const UPLOAD_WATCHDOG_MS = 90_000;
const pdfFileSchema = z.file()
  .min(1, "Le fichier PDF est vide.")
  .max(MAX_PDF_BYTES, "Le fichier dépasse la limite de 20 Mo.")
  .refine((file) => !file.type || file.type === "application/pdf", "Le type MIME doit être application/pdf.")
  .refine((file) => file.name.toLowerCase().endsWith(".pdf"), "Le nom du fichier doit se terminer par .pdf.");

type Props = { subjectId: string; userId: string };

function sha256Hex(bytes: ArrayBuffer) {
  return crypto.subtle.digest("SHA-256", bytes).then((digest) =>
    Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(""),
  );
}

function withTimeout<T>(promise: PromiseLike<T>, timeoutMs: number, action: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    Promise.resolve(promise),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`timeout:${action}`)), timeoutMs);
    }),
  ]).finally(() => clearTimeout(timer!));
}

export function PdfUploader({ subjectId, userId, onBusyChange, onFinished }: Props & {
  /** Envoi en cours (la fenêtre qui contient le formulaire ne doit pas se fermer). */
  onBusyChange?: (busy: boolean) => void;
  /** Fin de l'envoi : message de succès ou d'erreur (toast). */
  onFinished?: (kind: "success" | "error", message: string) => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const wasUploading = useRef(false);
  const report = useRef({ onBusyChange, onFinished, message, error });
  useEffect(() => { report.current = { onBusyChange, onFinished, message, error }; });
  useEffect(() => {
    const { onBusyChange: busyChanged, onFinished: finished, message: lastMessage, error: lastError } = report.current;
    busyChanged?.(isUploading);
    if (wasUploading.current && !isUploading) {
      if (lastError) finished?.("error", lastError);
      else if (lastMessage) finished?.("success", lastMessage);
    }
    wasUploading.current = isUploading;
  }, [isUploading]);

  function validateFile(selected: File | null) {
    setFile(selected);
    setError("");
    setMessage("");
    if (!selected) return;
    const result = pdfFileSchema.safeParse(selected);
    if (!result.success) setError(result.error.issues[0]?.message ?? "Fichier PDF invalide.");
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");

    const safeIds = z.object({ subjectId: z.uuid(), userId: z.uuid() }).safeParse({ subjectId, userId });
    const validFile = file ? pdfFileSchema.safeParse(file) : null;
    if (!safeIds.success) return setError("Cette matière n’est pas valide. Actualisez la page.");
    if (!validFile?.success) return setError(validFile?.error.issues[0]?.message ?? "Choisissez un fichier PDF.");

    setIsUploading(true);
    setMessage("Vérification du fichier et recherche de doublons…");
    void (async () => {
      let phase = "la préparation du fichier";
      const watchdog = setTimeout(() => {
        setIsUploading(false);
        setError(`Le chargement a dépassé 90 secondes pendant ${phase}. Actualisez la liste des documents avant de réessayer.`);
      }, UPLOAD_WATCHDOG_MS);
      try {
      const supabase = createClient();
      phase = "la vérification des traitements en cours";
      const { data: activeDocument, error: activeDocumentError } = await withTimeout(supabase
        .from("documents")
        .select("id")
        .eq("user_id", userId)
        .eq("status", "processing")
        .limit(1)
        .maybeSingle(), REQUEST_TIMEOUT_MS, phase);
      if (activeDocumentError) {
        setError("Impossible de vérifier si un autre document est en cours. Réessayez.");
        return;
      }
      if (activeDocument) {
        setError("Un autre document est déjà en traitement. Attendez sa fin avant d’en importer un nouveau.");
        return;
      }

      phase = "la préparation du fichier";
      const digest = await sha256Hex(await file!.arrayBuffer());

      phase = "la vérification des doublons";
      const { data: existing, error: lookupError } = await withTimeout(supabase
        .from("documents")
        .select("id,status")
        .eq("user_id", userId)
        .eq("sha256", digest)
        .maybeSingle(), REQUEST_TIMEOUT_MS, phase);

      if (lookupError) {
        setError(`Impossible de vérifier les doublons (code ${lookupError.code || "inconnu"}). Actualisez la page puis réessayez.`);
        return;
      }

      if (existing) {
        setMessage(existing.status === "failed"
          ? "Ce PDF est déjà enregistré. Utilisez Réessayer dans la liste des documents."
          : `Ce PDF existe déjà (état : ${existing.status}). Aucun doublon n’a été importé.`);
        setFile(null);
        if (inputRef.current) inputRef.current.value = "";
        router.refresh();
        return;
      }

      const documentId = crypto.randomUUID();
      const storagePath = `${userId}/${subjectId}/${documentId}.pdf`;
      phase = "l’envoi vers le stockage privé";
      setMessage("Envoi du PDF vers le stockage privé…");
      const { error: storageError } = await withTimeout(supabase.storage
        .from("coursematerials")
        .upload(storagePath, file!, { contentType: "application/pdf", upsert: false }), 45_000, phase);

      if (storageError) {
        const reason = storageError.statusCode === "403"
          ? "accès refusé par la politique Storage (vérifiez la session et le dossier utilisateur)"
          : storageError.statusCode === "413"
            ? "fichier trop volumineux pour la limite du bucket"
            : `erreur Storage ${storageError.statusCode || "inconnue"}`;
        setError(`L’envoi a échoué : ${reason}.`);
        return;
      }

      phase = "l’enregistrement du document";
      setMessage("Enregistrement du document…");
      const { error: insertError } = await withTimeout(supabase.from("documents").insert({
        id: documentId,
        user_id: userId,
        subject_id: subjectId,
        file_name: file!.name,
        mime_type: file!.type,
        storage_path: storagePath,
        sha256: digest,
        file_size_bytes: file!.size,
        status: "pending",
        error_message: null,
      }), REQUEST_TIMEOUT_MS, phase);

      if (insertError) {
        await supabase.storage.from("coursematerials").remove([storagePath]);
        if (insertError.code === "23505") {
          setMessage("Ce PDF vient d’être importé ailleurs dans votre espace. Aucun doublon n’a été conservé.");
          router.refresh();
          return;
        }
        setError(`Le fichier est stocké, mais sa fiche n’a pas pu être créée (code ${insertError.code || "inconnu"}).`);
        return;
      }

      phase = "l’indexation du PDF";
      setMessage("PDF envoyé. Vérification et indexation en cours…");
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";

      try {
        const response = await withTimeout(fetch("/api/documents/ingest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ documentId }),
        }), INGEST_TIMEOUT_MS, phase);
        const result = await response.json().catch(() => null) as { error?: string; duplicate?: boolean } | null;

        if (!response.ok) {
          if (response.status !== 429) {
            await supabase.from("documents").update({
              status: "failed",
              error_message: result?.error ?? "Le traitement a échoué. Vous pouvez réessayer.",
              updated_at: new Date().toISOString(),
            }).eq("id", documentId).eq("status", "pending");
          }
          setError(result?.error ?? "Le traitement a échoué. Réessayez depuis la liste des documents.");
        } else if (result?.duplicate) {
          setMessage("Ce PDF était déjà indexé. Le fichier importé en double a été retiré.");
        } else {
          setMessage("Traitement terminé. Consultez le statut dans la liste des documents.");
        }
      } catch {
        await supabase.from("documents").update({
          status: "failed",
          error_message: "La connexion au traitement a été interrompue. Réessayez.",
          updated_at: new Date().toISOString(),
        }).eq("id", documentId).eq("status", "pending");
        setError("La réponse du serveur a été interrompue. Actualisez la liste avant de réessayer.");
      } finally {
        router.refresh();
      }
      } catch {
        setError(`L’opération a échoué ou expiré pendant ${phase}. Actualisez la page avant de réessayer.`);
      } finally {
        clearTimeout(watchdog);
        setIsUploading(false);
      }
    })();
  }

  return (
    <form className="pdf-uploader" onSubmit={upload}>
      <label className="field">
        <span>Fichier PDF <small>20 Mo maximum</small></span>
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,application/pdf"
          aria-describedby="pdf-upload-help"
          onChange={(event) => validateFile(event.currentTarget.files?.[0] ?? null)}
        />
      </label>
      <p id="pdf-upload-help" className="upload-help">PDF uniquement · stockage privé · taille maximale 20 Mo</p>
      {file && !error ? <p className="selected-file">{file.name} <span>{(file.size / 1024 / 1024).toFixed(1)} Mo</span></p> : null}
      {error ? <p className="form-message form-error" role="alert">{error}</p> : null}
      {message ? <p className="form-message form-success" role="status">{message}</p> : null}
      <button className="button button-primary" type="submit" disabled={isUploading || !file || Boolean(error)}>
        {isUploading ? "Import en cours…" : "Importer un PDF"} <span aria-hidden="true">↑</span>
      </button>
    </form>
  );
}
