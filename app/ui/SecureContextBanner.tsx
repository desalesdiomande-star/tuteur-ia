"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};
const isInsecure = () => !window.isSecureContext;
const serverSnapshot = () => false;

/** Avertit si la page est ouverte hors contexte sécurisé (ex. http://192.168.x.x) : micro et chiffrement navigateur indisponibles. */
export function SecureContextBanner() {
  const insecure = useSyncExternalStore(subscribe, isInsecure, serverSnapshot);
  if (!insecure) return null;
  return (
    <div className="notice notice-error secure-context-banner" role="alert">
      Cette page n’est pas ouverte dans un contexte sécurisé : le micro et certaines fonctions sont désactivés.
      Ouvre l’application via <strong>https://</strong> ou <strong>http://localhost:3000</strong>.
    </div>
  );
}
