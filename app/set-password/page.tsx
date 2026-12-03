"use client";

import { useActionState } from "react";
import Link from "next/link";
import { updatePassword, type AuthActionState } from "@/app/actions/auth";
import { SubmitButton } from "@/app/ui/SubmitButton";

const initialState: AuthActionState = {};

export default function SetPasswordPage() {
  const [state, formAction] = useActionState(updatePassword, initialState);
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="brand auth-brand" href="/"><span className="brand-mark">t.</span><span>tuteur<span className="brand-period">.</span></span></Link>
        <p className="challenge-tag auth-challenge-tag"><span /> DANS LE CADRE DU CHALLENGE MTN</p>
        <p className="eyebrow">SÉCURITÉ DU COMPTE</p>
        <h1>Choisissez un<br />nouveau mot de passe.</h1>
        <p className="auth-copy">Utilisez au moins 8 caractères. Vous pourrez ensuite continuer vos révisions.</p>
        <form action={formAction} className="form-stack auth-form">
          <label className="field">
            <span>Nouveau mot de passe</span>
            <input type="password" name="password" autoComplete="new-password" minLength={8} required />
          </label>
          <label className="field">
            <span>Confirmer le mot de passe</span>
            <input type="password" name="confirmPassword" autoComplete="new-password" minLength={8} required />
          </label>
          {state.error ? <p className="form-message form-error" role="alert">{state.error}</p> : null}
          <SubmitButton pendingLabel="Mise à jour…">Enregistrer le mot de passe <span aria-hidden="true">→</span></SubmitButton>
        </form>
      </section>
    </main>
  );
}
