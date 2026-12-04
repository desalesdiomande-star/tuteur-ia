import { AppShell } from "@/app/ui/AppShell";

export default function Loading() {
  return (
    <AppShell>
      <div className="page-loading" role="status" aria-live="polite">
        <span className="page-loading-bar" aria-hidden="true" />
        <span className="page-loading-bar short" aria-hidden="true" />
        <span className="page-loading-block" aria-hidden="true" />
        <span className="visually-hidden">Chargement…</span>
      </div>
    </AppShell>
  );
}
