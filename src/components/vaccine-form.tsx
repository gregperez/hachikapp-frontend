"use client";

import { errorMessage, ApiError } from "@/lib/api";
import { preparePetPhoto } from "@/lib/pets";
import { createSharedVaccine, updateSharedVaccine, uploadSharedVaccineFile } from "@/lib/access";
import type { SharedVaccine, SharedVaccineInput, Vaccine, VaccineInput, VaccinePeriodKind } from "@/lib/types";
import {
  MAX_CERTIFICATE_BYTES,
  VACCINE_CATALOG,
  computeNextDue,
  createVaccine,
  todayInSantiago,
  updateVaccine,
  uploadVaccineFile,
} from "@/lib/vaccines";
import { Notice } from "@/components/ui";
import { FormEvent, useRef, useState } from "react";

export type VaccineSavedResult = { uploadFailed: boolean; uploadMessage?: string };

type CommonProps = {
  petId: string;
  /** Pet species value ("dog", "cat" or anything else). */
  species: string;
  onCancel: () => void;
  /** Resizes and strips the photo before upload; defaults to the pet photo pipeline. */
  preparePhoto?: (file: File) => Promise<Blob>;
};

/**
 * `onSaved` is called after the vaccine is saved; `uploadFailed` is true when a photo or certificate upload failed.
 * `uploadMessage` carries the specific error (413/422) so the parent can show it after remounting the form.
 */
type OwnerProps = CommonProps & {
  signed?: false;
  vaccine?: Vaccine;
  onSaved: (vaccine: Vaccine, result: VaccineSavedResult) => void;
};

/** A vet signs the dose: the server fills the vet name and place, so the form hides them and uses the vet routes. */
type SignedProps = CommonProps & {
  signed: true;
  vaccine?: SharedVaccine;
  onSaved: (vaccine: SharedVaccine, result: VaccineSavedResult) => void;
};

type Props = OwnerProps | SignedProps;

const OTHER = "__other__";
export const VACCINE_UPLOAD_FAILED_MESSAGE = "La vacuna quedó guardada, pero no pudimos subir el archivo. Inténtalo de nuevo desde Editar.";
const CERTIFICATE_TOO_LARGE = "El certificado supera el tamaño máximo (5 MB).";
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const PERIOD_OPTIONS: Array<{ value: VaccinePeriodKind; label: string }> = [
  { value: "single", label: "Dosis única" },
  { value: "weeks", label: "Cada N semanas" },
  { value: "months", label: "Cada N meses" },
  { value: "yearly", label: "Anual" },
];

const FIELD_MESSAGES: Record<string, string> = {
  required: "Completa este campo",
  max: "Es demasiado largo",
  future: "No puede ser una fecha futura",
  range: "Revisa el valor",
  invalid: "Fecha o valor no válido",
  control: "Contiene caracteres no permitidos",
};

function fieldErrors(problem?: { errors?: Array<{ field: string; code: string }> }): Record<string, string> {
  const out: Record<string, string> = {};
  for (const error of problem?.errors || []) out[error.field] = FIELD_MESSAGES[error.code] || "Revisa este dato";
  return out;
}

function longDate(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  return `${date} de ${MONTHS[month - 1]} de ${year}`;
}

function periodRange(kind: VaccinePeriodKind): [number, number] | null {
  if (kind === "weeks") return [1, 52];
  if (kind === "months") return [1, 36];
  return null;
}

