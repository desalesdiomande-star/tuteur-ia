import type { MetadataRoute } from "next";

/** Installation sur l'écran d'accueil : mêmes couleurs que le thème (jaune MTN, fond blanc cassé). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Tuteur IA",
    short_name: "Tuteur",
    description: "Votre tuteur personnel : cours, révisions et évaluations.",
    lang: "fr",
    start_url: "/",
    display: "standalone",
    background_color: "#f8f7f2",
    theme_color: "#f3c600",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
