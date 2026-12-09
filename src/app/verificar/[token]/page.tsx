"use client";

import { verifyEmail } from "@/lib/account";
import { ApiError, errorMessage } from "@/lib/api";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type Outcome = { kind: "pending" } | { kind: "verified" } | { kind: "invalid" } | { kind: "error"; message: string };

/**
 * Public page of the email verification link: activates the account as soon as it loads.
 * Needs no session. The token is read from the route and only sent in the request body;
 * it is never rendered or logged.
 */
export default function VerifyEmailPage() {
  const params = useParams<{ token: string }>();
  const token = (Array.isArray(params.token) ? params.token[0] : params.token) ?? "";
  const [outcome, setOutcome] = useState<Outcome>({ kind: "pending" });
  // A token is single use: the effect may run twice (StrictMode), the POST must not.
  const request = useRef<{ token: string; done: Promise<Outcome> } | null>(null);

  useEffect(() => {
    let active = true;
    const previous = request.current;
    const pending = previous && previous.token === token ? previous : { token, done: verify(token) };
    request.current = pending;
    void pending.done.then((result) => {
      if (active) setOutcome(result);
    });
    return () => {
      active = false;
    };
  }, [token]);

  if (outcome.kind === "pending") return <div className="loading-state" role="status"><span className="spinner" /> Activando tu cuenta…</div>;

  if (outcome.kind === "verified") {
    return (
      <section className="public-card public-notice">
        <CheckCircle2 size={36} className="invitation-done-icon" aria-hidden="true" />
        <h1>Cuenta activada</h1>
        <p>Tu correo quedó confirmado. Ya puedes entrar con tu correo y tu contraseña.</p>
        <Link href="/login" className="button primary public-action">Iniciar sesión <ArrowRight size={16} /></Link>
      </section>
    );
  }

  if (outcome.kind === "invalid") {
    return (
      <section className="public-card public-notice">
        <h1>Enlace inválido o vencido</h1>
        <p>El enlace ya se usó o venció. Inicia sesión con tu correo y tu contraseña para pedir otro.</p>
        <Link href="/login" className="button primary public-action">Pedir otro <ArrowRight size={16} /></Link>
      </section>
    );
  }

  return (
    <section className="public-card public-notice">
      <h1>No pudimos activar tu cuenta</h1>
      <p>{outcome.message}</p>
      <Link href="/login" className="button primary public-action">Iniciar sesión <ArrowRight size={16} /></Link>
    </section>
  );
}

/** 429 is the rate limit; any other 4xx (404 unknown, used or expired; 422 malformed) means the link is not usable. */
async function verify(token: string): Promise<Outcome> {
  if (!token) return { kind: "invalid" };
  try {
    await verifyEmail(token);
    return { kind: "verified" };
  } catch (caught) {
    if (caught instanceof ApiError && caught.status >= 400 && caught.status < 500 && caught.status !== 429) {
      return { kind: "invalid" };
    }
    return { kind: "error", message: errorMessage(caught) };
  }
}
