"use client";

import { useActionState } from "react";
import { signIn, type AuthActionState } from "@/app/actions/auth";
import { SubmitButton } from "@/app/ui/SubmitButton";

const initialState: AuthActionState = {};

export default function LoginPage() {
  const [state, formAction] = useActionState(signIn, initialState);

  return (
    <main className="auth-page">
      <div className="auth-decoration auth-decoration-one" />
      <div className="auth-decoration auth-decoration-two" />
      <section className="auth-card">
        <a className="brand auth-brand" href="/login"><span className="brand-mark">t.</span><span>tuteur<span className="brand-period">.</span></span></a>
        <p className="challenge-tag auth-challenge-tag"><span /> DANS LE CADRE DU CHALLENGE MTN</p>
        <p className="eyebrow">BON RETOUR</p>
        <h1>Reprenez là où<br />vous en étiez.</h1>
        <p className="auth-copy">Connectez-vous à votre espace d’apprentissage personnel.</p>
        <form action={formAction} className="form-stack auth-form">
          <label className="field">
            <span>Adresse e-mail</span>
            <input type="email" name="email" autoComplete="email" required placeholder="vous@exemple.com" />
          </label>
          <label className="field">
            <span>Mot de passe</span>
            <input type="password" name="password" autoComplete="current-password" required />
          </label>
          {state.error ? <p className="form-message form-error" role="alert">{state.error}</p> : null}
          <SubmitButton pendingLabel="Connexion…">Se connecter <span aria-hidden="true">→</span></SubmitButton>
        </form>
        <p className="auth-footnote">Accès privé · Les inscriptions sont fermées</p>
      </section>
      <p className="auth-side-note">Apprendre devient plus simple<br />quand on avance ensemble.</p>
    </main>
  );
}