export function VaccineForm(props: Props) {
  const { petId, species, vaccine, onCancel, preparePhoto = preparePetPhoto, signed = false } = props;
  const catalog = species === "dog" || species === "cat" ? VACCINE_CATALOG[species] : [];
  const today = todayInSantiago();
  const inCatalog = vaccine ? catalog.some((entry) => entry.name === vaccine.name) : false;

  const [choice, setChoice] = useState(vaccine ? (inCatalog ? vaccine.name : OTHER) : catalog.length ? "" : OTHER);
  const [customName, setCustomName] = useState(vaccine && !inCatalog ? vaccine.name : "");
  const [appliedOn, setAppliedOn] = useState(vaccine?.appliedOn ?? today);
  const [periodKind, setPeriodKind] = useState<VaccinePeriodKind>(vaccine?.periodKind ?? "yearly");
  const [periodValue, setPeriodValue] = useState(vaccine?.periodValue ? String(vaccine.periodValue) : "");
  const [periodTouched, setPeriodTouched] = useState(Boolean(vaccine));
  const [manual, setManual] = useState(Boolean(vaccine?.nextDueManual));
  const [manualDate, setManualDate] = useState(vaccine?.nextDueManual ? vaccine.nextDueOn ?? "" : "");
  const [vetName, setVetName] = useState(vaccine?.vetName ?? "");
  const [place, setPlace] = useState(vaccine?.place ?? "");
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [certificate, setCertificate] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [fileErrors, setFileErrors] = useState<Record<string, string>>({});
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const photoRun = useRef(0);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const value = Number.parseInt(periodValue, 10);
  const range = periodRange(periodKind);
  const valueOk = !range || (Number.isInteger(value) && value >= range[0] && value <= range[1]);
  const computed = valueOk ? computeNextDue(appliedOn, periodKind, range ? value : undefined) : null;

  const shown = { ...errors, ...fileErrors };

  function clearFileError(field: string) {
    setFileErrors((current) => {
      if (!current[field]) return current;
      const rest = { ...current };
      delete rest[field];
      return rest;
    });
  }

  function clearError(field: string) {
    setErrors((current) => {
      if (!current[field]) return current;
      const rest = { ...current };
      delete rest[field];
      return rest;
    });
  }

  function applyPeriodKind(next: VaccinePeriodKind) {
    setPeriodKind(next);
    if (next === "single") {
      setManual(false);
      setManualDate("");
      clearError("nextDueOn");
    }
  }

  function chooseVaccine(next: string) {
    setChoice(next);
    clearError("name");
    const entry = catalog.find((item) => item.name === next);
    if (entry && !periodTouched) {
      applyPeriodKind(entry.periodKind);
      setPeriodValue("");
    }
  }

  function choosePeriod(next: VaccinePeriodKind) {
    applyPeriodKind(next);
    setPeriodTouched(true);
    clearError("periodKind");
    clearError("periodValue");
  }

  async function onPhoto(file: File | undefined) {
    const run = ++photoRun.current;
    clearFileError("photo");
    setPhoto(null);
    if (!file) {
      setPreparingPhoto(false);
      return;
    }
    setPreparingPhoto(true);
    try {
      const prepared = await preparePhoto(file);
      if (run === photoRun.current) setPhoto(prepared);
    } catch (caught) {
      if (run === photoRun.current) setFileErrors((current) => ({ ...current, photo: caught instanceof Error ? caught.message : "No pudimos leer esa imagen." }));
    } finally {
      if (run === photoRun.current) setPreparingPhoto(false);
    }
  }

  function onCertificate(file: File | undefined) {
    clearFileError("certificate");
    setCertificate(file ?? null);
    if (file && file.size > MAX_CERTIFICATE_BYTES) {
      setFileErrors((current) => ({ ...current, certificate: CERTIFICATE_TOO_LARGE }));
    }
  }

  function validate(): Record<string, string> {
    const found: Record<string, string> = {};
    const name = choice === OTHER ? customName.trim() : choice;
    if (!name) found.name = FIELD_MESSAGES.required;
    if (!appliedOn) found.appliedOn = FIELD_MESSAGES.required;
    else if (appliedOn > today) found.appliedOn = FIELD_MESSAGES.future;
    if (!valueOk) found.periodValue = FIELD_MESSAGES.range;
    if (manual && periodKind !== "single" && !manualDate) found.nextDueOn = FIELD_MESSAGES.required;
    return found;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || preparingPhoto) return;
    const local = validate();
    setErrors(local);
    setMessage("");
    if (Object.keys(local).length > 0 || Object.keys(fileErrors).length > 0) return;

    // The vet routes take no vetName or place (the server signs the dose), so only the owner input carries them.
    const shared: SharedVaccineInput = {
      name: choice === OTHER ? customName.trim() : choice,
      appliedOn,
      periodKind,
    };
    if (range) shared.periodValue = value;
    if (manual && periodKind !== "single") shared.nextDueOn = manualDate;
    if (vaccine) shared.version = vaccine.version;
    const input: VaccineInput = { ...shared };
    if (vetName.trim()) input.vetName = vetName.trim();
    if (place.trim()) input.place = place.trim();

    setSaving(true);
    let result: Vaccine | SharedVaccine;
    try {
      if (signed) result = vaccine ? await updateSharedVaccine(petId, vaccine.id, shared) : await createSharedVaccine(petId, shared);
      else result = vaccine ? await updateVaccine(petId, vaccine.id, input) : await createVaccine(petId, input);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 422) {
        const found = fieldErrors(caught.problem);
        const visible = new Set(["name", "appliedOn", "periodKind", "photo", "certificate"]);
        if (!signed) ["vetName", "place"].forEach((key) => visible.add(key));
        if (range) visible.add("periodValue");
        if (manual && periodKind !== "single") visible.add("nextDueOn");
        setErrors(found);
        setMessage(Object.keys(found).some((key) => visible.has(key)) ? "Revisa los datos marcados." : errorMessage(caught));
      } else {
        setMessage(errorMessage(caught));
      }
      setSaving(false);
      return;
    }

    let uploadFailed = false;
    let uploadMessage: string | undefined;
    const uploads: Array<["photo" | "certificate", Blob & { name?: string }]> = [];
    if (photo) uploads.push(["photo", new File([photo], "foto.jpg", { type: photo.type || "image/jpeg" })]);
    if (certificate) uploads.push(["certificate", certificate]);
    for (const [kind, file] of uploads) {
      try {
        await (signed ? uploadSharedVaccineFile : uploadVaccineFile)(petId, result.id, kind, file);
      } catch (caught) {
        uploadFailed = true;
        // Too large or wrong format: the specific message says what to fix; network and 5xx keep the generic one.
        if (caught instanceof ApiError && (caught.status === 413 || caught.status === 422)) uploadMessage = errorMessage(caught);
      }
    }
    if (uploadFailed) setMessage(uploadMessage ?? VACCINE_UPLOAD_FAILED_MESSAGE);
    setSaving(false);
    // The result comes from the same mode as props.onSaved, so its type matches the callback.
    const notify = props.onSaved as (saved: Vaccine | SharedVaccine, outcome: VaccineSavedResult) => void;
    notify(result, uploadMessage ? { uploadFailed, uploadMessage } : { uploadFailed });
  }

  const field = (name: string, id: string) => ({
    id,
    "aria-invalid": shown[name] ? true : undefined,
    "aria-describedby": shown[name] ? `${id}-error` : undefined,
  });
  const error = (name: string, id: string) =>
    shown[name] ? <span className="field-error" id={`${id}-error`} role="alert">{shown[name]}</span> : null;

  return (
    <form className="vaccine-form" onSubmit={submit} noValidate>
      <Notice message={message} kind="error" />

      <div className="vaccine-field">
        <label htmlFor="vaccine-choice">Vacuna</label>
        <select {...field("name", "vaccine-choice")} value={choice} onChange={(event) => chooseVaccine(event.target.value)}>
          {catalog.length > 0 && <option value="" disabled>Elige una vacuna</option>}
          {catalog.map((entry) => <option key={entry.name} value={entry.name}>{entry.name}</option>)}
          <option value={OTHER}>Otra</option>
        </select>
        {choice !== OTHER && error("name", "vaccine-choice")}
      </div>

      {choice === OTHER && (
        <div className="vaccine-field">
          <label htmlFor="vaccine-name">Nombre de la vacuna</label>
          <input {...field("name", "vaccine-name")} value={customName} maxLength={80} onChange={(event) => { setCustomName(event.target.value); clearError("name"); }} />
          {error("name", "vaccine-name")}
        </div>
      )}

      <div className="vaccine-field">
        <label htmlFor="vaccine-applied">Fecha de aplicación</label>
        <input {...field("appliedOn", "vaccine-applied")} type="date" value={appliedOn} max={today} onChange={(event) => { setAppliedOn(event.target.value); clearError("appliedOn"); }} />
        {error("appliedOn", "vaccine-applied")}
      </div>

      <div className="vaccine-field">
        <label htmlFor="vaccine-period">Periodicidad</label>
        <select {...field("periodKind", "vaccine-period")} value={periodKind} onChange={(event) => choosePeriod(event.target.value as VaccinePeriodKind)}>
          {PERIOD_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        {error("periodKind", "vaccine-period")}
      </div>

      {range && (
        <div className="vaccine-field">
          <label htmlFor="vaccine-period-value">{periodKind === "weeks" ? "Número de semanas" : "Número de meses"}</label>
          <input
            {...field("periodValue", "vaccine-period-value")}
            type="number"
            inputMode="numeric"
            min={range[0]}
            max={range[1]}
            value={periodValue}
            onChange={(event) => { setPeriodValue(event.target.value); clearError("periodValue"); }}
          />
          <span className="form-hint inline">Entre {range[0]} y {range[1]}.</span>
          {error("periodValue", "vaccine-period-value")}
        </div>
      )}

      <div className="vaccine-field">
        <span className="vaccine-field-label" id="vaccine-next-label">Próxima dosis</span>
        {manual ? (
          <>
            <label className="sr-only" htmlFor="vaccine-next-manual">Fecha de la próxima dosis</label>
            <input {...field("nextDueOn", "vaccine-next-manual")} type="date" value={manualDate} min={appliedOn} onChange={(event) => { setManualDate(event.target.value); clearError("nextDueOn"); }} />
            {error("nextDueOn", "vaccine-next-manual")}
            <button type="button" className="link-button" onClick={() => { setManual(false); setManualDate(""); clearError("nextDueOn"); }}>Usar fecha calculada</button>
          </>
        ) : (
          <>
            <output data-testid="next-due" aria-labelledby="vaccine-next-label" className="vaccine-next-due">
              {computed ? longDate(computed) : periodKind === "single" ? "Sin próxima dosis" : "Completa la periodicidad"}
            </output>
            {periodKind !== "single" && (
              <button type="button" className="link-button" onClick={() => { setManual(true); setManualDate(computed ?? ""); }}>Cambiar fecha</button>
            )}
          </>
        )}
      </div>

      {!signed && (
        <>
          <div className="vaccine-field">
            <label htmlFor="vaccine-vet">Veterinario</label>
            <input {...field("vetName", "vaccine-vet")} value={vetName} maxLength={80} onChange={(event) => { setVetName(event.target.value); clearError("vetName"); }} />
            {error("vetName", "vaccine-vet")}
          </div>

          <div className="vaccine-field">
            <label htmlFor="vaccine-place">Lugar</label>
            <input {...field("place", "vaccine-place")} value={place} maxLength={120} onChange={(event) => { setPlace(event.target.value); clearError("place"); }} />
            {error("place", "vaccine-place")}
          </div>
        </>
      )}

      <div className="vaccine-field">
        <label htmlFor="vaccine-photo">Foto</label>
        {vaccine?.hasPhoto && <span className="form-hint inline"><strong>Ya tiene foto</strong>. Elige otra para reemplazarla.</span>}
        <input {...field("photo", "vaccine-photo")} type="file" accept="image/jpeg,image/png" onChange={(event) => void onPhoto(event.target.files?.[0])} />
        {error("photo", "vaccine-photo")}
      </div>

      <div className="vaccine-field">
        <label htmlFor="vaccine-certificate">Certificado</label>
        {vaccine?.hasCertificate && <span className="form-hint inline"><strong>Ya tiene certificado</strong>. Elige otro para reemplazarlo.</span>}
        <input {...field("certificate", "vaccine-certificate")} type="file" accept="application/pdf,image/jpeg,image/png" onChange={(event) => onCertificate(event.target.files?.[0])} />
        <span className="form-hint inline">PDF, JPEG o PNG de hasta 5 MB.</span>
        {error("certificate", "vaccine-certificate")}
      </div>

      <div className="vaccine-form-actions">
        <button type="button" className="button secondary" onClick={onCancel}>Cancelar</button>
        <button type="submit" className="button primary" disabled={saving || preparingPhoto}>{saving ? "Guardando…" : "Guardar"}</button>
      </div>
    </form>
  );
}
