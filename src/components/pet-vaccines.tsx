"use client";

import { LoadingState, Notice } from "@/components/ui";
import { DOSE_TEXT, VaccineForm, type VaccineSavedResult } from "@/components/vaccine-form";
import { ApiError, errorMessage } from "@/lib/api";
import { deleteDose, doseCalendarUrl, doseFileUrl, doseStatusLabel, groupBySeries, listDoses, seriesKey, todayInSantiago } from "@/lib/doses";
import { formatDate } from "@/lib/format";
import type { DoseKind, Vaccine } from "@/lib/types";
import { CalendarPlus, Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

type FormState = { mode: "create" } | { mode: "edit"; vaccine: Vaccine } | null;

/** Tone follows the same client-side label the badge shows, so text and colour never disagree. */
export function badgeTone(label: string): string {
  if (label.startsWith("Vencida")) return "danger";
  if (label.startsWith("Vence")) return "warning";
  if (label === "Al día") return "success";
  return "neutral";
}

type Props = {
  /** Vaccine (default) or deworming. */
  kind?: DoseKind;
  petId: string;
  species: string;
  /** Test seam: forwarded to the form to avoid canvas processing. */
  preparePhoto?: (file: File) => Promise<Blob>;
};

/** The owner's doses of one kind on the pet's file: vaccines (#vacunas) or dewormings (#desparasitantes). */
export function PetVaccines({ kind = "vaccine", petId, species, preparePhoto }: Props) {
  const text = DOSE_TEXT[kind];
  const [vaccines, setVaccines] = useState<Vaccine[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [deleteError, setDeleteError] = useState<{ id: string; message: string } | null>(null);
  const [banner, setBanner] = useState("");
  const [form, setForm] = useState<FormState>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openHistory, setOpenHistory] = useState<Set<string>>(new Set());
  const section = useRef<HTMLElement>(null);
  const formWrap = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);

  const load = useCallback(async () => {
    try {
      const result = await listDoses(kind, petId);
      setVaccines(Array.isArray(result) ? result : []);
      setLoadError("");
    } catch (caught) {
      setLoadError(errorMessage(caught));
      setVaccines((current) => current ?? []);
    }
  }, [kind, petId]);

  useEffect(() => {
    void load();
  }, [load]);

  const loaded = vaccines !== null;
  useEffect(() => {
    if (!loaded || scrolled.current) return;
    scrolled.current = true;
    if (window.location.hash === `#${text.sectionId}`) {
      const node = section.current;
      if (node && typeof node.scrollIntoView === "function") node.scrollIntoView();
    }
  }, [loaded, text.sectionId]);

  function clearMessages() {
    setBanner("");
    setDeleteError(null);
  }

  function openForm(next: FormState) {
    clearMessages();
    setConfirmId(null);
    setForm(next);
    // Wait for the form to mount, then bring it into view and focus its first field.
    setTimeout(() => {
      const wrap = formWrap.current;
      if (!wrap) return;
      if (typeof wrap.scrollIntoView === "function") wrap.scrollIntoView({ block: "nearest" });
      wrap.querySelector<HTMLElement>("select, input, textarea")?.focus();
    }, 0);
  }

  async function remove(vaccine: Vaccine) {
    setBusy(true);
    clearMessages();
    try {
      await deleteDose(kind, petId, vaccine.id);
      setConfirmId(null);
      await load();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 404) {
        setConfirmId(null);
        await load();
      } else {
        setDeleteError({ id: vaccine.id, message: errorMessage(caught) });
      }
    } finally {
      setBusy(false);
    }
  }

  function onSaved(vaccine: Vaccine, result: VaccineSavedResult) {
    // A failed upload reopens the saved dose in edit mode so the file can be retried right away.
    setForm(result.uploadFailed ? { mode: "edit", vaccine } : null);
    setDeleteError(null);
    // The form remounts in edit mode, so the specific upload error lives on in the banner.
    setBanner(result.uploadFailed ? result.uploadMessage ?? text.uploadFailed : "");
    void load();
  }

  function toggleHistory(key: string) {
    setOpenHistory((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function signature(vaccine: Vaccine) {
    return <span className="status-badge success"><i />{text.signedBy(vaccine.recordedByLabel || text.someVet)}</span>;
  }

  function actions(vaccine: Vaccine) {
    // A dose signed by a vet is read-only for the owner: no edit, delete or file replacement.
    if (vaccine.locked) return null;
    if (confirmId === vaccine.id) {
      return (
        <div className="pet-tag-confirm" role="group" aria-label={`Confirmar eliminación de ${vaccine.name}`}>
          <span>¿Eliminar este registro? No se puede deshacer.</span>
          <button type="button" className="button danger compact" onClick={() => remove(vaccine)} disabled={busy}>Eliminar</button>
          <button type="button" className="button secondary compact" onClick={() => setConfirmId(null)}>Cancelar</button>
          {deleteError?.id === vaccine.id && <span className="field-error" role="alert">{deleteError.message}</span>}
        </div>
      );
    }
    return (
      <div className="pet-tag-actions">
        <button type="button" className="button secondary compact" aria-label={`Editar ${vaccine.name}`} onClick={() => openForm({ mode: "edit", vaccine })}><Pencil size={14} /> Editar</button>
        <button type="button" className="button ghost compact" aria-label={`Eliminar ${vaccine.name}`} onClick={() => { clearMessages(); setConfirmId(vaccine.id); }} disabled={busy}><Trash2 size={14} /> Eliminar</button>
      </div>
    );
  }

  function fileLinks(vaccine: Vaccine, withCalendar: boolean) {
    const calendar = withCalendar && vaccine.nextDueOn;
    if (!calendar && !vaccine.hasPhoto && !vaccine.hasCertificate) return null;
    return (
      <p className="vaccine-links">
        {calendar && <a className="vaccine-link" href={doseCalendarUrl(kind, petId, vaccine.id)} download><CalendarPlus size={14} /> Agregar al calendario</a>}
        {vaccine.hasPhoto && <a className="vaccine-link" href={doseFileUrl(kind, petId, vaccine.id, "photo")} target="_blank" rel="noopener">Ver foto</a>}
        {vaccine.hasCertificate && <a className="vaccine-link" href={doseFileUrl(kind, petId, vaccine.id, "certificate")} target="_blank" rel="noopener">Ver certificado</a>}
      </p>
    );
  }

  function meta(vaccine: Vaccine) {
    return [vaccine.vetName, vaccine.place].filter(Boolean).join(" · ");
  }

  if (!vaccines) return <section id={text.sectionId} className="panel"><LoadingState /></section>;

  const today = todayInSantiago();
  const groups = groupBySeries(vaccines);

  return (
    <section id={text.sectionId} ref={section} className="panel pet-vaccines">
      <div className="panel-heading">
        <div><h2>{text.title}</h2><p>{text.ownerSubtitle}</p></div>
        {!form && (
          <button type="button" className="button primary compact" onClick={() => openForm({ mode: "create" })}>
            <Plus size={16} /> {text.register}
          </button>
        )}
      </div>
      <div className="pet-section-body">
        {banner && <div className="notice error" role="status">{banner}</div>}
        {loadError && (
          <div className="vaccine-load-error">
            <Notice message={loadError} kind="error" />
            <button type="button" className="button secondary compact" onClick={() => { clearMessages(); void load(); }}>Reintentar</button>
          </div>
        )}

        {form && (
          <div className="vaccine-form-wrap" ref={formWrap}>
            <VaccineForm
              kind={kind}
              key={form.mode === "edit" ? form.vaccine.id : "new"}
              petId={petId}
              species={species}
              vaccine={form.mode === "edit" ? form.vaccine : undefined}
              onSaved={onSaved}
              onCancel={() => setForm(null)}
              preparePhoto={preparePhoto}
            />
          </div>
        )}

        {!loadError && groups.length === 0 && (
          <p className="pet-section-empty">{text.ownerEmpty}</p>
        )}

        <ul className="vaccine-list">
          {groups.map(({ latest, history }) => {
            const key = seriesKey(latest.name);
            const open = openHistory.has(key);
            const label = doseStatusLabel(latest, today);
            return (
              <li key={key} className="vaccine-item">
                <div className="vaccine-row">
                  <div className="pet-tag-main">
                    <strong>{latest.name}</strong>
                    <p>
                      {label && <span className={`status-badge ${badgeTone(label)}`}><i />{label}</span>}
                      <span>{text.appliedOn} {formatDate(`${latest.appliedOn}T12:00:00`)}</span>
                      {latest.nextDueOn && <span>Próxima: {formatDate(`${latest.nextDueOn}T12:00:00`)}</span>}
                    </p>
                    {latest.locked && <p>{signature(latest)}</p>}
                    {meta(latest) && <p>{meta(latest)}</p>}
                    {fileLinks(latest, true)}
                  </div>
                  {actions(latest)}
                </div>
                {history.length > 0 && (
                  <>
                    <button type="button" className="link-button" aria-expanded={open} onClick={() => toggleHistory(key)}>
                      {open ? text.hideHistory : text.showHistory(history.length)}
                    </button>
                    {open && (
                      <ul className="vaccine-history">
                        {history.map((dose) => (
                          <li key={dose.id} className="vaccine-row">
                            <div className="pet-tag-main">
                              <p><span>{formatDate(`${dose.appliedOn}T12:00:00`)}</span>{meta(dose) && <span>{meta(dose)}</span>}{dose.locked && signature(dose)}</p>
                              {fileLinks(dose, false)}
                            </div>
                            {actions(dose)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

/** The pet's dewormings (#desparasitantes), with the same behaviour as its vaccines. */
export function PetDewormings(props: Omit<Props, "kind">) {
  return <PetVaccines {...props} kind="deworming" />;
}
