"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export type AuthActionState = { error?: string };

const loginSchema = z.object({
  email: z.email({ error: "Saisissez une adresse e-mail valide." }).trim(),
  password: z.string().min(1, { error: "Saisissez votre mot de passe." }),
});

const passwordSchema = z
  .object({
    password: z.string().min(8, { error: "Le mot de passe doit contenir au moins 8 caractères." }),
    confirmPassword: z.string(),
  })
  .refine((values) => values.password === values.confirmPassword, {
    path: ["confirmPassword"],
    error: "Les mots de passe ne correspondent pas.",
  });

function field(formData: FormData, name: string) {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

export async function signIn(
  _previousState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const parsed = loginSchema.safeParse({
    email: field(formData, "email"),
    password: field(formData, "password"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Vérifiez les champs saisis." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);

  if (error) {
    if (error.code === "invalid_credentials") {
      return {
        error: "Identifiants non reconnus. Utilisez un utilisateur de Authentication → Users; le compte du tableau de bord Supabase n’est pas automatiquement un compte de l’application.",
      };
    }

    if (error.code === "email_not_confirmed") {
      return { error: "Cette adresse n’est pas encore confirmée dans Supabase Auth." };
    }

    if (error.status === 0) {
      return { error: "Supabase Auth est inaccessible. Vérifiez la connexion réseau et la configuration publique du projet." };
    }

    if (error.status === 429) {
      return { error: "Trop de tentatives. Patientez un peu avant de réessayer." };
    }

    return {
      error: `Supabase Auth a refusé la connexion (HTTP ${error.status}${error.code ? ` · ${error.code}` : ""}).`,
    };
  }

  redirect("/");
}

export async function updatePassword(
  _previousState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const parsed = passwordSchema.safeParse({
    password: field(formData, "password"),
    confirmPassword: field(formData, "confirmPassword"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Vérifiez les champs saisis." };
  }

  const supabase = await createClient();
  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  if (claimsError || !claims?.claims?.sub) redirect("/login");

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return { error: "Le mot de passe n’a pas pu être mis à jour. Réessayez." };

  redirect("/");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
