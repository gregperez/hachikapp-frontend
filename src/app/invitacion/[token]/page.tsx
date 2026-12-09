"use client";

import { PasswordPolicy, visiblePasswordChecks } from "@/components/password-policy";
import { Notice } from "@/components/ui";
import { acceptInvitation } from "@/lib/access";
import { ApiError, errorMessage } from "@/lib/api";
import { usePasswordMinLength } from "@/lib/password-policy";
import { ArrowRight, CheckCircle2, KeyRound } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { FormEvent, useState } from "react";

/** Same text for an unknown, used, expired or revoked link: the page never tells them apart. */
const LINK_GONE = "Este enlace ya fue usado o venció. Pide una nueva invitación al dueño de la mascota.";
const POLICY_UNMET = "La contraseña no cumple los requisitos indicados.";
const MISMATCH = "La confirmación no coincide con la contraseña.";

/**
 * Public page of the walker invitation link: the walker picks the password of the account the
 * owner's invitation created. Needs no session. The token is read from the route and only sent
 * in the request body; it is never rendered or logged.
 */
export default function InvitationPage() {
  const params = useParams<{ token: string }>();
  const token = (Array.isArray(params.token) ? params.token[0] : params.token) ?? "";

  const passwordMinLength = usePasswordMinLength();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [activated, setActivated] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    setError("");
    if (!visiblePasswordChecks(password, "", "", passwordMinLength).valid) {
      setError(POLICY_UNMET);
      return;
    }
    if (password !== confirmation) {
      setError(MISMATCH);
      return;
    }
    setSending(true);
    try {
      await acceptInvitation(token, password);
      setPassword("");
      setConfirmation("");
      setActivated(true);
    } catch (caught) {
      setError(invitationError(caught));
    } finally {
      setSending(false);
    }
  }

  if (activated) {
    return (
      <section className="public-card public-notice">
        <CheckCircle2 size={36} className="invitation-done-icon" aria-hidden="true" />
        <h1>Cuenta activada</h1>
        <p>Ya puedes entrar con tu correo y la contraseña que elegiste.</p>
        <Link href="/login" className="button primary public-action">Iniciar sesión <ArrowRight size={16} /></Link>
      </section>
    );
  }

  return (
    <section className="public-card invitation">
      <h1>Crea tu contraseña</h1>
      <p>Te invitaron a Hachikapp para pasear a una mascota. Elige una contraseña para activar tu cuenta.</p>
      <Notice message={error} kind="error" />
      <form className="public-form" onSubmit={submit} noValidate>
        <label htmlFor="invitation-password">Contraseña</label>
        <input
          id="invitation-password"
          type="password"
          value={password}
          maxLength={128}
          autoComplete="new-password"
          onChange={(event) => setPassword(event.target.value)}
        />
        <label htmlFor="invitation-confirmation">Confirmar contraseña</label>
        <input
          id="invitation-confirmation"
          type="password"
          value={confirmation}
          maxLength={128}
          autoComplete="new-password"
          onChange={(event) => setConfirmation(event.target.value)}
        />
        <PasswordPolicy password={password} minLength={passwordMinLength} />
        <button type="submit" className="button primary public-action" disabled={sending}>
          {sending ? <><span className="spinner" /> Activando…</> : <><KeyRound size={16} /> Activar mi cuenta</>}
        </button>
      </form>
    </section>
  );
}

/** 422 is the server's password policy and 429 its rate limit; any other 4xx means the link is no longer valid. */
function invitationError(caught: unknown): string {
  if (caught instanceof ApiError && caught.status >= 400 && caught.status < 500 && caught.status !== 422 && caught.status !== 429) {
    return LINK_GONE;
  }
  return errorMessage(caught);
}
