"use client";

import { DEFAULT_PASSWORD_MIN_LENGTH } from "@/lib/settings";
import { Check, Circle, Info } from "lucide-react";

const MAX_PASSWORD_LENGTH = 128;

function normalize(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase();
}

function contextualTokens(name: string, email: string) {
  return `${name} ${email}`
    .normalize("NFKC")
    .toLocaleLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => Array.from(token).length >= 3);
}

/** minLength is the live minimum from the public config (Ajustes); the server checks it again. */
export function visiblePasswordChecks(password: string, name = "", email = "", minLength = DEFAULT_PASSWORD_MIN_LENGTH) {
  const length = Array.from(password).length;
  const normalizedPassword = normalize(password);
  const includesContext = contextualTokens(name, email).some((token) => normalizedPassword.includes(token));
  const validLength = length >= minLength && length <= MAX_PASSWORD_LENGTH;

  return {
    validLength,
    excludesPersonalData: !includesContext,
    valid: validLength && !includesContext,
    length,
  };
}

export function PasswordPolicy({ password, name, email, minLength = DEFAULT_PASSWORD_MIN_LENGTH }: {
  password: string;
  name?: string;
  email?: string;
  minLength?: number;
}) {
  const checks = visiblePasswordChecks(password, name, email, minLength);
  const hasValue = password.length > 0;

  return (
    <div className="password-policy" aria-live="polite">
      <strong>La contraseña debe cumplir lo siguiente:</strong>
      <ul>
        <PolicyItem met={checks.validLength} active={hasValue}>
          Entre {minLength} y {MAX_PASSWORD_LENGTH} caracteres
          {hasValue && <small> ({checks.length})</small>}
        </PolicyItem>
        <PolicyItem met={checks.excludesPersonalData} active={hasValue}>
          No incluir el nombre ni partes del correo electrónico
        </PolicyItem>
        <li className="policy-info"><Info size={14} /> No ser una contraseña común incluida en la lista de bloqueo</li>
      </ul>
      <p>Puedes usar espacios y cualquier combinación de letras, números o símbolos.</p>
    </div>
  );
}

function PolicyItem({ met, active, children }: { met: boolean; active: boolean; children: React.ReactNode }) {
  return (
    <li className={active ? (met ? "policy-met" : "policy-unmet") : ""}>
      {active && met ? <Check size={14} /> : <Circle size={11} />}
      <span>{children}</span>
    </li>
  );
}
