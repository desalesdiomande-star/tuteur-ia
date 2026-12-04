"use client";

import { useState } from "react";
import { Modal } from "@/app/ui/Modal";
import { PdfUploader } from "@/app/ui/PdfUploader";
import { useToast } from "@/app/ui/Toast";
import { UploadIcon } from "@/app/ui/icons";

/** « + Importer un PDF » : le formulaire d'import s'ouvre dans une fenêtre, qui reste ouverte pendant l'envoi. */
export function UploadPdfDialog({ subjectId, userId }: { subjectId: string; userId: string }) {
  const notify = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return <>
    <button type="button" className="button button-primary button-small" aria-haspopup="dialog" onClick={() => setOpen(true)}><UploadIcon />Importer un PDF</button>
    <Modal open={open} title="Importer un PDF" description="Le document est stocké de façon privée puis indexé pour le tuteur."
      onClose={() => { if (!busy) setOpen(false); }}>
      <PdfUploader subjectId={subjectId} userId={userId} onBusyChange={setBusy} onFinished={notify} />
      {busy ? <p className="form-hint">Envoi en cours : la fenêtre pourra être fermée à la fin de l’envoi.</p> : null}
    </Modal>
  </>;
}
