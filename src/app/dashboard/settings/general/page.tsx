"use client";

import { BrandMark } from "@/components/brand-mark";
import { LoadingState, Notice, PageHeader } from "@/components/ui";
import { useSession } from "@/components/session-provider";
import { useSettings } from "@/components/settings-provider";
import { ApiError, api, dataOf, errorMessage } from "@/lib/api";
import { canAccess } from "@/lib/permissions";
import {
  ALLOWED_LOCALES,
  DEFAULT_PASSWORD_MIN_LENGTH,
  DEFAULT_PUBLIC_SETTINGS,
  MAX_PASSWORD_MIN_LENGTH,
  PASSWORD_MIN_LENGTH_ERROR,
  emptyAppSettings,
  parsePasswordMinLength,
  readPasswordMinLength,
  settingsEqual,
  validateSettingsDraft,
} from "@/lib/settings";
import { ENTITY_IDS, type ApiEnvelope, type ApiProblem, type AppSettings } from "@/lib/types";
import { Eye, Save, Settings2 } from "lucide-react";
import { FormEvent, useCallback, useEffect, useId, useState } from "react";

function fieldErrorsFromProblem(problem?: ApiProblem): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const item of problem?.errors || []) {
    if (item.code === "protected") errors[item.field] = "Esta clave no es configurable desde la consola.";
    else if (item.code === "unknown") errors[item.field] = "Esta clave no forma parte del esquema.";
    else errors[item.field] = "Revisa este campo.";
  }
  return errors;
}

/** The domain's 422 for an out-of-range or non-integer minimum names the key in its detail. */
function isPasswordMinLengthProblem(problem?: ApiProblem): boolean {
  return /passwordMinLength/.test(problem?.detail || "");
}

const FIELDS_SHOWN_INLINE = ["displayName", "logoUrl", "defaultLocale", "passwordMinLength"];

