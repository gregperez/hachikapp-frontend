"use client";

import { PasswordPolicy, visiblePasswordChecks } from "@/components/password-policy";
import { LoadingState, Notice } from "@/components/ui";
import { getPublicConfig, signup } from "@/lib/account";
import { ApiError, errorMessage } from "@/lib/api";
import { DEFAULT_PASSWORD_MIN_LENGTH } from "@/lib/settings";
import type { AccountType } from "@/lib/types";
import { ArrowRight, MailCheck, UserPlus } from "lucide-react";
import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";

type Field = "name" | "email" | "password" | "accountType" | "professionalName" | "clinic";
type FieldErrors = Partial<Record<Field, string>>;

const ACCOUNT_TYPES: Array<{ value: AccountType; label: string }> = [
  { value: "owner", label: "Dueño" },
  { value: "vet", label: "Veterinario" },
  { value: "walker", label: "Paseador" },
];

const REQUIRED: Record<Field, string> = {
  name: "Escribe tu nombre",
  email: "Escribe tu correo electrónico",
  password: "Escribe una contraseña",
  accountType: "Elige un tipo de cuenta",
  professionalName: "Escribe tu nombre profesional",
  clinic: "Escribe el nombre de la clínica",
};

const POLICY_UNMET = "La contraseña no cumple los requisitos indicados.";
const CHECK_FIELDS = "Revisa los datos marcados en el formulario.";
const INVALID_PROFILE = "Revisa el tipo de cuenta y los datos profesionales.";

/**
 * Public self-registration ("Crear cuenta"). Needs no session. Every accepted answer shows the
 * same "Revisa tu correo" screen: the page never tells whether the email already had an account.
 */
