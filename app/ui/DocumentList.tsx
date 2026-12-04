"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { archiveDocument } from "@/app/actions/documents";
import { DeleteDialog } from "@/app/ui/DeleteDialog";
import { ArchiveIcon } from "@/app/ui/icons";

export type SubjectDocument = {
  id: string;
  file_name: string;
  status: "pending" | "processing" | "ready" | "failed" | "archived";
  file_size_bytes: number | null;
  created_at: string;
  error_message: string | null;
};

const statusLabels: Record<SubjectDocument["status"], string> = {
  pending: "En attente",
  processing: "Indexation",
  ready: "Prêt",
  failed: "Échec",
  archived: "Archivé",
};

function ArchiveButton({ document, subjectId }: { document: SubjectDocument; subjectId: string }) {
  return <DeleteDialog
    title={`Archiver « ${document.file_name} » ?`}
    consequences={[
      "Le document passe à l’état « Archivé » : il n’est plus proposé pour rattacher des concepts ni pour en proposer de nouveaux.",
      "Le fichier n’est pas effacé et reste téléchargeable.",
    ]}
    triggerLabel="Archiver"
    triggerClassName="document-action"
    triggerAriaLabel={`Archiver ${document.file_name}`}
    icon={<ArchiveIcon />}
    confirmLabel="Archiver"
    busyLabel="Archivage…"
    successMessage="Document archivé."
    action={() => {
      const formData = new FormData();
      formData.set("documentId", document.id);
      formData.set("subjectId", subjectId);
      return archiveDocument({}, formData);
    }}
  />;
}

function DocumentRow({ document, subjectId }: { document: SubjectDocument; subjectId: string }) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState("");

  function download() {
    setError("");
    startTransition(async () => {
      const response = await fetch(`/api/documents/signed-url?documentId=${encodeURIComponent(document.id)}`, { cache: "no-store" });
      const result = await response.json().catch(() => null) as { url?: string; error?: string } | null;
      if (!response.ok || !result?.url) {
        setError(result?.error ?? "Le lien de téléchargement n’a pas pu être créé.");
        return;
      }
      window.location.assign(result.url);
    });
  }

  function retry() {
    setError("");
    startTransition(async () => {
      try {
        const response = await fetch("/api/documents/ingest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ documentId: document.id }),
        });
        const result = await response.json().catch(() => null) as { error?: string } | null;
        if (!response.ok) setError(result?.error ?? "La reprise a échoué.");
      } catch {
        setError("Le serveur n’a pas répondu. Réessayez dans un instant.");
      } finally {
        router.refresh();
      }
    });
  }

  const size = document.file_size_bytes === null
    ? "Taille inconnue"
    : document.file_size_bytes < 1024 * 1024
      ? `${Math.max(1, Math.round(document.file_size_bytes / 1024))} Ko`
      : `${(document.file_size_bytes / 1024 / 1024).toFixed(1)} Mo`;
  const visibleError = error || document.error_message;

  return (
    <article className="document-row">
      <div className="document-file-icon" aria-hidden="true">PDF</div>
      <div className="document-main">
        <strong className="document-name" title={document.file_name}>{document.file_name}</strong>
        <span className="document-meta">{size} · {new Date(document.created_at).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })}</span>
        {visibleError ? <span className="document-error" role={error ? "alert" : undefined}>{visibleError}</span> : null}
      </div>
      <span className={`document-status status-${document.status}`}><i />{statusLabels[document.status]}</span>
      <div className="document-actions">
        <button className="document-action" type="button" disabled={busy} onClick={download}>Télécharger</button>
        {document.status === "failed" ? <button className="document-action" type="button" disabled={busy} onClick={retry}>{busy ? "Reprise…" : "Réessayer"}</button> : null}
        {document.status !== "archived" ? <ArchiveButton document={document} subjectId={subjectId} /> : null}
      </div>
    </article>
  );
}

export function DocumentList({ documents, subjectId }: { documents: SubjectDocument[]; subjectId: string }) {
  if (documents.length === 0) {
    return <div className="empty-card compact-empty"><span className="empty-icon">PDF</span><h2>Aucun document importé.</h2><p>Ajoutez un PDF pour le rendre consultable dans cette matière.</p></div>;
  }

  return <div className="document-list">{documents.map((document) => <DocumentRow key={document.id} document={document} subjectId={subjectId} />)}</div>;
}
