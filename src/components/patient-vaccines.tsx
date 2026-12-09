"use client";

import { badgeTone } from "@/components/pet-vaccines";
import { LoadingState, Notice } from "@/components/ui";
import { DOSE_TEXT, VaccineForm, type VaccineSavedResult } from "@/components/vaccine-form";
import { deleteSharedDose, listSharedDoses, sharedDoseFileUrl } from "@/lib/access";
import { ApiError, errorMessage } from "@/lib/api";
import { doseStatusLabel, todayInSantiago } from "@/lib/doses";
import { formatDate } from "@/lib/format";
import type { DoseKind, SharedVaccine } from "@/lib/types";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

type FormState = { mode: "create" } | { mode: "edit"; vaccine: SharedVaccine } | null;

const newestFirst = (a: SharedVaccine, b: SharedVaccine) => (a.appliedOn < b.appliedOn ? 1 : a.appliedOn > b.appliedOn ? -1 : 0);

type Props = {
  /** Vaccine (default) or deworming. */
  kind?: DoseKind;
  petId: string;
  species: string;
};

/** Vaccines or dewormings of a patient as its vet sees them: every dose, and changes only on the doses this vet signed. */
export function PatientVaccines({ kind = "vaccine", petId, species }: Props) {
  const text = DOSE_TEXT[kind];
  const [vaccines, setVaccines] = useState<SharedVaccine[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [deleteError, setDeleteError] = useState<{ id: string; message: string } | null>(null);
  const [banner, setBanner] = useState("");
  const [form, setForm] = useState<FormState>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await listSharedDoses(kind, petId);
      setVaccines(Array.isArray(result) ? [...result].sort(newestFirst) : []);
      setLoadError("");
    } catch (caught) {
      setLoadError(errorMessage(caught));
      setVaccines((current) => current ?? []);
    }
  }, [kind, petId]);

  useEffect(() => {
    void load();
  }, [load]);

  function clearMessages() {
    setBanner("");
    setDeleteError(null);
  }

  function openForm(next: FormState) {
    clearMessages();
    setConfirmId(null);
    setForm(next);
  }

  async function remove(vaccine: SharedVaccine) {
    setBusy(true);
    clearMessages();
    try {
      await deleteSharedDose(kind, petId, vaccine.id);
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

  function onSaved(vaccine: SharedVaccine, result: VaccineSavedResult) {
    // A failed upload reopens the saved dose in edit mode so the file can be retried right away.
    setForm(result.uploadFailed ? { mode: "edit", vaccine } : null);
    setDeleteError(null);
    setBanner(result.uploadFailed ? result.uploadMessage ?? text.uploadFailed : "");
    void load();
  }

  function actions(vaccine: SharedVaccine) {
    if (!vaccine.signedByMe) return null;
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

  if (!vaccines) return <section id={text.sectionId} className="panel"><LoadingState /></section>;

  const today = todayInSantiago();

  return (
    <section id={text.sectionId} className="panel pet-vaccines">
      <div className="panel-heading">
        <div><h2>{text.title}</h2><p>{text.vetSubtitle}</p></div>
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
          <div className="vaccine-form-wrap">
            <VaccineForm
              kind={kind}
              signed
              key={form.mode === "edit" ? form.vaccine.id : "new"}
              petId={petId}
              species={species}
              vaccine={form.mode === "edit" ? form.vaccine : undefined}
              onSaved={onSaved}
              onCancel={() => setForm(null)}
            />
          </div>
        )}

        {!loadError && vaccines.length === 0 && <p className="pet-section-empty">{text.vetEmpty}</p>}

        <ul className="vaccine-list">
          {vaccines.map((vaccine) => {
            const label = vaccine.status === "superseded" ? text.previous : doseStatusLabel(vaccine, today);
            const meta = [vaccine.vetName, vaccine.place].filter(Boolean).join(" · ");
            return (
              <li key={vaccine.id} className="vaccine-item">
                <div className="vaccine-row">
                  <div className="pet-tag-main">
                    <strong>{vaccine.name}</strong>
                    <p>
                      {label && <span className={`status-badge ${badgeTone(label)}`}><i />{label}</span>}
                      <span>{text.appliedOn} {formatDate(`${vaccine.appliedOn}T12:00:00`)}</span>
                      {vaccine.nextDueOn && <span>Próxima: {formatDate(`${vaccine.nextDueOn}T12:00:00`)}</span>}
                    </p>
                    {vaccine.locked && vaccine.recordedByLabel && (
                      <p><span className="status-badge success"><i />{text.signedBy(vaccine.recordedByLabel)}</span></p>
                    )}
                    {meta && <p>{meta}</p>}
                    {(vaccine.hasPhoto || vaccine.hasCertificate) && (
                      <p className="vaccine-links">
                        {vaccine.hasPhoto && <a className="vaccine-link" href={sharedDoseFileUrl(kind, petId, vaccine.id, "photo")} target="_blank" rel="noopener">Ver foto</a>}
                        {vaccine.hasCertificate && <a className="vaccine-link" href={sharedDoseFileUrl(kind, petId, vaccine.id, "certificate")} target="_blank" rel="noopener">Ver certificado</a>}
                      </p>
                    )}
                  </div>
                  {actions(vaccine)}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

/** A patient's dewormings (#desparasitantes) as its vet sees them. */
export function PatientDewormings(props: Omit<Props, "kind">) {
  return <PatientVaccines {...props} kind="deworming" />;
}
