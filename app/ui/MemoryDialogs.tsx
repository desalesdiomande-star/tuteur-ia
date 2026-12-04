"use client";

import { deleteMemory } from "@/app/actions/memories";
import { DeleteDialog } from "@/app/ui/DeleteDialog";

export function DeleteMemoryDialog({ memoryId, subjectId, conceptTitle }: { memoryId: string; subjectId: string; conceptTitle: string }) {
  return <DeleteDialog
    title={`Supprimer la mémoire de « ${conceptTitle} » ?`}
    consequences={[
      "Les erreurs observées et les points acquis de ce concept seront effacés.",
      "Le tuteur ne s’en servira plus en mode Réviser et Ciblé ; la mémoire sera recalculée après la prochaine évaluation du concept.",
    ]}
    triggerAriaLabel={`Supprimer la mémoire de ${conceptTitle}`}
    confirmLabel="Supprimer"
    successMessage="Mémoire supprimée."
    action={() => {
      const formData = new FormData();
      formData.set("memoryId", memoryId);
      formData.set("subjectId", subjectId);
      return deleteMemory({}, formData);
    }}
  />;
}