export default function SignupPage() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [passwordMinLength, setPasswordMinLength] = useState(DEFAULT_PASSWORD_MIN_LENGTH);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accountType, setAccountType] = useState<AccountType>("owner");
  const [professionalName, setProfessionalName] = useState("");
  const [clinic, setClinic] = useState("");
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    let active = true;
    void getPublicConfig().then((config) => {
      if (!active) return;
      setEnabled(config.signupEnabled);
      setPasswordMinLength(config.passwordMinLength);
    });
    return () => {
      active = false;
    };
  }, []);

  const isVet = accountType === "vet";

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    setError("");
    const missing = missingFields();
    setFieldErrors(missing);
    if (Object.keys(missing).length > 0) {
      setError(CHECK_FIELDS);
      return;
    }
    if (!visiblePasswordChecks(password, name, email, passwordMinLength).valid) {
      setError(POLICY_UNMET);
      return;
    }
    setSending(true);
    try {
      await signup({
        name: name.trim(),
        email: email.trim(),
        password,
        accountType,
        ...(isVet ? { professionalName: professionalName.trim(), clinic: clinic.trim() } : {}),
      });
      setPassword("");
      setSent(true);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 404) {
        setEnabled(false);
        return;
      }
      const fromServer = serverFieldErrors(caught);
      if (isPasswordPolicyError(caught)) fromServer.password = errorMessage(caught);
      setFieldErrors(fromServer);
      setError(Object.keys(fromServer).length > 0 ? CHECK_FIELDS : signupError(caught));
    } finally {
      setSending(false);
    }
  }

  function missingFields(): FieldErrors {
    const missing: FieldErrors = {};
    if (!name.trim()) missing.name = REQUIRED.name;
    if (!email.trim()) missing.email = REQUIRED.email;
    if (!password) missing.password = REQUIRED.password;
    if (isVet && !professionalName.trim()) missing.professionalName = REQUIRED.professionalName;
    if (isVet && !clinic.trim()) missing.clinic = REQUIRED.clinic;
    return missing;
  }

  function inputProps(field: Field) {
    return {
      id: `signup-${field}`,
      required: true,
      "aria-invalid": fieldErrors[field] ? true : undefined,
      "aria-describedby": fieldErrors[field] ? `signup-${field}-error` : undefined,
    };
  }

  function fieldError(field: Field) {
    const message = fieldErrors[field];
    return message ? <span className="field-error" id={`signup-${field}-error`}>{message}</span> : null;
  }

  if (enabled === null) return <LoadingState />;

  if (!enabled) {
    return (
      <section className="public-card public-notice">
        <h1>Crear cuenta</h1>
        <p>El registro no está disponible por ahora</p>
        <Link href="/login" className="button primary public-action">Iniciar sesión <ArrowRight size={16} /></Link>
      </section>
    );
  }

  if (sent) {
    return (
      <section className="public-card public-notice">
        <MailCheck size={36} className="invitation-done-icon" aria-hidden="true" />
        <h1>Revisa tu correo</h1>
        <p>Si el correo es válido, te enviamos un enlace para activar tu cuenta. El enlace vence en 24 horas; si no lo ves, revisa la carpeta de spam.</p>
        <Link href="/login" className="button primary public-action">Iniciar sesión <ArrowRight size={16} /></Link>
      </section>
    );
  }

  return (
    <section className="public-card invitation">
      <h1>Crear cuenta</h1>
      <p>Crea tu cuenta de Hachikapp. Te enviaremos un correo para confirmar tu dirección.</p>
      <Notice message={error} kind="error" role="alert" />
      <form className="public-form" onSubmit={submit} noValidate>
        <fieldset className="signup-types" aria-describedby={fieldErrors.accountType ? "signup-accountType-error" : undefined}>
          <legend>Tipo de cuenta</legend>
          {ACCOUNT_TYPES.map((option) => (
            <label key={option.value} className={`signup-type${accountType === option.value ? " selected" : ""}`}>
              <input
                type="radio"
                name="accountType"
                value={option.value}
                checked={accountType === option.value}
                onChange={() => setAccountType(option.value)}
              />
              {option.label}
            </label>
          ))}
        </fieldset>
        {fieldError("accountType")}

        <label htmlFor="signup-name">Nombre</label>
        <input {...inputProps("name")} type="text" value={name} maxLength={120} autoComplete="name" onChange={(event) => setName(event.target.value)} />
        {fieldError("name")}

        <label htmlFor="signup-email">Correo electrónico</label>
        <input {...inputProps("email")} type="email" value={email} maxLength={254} autoComplete="email" onChange={(event) => setEmail(event.target.value)} />
        {fieldError("email")}

        {isVet && (
          <>
            <label htmlFor="signup-professionalName">Nombre profesional</label>
            <input {...inputProps("professionalName")} type="text" value={professionalName} maxLength={120} onChange={(event) => setProfessionalName(event.target.value)} />
            {fieldError("professionalName")}

            <label htmlFor="signup-clinic">Clínica</label>
            <input {...inputProps("clinic")} type="text" value={clinic} maxLength={120} autoComplete="organization" onChange={(event) => setClinic(event.target.value)} />
            {fieldError("clinic")}
          </>
        )}

        <label htmlFor="signup-password">Contraseña</label>
        <input {...inputProps("password")} type="password" value={password} maxLength={128} autoComplete="new-password" onChange={(event) => setPassword(event.target.value)} />
        {fieldError("password")}
        <PasswordPolicy password={password} name={name} email={email} minLength={passwordMinLength} />

        <button type="submit" className="button primary public-action" disabled={sending}>
          {sending ? <><span className="spinner" /> Creando…</> : <><UserPlus size={16} /> Crear cuenta</>}
        </button>
      </form>
      <p className="signup-login">¿Ya tienes cuenta? <Link href="/login">Iniciar sesión</Link></p>
    </section>
  );
}

const SERVER_FIELD_MESSAGES: Record<string, string> = {
  email: "Revisa el correo electrónico",
  max: "Es demasiado largo",
  oneof: "Elige un tipo de cuenta",
};

/** The API names fields after its request struct ("Email", "ProfessionalName"); map them to the form's. */
function serverFieldErrors(caught: unknown): FieldErrors {
  const out: FieldErrors = {};
  if (!(caught instanceof ApiError) || caught.status !== 422) return out;
  for (const item of caught.problem?.errors ?? []) {
    const field = (item.field.charAt(0).toLowerCase() + item.field.slice(1)) as Field;
    if (!(field in REQUIRED) || out[field]) continue;
    const missing = item.code === "required" || item.code === "required_if";
    out[field] = missing ? REQUIRED[field] : SERVER_FIELD_MESSAGES[item.code] ?? "Revisa este dato";
  }
  return out;
}

/** The server's password policy answer: a 422 whose detail names the password (the same test errorMessage uses). */
function isPasswordPolicyError(caught: unknown): boolean {
  return caught instanceof ApiError && caught.status === 422 && caught.problem?.code === "VALIDATION_ERROR" && /password/i.test(caught.problem.detail || "");
}

function signupError(caught: unknown): string {
  if (caught instanceof ApiError && caught.status === 422 && caught.message === "The account type or professional data is not valid") {
    return INVALID_PROFILE;
  }
  return errorMessage(caught);
}
