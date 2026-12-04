import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider } from "@/app/ui/Toast";

export const metadata: Metadata = {
  title: "Tuteur — votre espace d’apprentissage",
  description: "Organisez vos matières et avancez à votre rythme.",
  applicationName: "Tuteur IA",
  appleWebApp: { title: "Tuteur", capable: true, statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#f3c600",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className="h-full antialiased">
      <body className="min-h-full"><ToastProvider>{children}</ToastProvider></body>
    </html>
  );
}