export default function GeneralSettingsPage() {
  const { user } = useSession();
  const { refresh: refreshBranding } = useSettings();
  const canRead = canAccess(user, { entity: ENTITY_IDS.SETTINGS, action: "read" });
  const canUpdate = canAccess(user, { entity: ENTITY_IDS.SETTINGS, action: "update" });
  const [current, setCurrent] = useState<AppSettings>(emptyAppSettings());
  const [draft, setDraft] = useState<AppSettings>(emptyAppSettings());
  /** Typed as text so an empty or partial value can be shown and rejected; parsed on save. */
  const [minLengthText, setMinLengthText] = useState(String(DEFAULT_PASSWORD_MIN_LENGTH));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ message: string; kind: "success" | "error" } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const signupLabelId = useId();
  const signupNoteId = useId();
  const minLengthLabelId = useId();
  const minLengthNoteId = useId();
  const minLengthErrorId = useId();
  const dirty = !settingsEqual(current, draft) || minLengthText.trim() !== String(current.passwordMinLength);

  /** Seeds the form from an API answer. An older backend sends no passwordMinLength: 8 then, and it stays out of the PUT. */
  const show = useCallback((answer: AppSettings) => {
    const data = { ...answer, passwordMinLength: readPasswordMinLength(answer.passwordMinLength) };
    setCurrent(data);
    setDraft(data);
    setMinLengthText(String(data.passwordMinLength));
  }, []);

  const load = useCallback(async (keepNotice = false) => {
    setLoading(true);
    try {
      const envelope = await api<ApiEnvelope<AppSettings>>("v1/settings");
      show(dataOf(envelope));
      if (!keepNotice) setNotice(null);
      setFieldErrors({});
    } catch (caught) {
      setNotice({ message: errorMessage(caught), kind: "error" });
    } finally {
      setLoading(false);
    }
  }, [show]);

  useEffect(() => {
    if (!canRead) return;
    void load();
  }, [canRead, load]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  if (!canRead) {
    return (
      <>
        <PageHeader eyebrow="ADMINISTRACIÓN" title="Configuración" description="Branding, localización y registro público de la consola." />
        <div className="empty-state">
          <Settings2 size={28} />
          <p>No tienes permiso para consultar la configuración general.</p>
        </div>
      </>
    );
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const local = validateSettingsDraft(draft);
    const passwordMinLength = parsePasswordMinLength(minLengthText);
    if (passwordMinLength === null) local.passwordMinLength = PASSWORD_MIN_LENGTH_ERROR;
    if (Object.keys(local).length > 0 || passwordMinLength === null) {
      setFieldErrors(local);
      return;
    }
    setSaving(true);
    setFieldErrors({});
    try {
      const envelope = await api<ApiEnvelope<AppSettings>>("v1/settings", {
        method: "PUT",
        body: JSON.stringify({
          version: current.version,
          displayName: draft.displayName.trim(),
          logoUrl: draft.logoUrl.trim(),
          defaultLocale: draft.defaultLocale,
          // Sent only when toggled, so saving other fields never pins the stored switch.
          ...(draft.signupEnabled !== current.signupEnabled ? { signupEnabled: draft.signupEnabled } : {}),
          // Same rule: an unchanged minimum is left out and the stored value kept.
          ...(passwordMinLength !== current.passwordMinLength ? { passwordMinLength } : {}),
        }),
      });
      show(dataOf(envelope));
      setNotice({ message: "La configuración se actualizó.", kind: "success" });
      await refreshBranding();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        setNotice({ message: "Alguien actualizó la configuración. Recargamos la versión actual.", kind: "error" });
        await load(true);
      } else if (caught instanceof ApiError && caught.status === 422 && isPasswordMinLengthProblem(caught.problem)) {
        setFieldErrors({ passwordMinLength: PASSWORD_MIN_LENGTH_ERROR });
        setNotice({ message: "Revisa el largo mínimo de contraseña.", kind: "error" });
      } else if (caught instanceof ApiError && caught.status === 422) {
        setFieldErrors(fieldErrorsFromProblem(caught.problem));
        setNotice({ message: errorMessage(caught), kind: "error" });
      } else {
        setNotice({ message: errorMessage(caught), kind: "error" });
      }
    } finally {
      setSaving(false);
    }
  }

  function discard() {
    if (dirty && !window.confirm("Hay cambios sin guardar. ¿Descartarlos?")) return;
    setDraft(current);
    setMinLengthText(String(current.passwordMinLength));
    setFieldErrors({});
  }

  return (
    <>
      <PageHeader
        eyebrow="ADMINISTRACIÓN"
        title="Configuración"
        description="Nombre visible, logo, idioma por defecto y registro público. JWT, base de datos y secretos no se editan aquí."
      />
      <Notice message={notice?.message} kind={notice?.kind} />

      {loading ? (
        <LoadingState />
      ) : notice?.kind === "error" && current.version === 1 && current.displayName === DEFAULT_PUBLIC_SETTINGS.displayName && !dirty ? (
        <div className="empty-state">
          <p>No pudimos cargar la configuración.</p>
          <button type="button" className="button secondary" onClick={() => void load()}>Reintentar</button>
        </div>
      ) : (
        <div className="settings-layout">
          <section className="panel form-panel">
            {/* noValidate: validateSettingsDraft and the minimum check give the Spanish messages the native bubbles would hide. */}
            <form className="modal-form" onSubmit={save} noValidate>
              <label>
                Nombre visible
                <input
                  value={draft.displayName}
                  onChange={(event) => setDraft({ ...draft, displayName: event.target.value })}
                  disabled={!canUpdate}
                  maxLength={80}
                  required
                />
                {fieldErrors.displayName && <span className="field-error">{fieldErrors.displayName}</span>}
              </label>
              <label>
                URL del logo
                <input
                  value={draft.logoUrl}
                  onChange={(event) => setDraft({ ...draft, logoUrl: event.target.value })}
                  disabled={!canUpdate}
                  placeholder="https://… o /logo.svg"
                />
                {fieldErrors.logoUrl && <span className="field-error">{fieldErrors.logoUrl}</span>}
              </label>
              <label>
                Locale por defecto
                <select
                  value={draft.defaultLocale}
                  onChange={(event) => setDraft({ ...draft, defaultLocale: event.target.value })}
                  disabled={!canUpdate}
                >
                  {ALLOWED_LOCALES.map((locale) => <option key={locale} value={locale}>{locale}</option>)}
                </select>
                {fieldErrors.defaultLocale && <span className="field-error">{fieldErrors.defaultLocale}</span>}
              </label>
              <label>
                <span id={minLengthLabelId}>Largo mínimo de contraseña</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={DEFAULT_PASSWORD_MIN_LENGTH}
                  max={MAX_PASSWORD_MIN_LENGTH}
                  step={1}
                  value={minLengthText}
                  onChange={(event) => setMinLengthText(event.target.value)}
                  disabled={!canUpdate}
                  aria-labelledby={minLengthLabelId}
                  aria-describedby={fieldErrors.passwordMinLength ? `${minLengthNoteId} ${minLengthErrorId}` : minLengthNoteId}
                  aria-invalid={fieldErrors.passwordMinLength ? true : undefined}
                />
                <small id={minLengthNoteId}>Aplica a registro, restablecer, invitaciones y cambios de contraseña.</small>
                {fieldErrors.passwordMinLength && <span className="field-error" id={minLengthErrorId}>{fieldErrors.passwordMinLength}</span>}
              </label>
              <div className="checkbox-list">
                <label className="checkbox-card">
                  <input
                    type="checkbox"
                    checked={draft.signupEnabled}
                    onChange={(event) => setDraft({ ...draft, signupEnabled: event.target.checked })}
                    disabled={!canUpdate}
                    aria-labelledby={signupLabelId}
                    aria-describedby={signupNoteId}
                  />
                  <span>
                    <strong id={signupLabelId}>Permitir que cualquiera cree su cuenta</strong>
                    <small id={signupNoteId}>Sin un dominio verificado en Resend, solo recibe correos el dueño de la cuenta de Resend.</small>
                  </span>
                </label>
              </div>
              {Object.entries(fieldErrors).filter(([field]) => !FIELDS_SHOWN_INLINE.includes(field)).map(([field, message]) => (
                <p key={field} className="field-error">{field}: {message}</p>
              ))}
              <p className="form-hint">Versión {current.version}. Un conflicto 409 recarga el formulario.</p>
              {canUpdate && (
                <div className="form-submit">
                  <button type="button" className="button ghost" disabled={!dirty || saving} onClick={discard}>Descartar</button>
                  <button type="submit" className="button primary" disabled={!dirty || saving}>
                    <Save size={16} /> {saving ? "Guardando…" : "Guardar"}
                  </button>
                </div>
              )}
            </form>
          </section>
          <section className="panel settings-preview">
            <div className="panel-heading icon-heading">
              <span className="metric-icon indigo"><Eye size={20} /></span>
              <div><h2>Vista previa</h2><p>Así se verá el branding con los valores actuales del formulario.</p></div>
            </div>
            <div className="settings-preview-card">
              <BrandMark name={draft.displayName || DEFAULT_PUBLIC_SETTINGS.displayName} logoUrl={draft.logoUrl} light />
              <p>Locale {draft.defaultLocale}</p>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
