"use client";

import { PasswordPolicy, visiblePasswordChecks } from "@/components/password-policy";
import { Notice } from "@/components/ui";
import { resetPassword } from "@/lib/account";
import { ApiError, errorMessage } from "@/lib/api";
import { usePasswordMinLength } from "@/lib/password-policy";
import { ArrowRight, CheckCircle2, KeyRound } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { FormEvent, useState } from "react";

const POLICY_UNMET = "La contraseña no cumple los requisitos indicados.";
const MISMATCH = "La confirmación no coincide con la contraseña.";
const ERROR_ID = "reset-error";

type InvalidField = "password" | "confirmation" | null;

/**
 * Public page of the password reset link: the user picks a new password. Needs no session.
 * The token is read from the route and only sent in the request body; it is never rendered or logged.
 */
export default function ResetPasswordPage() {
  const params = useParams<{ token: string }>();
  const token = (Array.isArray(params.token) ? params.token[0] : params.token) ?? "";

  const passwordMinLength = usePasswordMinLength();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  /** The field the current error is about, if any: marked aria-invalid and pointed at the message. */
  const [invalidField, setInvalidField] = useState<InvalidField>(null);
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<"form" | "done" | "invalid">("form");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    setError("");
    setInvalidField(null);
    if (!visiblePasswordChecks(password, "", "", passwordMinLength).valid) {
      setError(POLICY_UNMET);
      setInvalidField("password");
      return;
    }
    if (password !== confirmation) {
      setError(MISMATCH);
      setInvalidField("confirmation");
      return;
    }
    setSending(true);
    try {
      await resetPassword(token, password);
      setPassword("");
      setConfirmation("");
      setOutcome("done");
    } catch (caught) {
      if (isLinkInvalid(caught)) {
        setPassword("");
        setConfirmation("");
        setOutcome("invalid");
      } else {
        setError(errorMessage(caught));
        // A 422 left here is the server's password policy.
        if (caught instanceof ApiError && caught.status === 422) setInvalidField("password");
      }
    } finally {
      setSending(false);
    }
  }

  if (outcome === "done") {
    return (
      <section className="public-card public-notice">
        <CheckCircle2 size={36} className="invitation-done-icon" aria-hidden="true" />
        <h1>Contraseña actualizada</h1>
        <p>Cerramos las sesiones abiertas de tu cuenta. Entra con tu correo y la nueva contraseña.</p>
        <Link href="/login" className="button primary public-action">Iniciar sesión <ArrowRight size={16} /></Link>
      </section>
    );
  }

  if (outcome === "invalid") {
    return (
      <section className="public-card public-notice">
        <h1>Enlace inválido o vencido</h1>
        <p>El enlace ya se usó o venció. Pide otro para elegir una nueva contraseña.</p>
        <Link href="/olvide-contrasena" className="button primary public-action">Pedir otro <ArrowRight size={16} /></Link>
      </section>
    );
  }

  return (
    <section className="public-card invitation">
      <h1>Elige una nueva contraseña</h1>
      <p>Al cambiarla cerraremos las sesiones abiertas de tu cuenta.</p>
      <Notice message={error} kind="error" role="alert" id={ERROR_ID} />
      <form className="public-form" onSubmit={submit} noValidate>
        <label htmlFor="reset-password">Nueva contraseña</label>
        <input
          id="reset-password"
          type="password"
          value={password}
          maxLength={128}
          autoComplete="new-password"
          {...fieldErrorProps(invalidField === "password")}
          onChange={(event) => setPassword(event.target.value)}
        />
        <label htmlFor="reset-confirmation">Confirmar contraseña</label>
        <input
          id="reset-confirmation"
          type="password"
          value={confirmation}
          maxLength={128}
          autoComplete="new-password"
          {...fieldErrorProps(invalidField === "confirmation")}
          onChange={(event) => setConfirmation(event.target.value)}
        />
        <PasswordPolicy password={password} minLength={passwordMinLength} />
        <button type="submit" className="button primary public-action" disabled={sending}>
          {sending ? <><span className="spinner" /> Guardando…</> : <><KeyRound size={16} /> Cambiar contraseña</>}
        </button>
      </form>
    </section>
  );
}

function fieldErrorProps(invalid: boolean) {
  return invalid ? { "aria-invalid": true, "aria-describedby": ERROR_ID } : {};
}

/**
 * 404 is the server's single answer for an unknown, used, expired or revoked link. A 422 is the
 * password policy (the link keeps working) unless it names the token, i.e. a malformed link.
 */
function isLinkInvalid(caught: unknown): boolean {
  if (!(caught instanceof ApiError)) return false;
  if (caught.status === 404) return true;
  return caught.status === 422 && (caught.problem?.errors ?? []).some((item) => item.field.toLowerCase() === "token");
}
