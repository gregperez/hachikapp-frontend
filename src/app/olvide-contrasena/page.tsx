"use client";

import { Notice } from "@/components/ui";
import { forgotPassword } from "@/lib/account";
import { ApiError, errorMessage } from "@/lib/api";
import { ArrowRight, MailCheck, Send } from "lucide-react";
import Link from "next/link";
import { FormEvent, useState } from "react";

const MISSING_EMAIL = "Escribe tu correo electrónico";
const INVALID_EMAIL = "Revisa el correo electrónico";

/**
 * Public "Olvidé mi contraseña" page. Needs no session. Every accepted answer shows the same
 * neutral message: the page never tells whether the email has an account.
 */
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    setError("");
    setFieldError("");
    const address = email.trim();
    if (!address) {
      setFieldError(MISSING_EMAIL);
      return;
    }
    setSending(true);
    try {
      await forgotPassword(address);
      setSent(true);
    } catch (caught) {
      // 422 only says the address is malformed, which reveals nothing about accounts.
      if (caught instanceof ApiError && caught.status === 422) setFieldError(INVALID_EMAIL);
      else setError(errorMessage(caught));
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    return (
      <section className="public-card public-notice">
        <MailCheck size={36} className="invitation-done-icon" aria-hidden="true" />
        <h1>Revisa tu correo</h1>
        <p>Si el correo tiene una cuenta, te enviamos un enlace para restablecer tu contraseña. El enlace vence en 1 hora; si no lo ves, revisa la carpeta de spam.</p>
        <Link href="/login" className="button primary public-action">Iniciar sesión <ArrowRight size={16} /></Link>
      </section>
    );
  }

  return (
    <section className="public-card invitation">
      <h1>Olvidé mi contraseña</h1>
      <p>Escribe el correo de tu cuenta y te enviaremos un enlace para elegir una nueva contraseña.</p>
      <Notice message={error} kind="error" role="alert" />
      <form className="public-form" onSubmit={submit} noValidate>
        <label htmlFor="forgot-email">Correo electrónico</label>
        <input
          id="forgot-email"
          type="email"
          value={email}
          maxLength={254}
          autoComplete="email"
          required
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={fieldError ? "forgot-email-error" : undefined}
          onChange={(event) => setEmail(event.target.value)}
        />
        {fieldError && <span className="field-error" id="forgot-email-error">{fieldError}</span>}
        <button type="submit" className="button primary public-action" disabled={sending}>
          {sending ? <><span className="spinner" /> Enviando…</> : <><Send size={16} /> Enviar enlace</>}
        </button>
      </form>
      <p className="signup-login"><Link href="/login">Volver a iniciar sesión</Link></p>
    </section>
  );
}
