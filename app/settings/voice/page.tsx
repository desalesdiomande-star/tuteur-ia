import Link from "next/link";
import { AppShell } from "@/app/ui/AppShell";
import { VoiceConsentSettings } from "@/app/ui/VoiceConsentSettings";

export default function VoiceSettingsPage() {
  return (
    <AppShell>
      <div className="page-heading session-page-heading">
        <div><span className="eyebrow">PARAMÈTRES</span><h1>Confidentialité vocale</h1><p>Gère ton accord pour la transcription des séances.</p></div>
        <Link className="button button-secondary" href="/sessions">Retour aux séances</Link>
      </div>
      <VoiceConsentSettings />
    </AppShell>
  );
}
