"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { MoreIcon } from "@/app/ui/icons";

export type ActionMenuItem = { label: string; icon?: ReactNode; tone?: "danger"; onSelect: () => void };

/**
 * Menu « ⋯ » accessible au clavier (motif « menu button ») :
 * Entrée / Espace / Flèche bas ouvrent sur le premier élément, Flèche haut sur le dernier ;
 * flèches, Début / Fin pour naviguer ; Échap ferme et rend le focus au bouton ; Tab ou clic extérieur ferment.
 * Choisir un élément ferme le menu, rend le focus au bouton (point de retour des fenêtres), puis lance l'action.
 */
export function ActionMenu({ label, items, className = "" }: { label: string; items: ActionMenuItem[]; className?: string }) {
  const [open, setOpen] = useState(false);
  const [focusIndex, setFocusIndex] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]")[focusIndex]?.focus();
  }, [open, focusIndex]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node) && !button.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  function show(index: number) { setFocusIndex(index); setOpen(true); }
  function close(returnFocus = true) { setOpen(false); if (returnFocus) button.current?.focus(); }

  function onButtonKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") { event.preventDefault(); show(0); }
    else if (event.key === "ArrowUp") { event.preventDefault(); show(items.length - 1); }
  }

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    const last = items.length - 1;
    if (event.key === "ArrowDown") { event.preventDefault(); setFocusIndex((index) => index === last ? 0 : index + 1); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setFocusIndex((index) => index === 0 ? last : index - 1); }
    else if (event.key === "Home") { event.preventDefault(); setFocusIndex(0); }
    else if (event.key === "End") { event.preventDefault(); setFocusIndex(last); }
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
    else if (event.key === "Tab") close(false);
  }

  return <div className={`action-menu ${className}`.trim()}>
    <button ref={button} type="button" className="action-menu-button" aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
      onClick={(event) => { event.preventDefault(); event.stopPropagation(); if (open) close(); else show(0); }} onKeyDown={onButtonKey}>
      <MoreIcon />
    </button>
    {open ? <div ref={menu} id={menuId} className="action-menu-list" role="menu" aria-label={label} onKeyDown={onMenuKey}>
      {items.map((item, index) => <button key={item.label} type="button" role="menuitem" tabIndex={index === focusIndex ? 0 : -1}
        className={`action-menu-item${item.tone === "danger" ? " is-danger" : ""}`}
        onClick={(event) => { event.preventDefault(); event.stopPropagation(); close(); item.onSelect(); }}>
        {item.icon}{item.label}
      </button>)}
    </div> : null}
  </div>;
}
