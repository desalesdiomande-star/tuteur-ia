"use client";

import { useFormStatus } from "react-dom";

type Props = {
  children: React.ReactNode;
  pendingLabel?: string;
  secondary?: boolean;
};

export function SubmitButton({ children, pendingLabel = "En cours…", secondary = false }: Props) {
  const { pending } = useFormStatus();
  return (
    <button className={secondary ? "button button-secondary" : "button button-primary"} disabled={pending}>
      {pending ? pendingLabel : children}
    </button>
  );
}
