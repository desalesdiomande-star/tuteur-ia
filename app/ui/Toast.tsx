"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

export type ToastKind = "success" | "error";
type ToastItem = { id: number; kind: ToastKind; message: string };
type Notify = (kind: ToastKind, message: string) => void;

const ToastContext = createContext<Notify>(() => {});

/** Notifications éphémères (succès / erreur), au-dessus des fenêtres modales (couche supérieure via popover). */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const region = useRef<HTMLDivElement>(null);

  const dismiss = useCallback((id: number) => setToasts((items) => items.filter((item) => item.id !== id)), []);
  const notify = useCallback<Notify>((kind, message) => {
    const id = nextId.current++;
    setToasts((items) => [...items.slice(-2), { id, kind, message }]);
    setTimeout(() => dismiss(id), kind === "error" ? 7_000 : 4_500);
  }, [dismiss]);

  // Remonte la zone au-dessus de la dernière fenêtre ouverte, pour qu'un toast ne soit jamais masqué.
  useEffect(() => {
    const element = region.current;
    if (!element || typeof element.showPopover !== "function") return;
    try {
      if (element.matches(":popover-open")) element.hidePopover();
      if (toasts.length) element.showPopover();
    } catch { /* navigateur sans popover : la zone reste affichée normalement */ }
  }, [toasts]);

  return <ToastContext.Provider value={notify}>
    {children}
    <div ref={region} className="toast-region" popover="manual">
      {toasts.map((toast) => <div key={toast.id} className={`toast toast-${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"}>
        <span>{toast.message}</span>
        <button type="button" className="toast-close" aria-label="Fermer la notification" onClick={() => dismiss(toast.id)}>
          <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
      </div>)}
    </div>
  </ToastContext.Provider>;
}

export function useToast() {
  return useContext(ToastContext);
}
