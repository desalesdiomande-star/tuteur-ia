import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tuteur — votre espace d’apprentissage",
  description: "Organisez vos matières et avancez à votre rythme.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
