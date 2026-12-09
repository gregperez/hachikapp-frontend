"use client";

import { errorMessage, ApiError } from "@/lib/api";
import { preparePetPhoto } from "@/lib/pets";
import { createSharedDose, updateSharedDose, uploadSharedDoseFile } from "@/lib/access";
import { DOSE_PERIOD_KINDS, catalogFor, computeNextDue, createDose, hasCertificate, todayInSantiago, updateDose, uploadDoseFile } from "@/lib/doses";
import type { DoseKind, SharedVaccine, SharedVaccineInput, Vaccine, VaccineInput, VaccinePeriodKind } from "@/lib/types";
import { MAX_CERTIFICATE_BYTES } from "@/lib/vaccines";
import { Notice } from "@/components/ui";
import { FormEvent, useRef, useState } from "react";

export type VaccineSavedResult = { uploadFailed: boolean; uploadMessage?: string };

type CommonProps = {
  /** Vaccine (default) or deworming: changes the texts, the suggested names, the periods and the certificate. */
  kind?: DoseKind;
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
export const DEWORMING_UPLOAD_FAILED_MESSAGE = "El desparasitante quedó guardado, pero no pudimos subir la foto. Inténtalo de nuevo desde Editar.";

/** Texts of the dose form and lists, per kind. */
export type DoseText = {
  /** Prefix of the form's element ids, so both forms can be open on one page. */
  idPrefix: string;
  choiceLabel: string;
  choosePlaceholder: string;
  other: string;
  customNameLabel: string;
  nextLabel: string;
  nextManualLabel: string;
  uploadFailed: string;
  sectionId: string;
  title: string;
  ownerSubtitle: string;
  vetSubtitle: string;
  register: string;
  ownerEmpty: string;
  vetEmpty: string;
  appliedOn: string;
  signedBy: (who: string) => string;
  someVet: string;
  showHistory: (count: number) => string;
  hideHistory: string;
  previous: string;
};

export const DOSE_TEXT: Record<DoseKind, DoseText> = {
  vaccine: {
    idPrefix: "vaccine",
    choiceLabel: "Vacuna",
    choosePlaceholder: "Elige una vacuna",
    other: "Otra",
    customNameLabel: "Nombre de la vacuna",
    nextLabel: "Próxima dosis",
    nextManualLabel: "Fecha de la próxima dosis",
    uploadFailed: VACCINE_UPLOAD_FAILED_MESSAGE,
    sectionId: "vacunas",
    title: "Vacunas",
    ownerSubtitle: "Su registro y las próximas dosis",
    vetSubtitle: "Las dosis que registres quedan firmadas con tu nombre",
    register: "Registrar vacuna",
    ownerEmpty: "Aún no registras vacunas. Agrega la primera para que te avisemos cuando toque la siguiente.",
    vetEmpty: "Aún no hay vacunas registradas.",
    appliedOn: "Aplicada el",
    signedBy: (who) => `Registrada por ${who} (verificada)`,
    someVet: "un veterinario",
    showHistory: (count) => `Ver dosis anteriores (${count})`,
    hideHistory: "Ocultar dosis anteriores",
    previous: "Dosis anterior",
  },
  deworming: {
    idPrefix: "deworming",
    choiceLabel: "Producto",
    choosePlaceholder: "Elige un producto",
    other: "Otro",
    customNameLabel: "Nombre del producto",
    nextLabel: "Próxima aplicación",
    nextManualLabel: "Fecha de la próxima aplicación",
    uploadFailed: DEWORMING_UPLOAD_FAILED_MESSAGE,
    sectionId: "desparasitantes",
    title: "Desparasitantes",
    ownerSubtitle: "Su registro y las próximas aplicaciones",
    vetSubtitle: "Los desparasitantes que registres quedan firmados con tu nombre",
    register: "Registrar desparasitante",
    ownerEmpty: "Aún no registras desparasitantes. Agrega el primero para que te avisemos cuando toque el siguiente.",
    vetEmpty: "Aún no hay desparasitantes registrados.",
    appliedOn: "Aplicado el",
    signedBy: (who) => `Registrado por ${who} (verificado)`,
    someVet: "un veterinario",
    showHistory: (count) => `Ver aplicaciones anteriores (${count})`,
    hideHistory: "Ocultar aplicaciones anteriores",
    previous: "Aplicación anterior",
  },
};

const CERTIFICATE_TOO_LARGE = "El certificado supera el tamaño máximo (5 MB).";
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const PERIOD_LABELS: Record<VaccinePeriodKind, string> = {
  single: "Dosis única",
  weeks: "Cada N semanas",
  months: "Cada N meses",
  yearly: "Anual",
};

/** Period shown before anything is chosen: a vaccine is usually yearly, a deworming every few months. */
const DEFAULT_PERIOD: Record<DoseKind, VaccinePeriodKind> = { vaccine: "yearly", deworming: "months" };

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
  const { kind = "vaccine", petId, species, vaccine, onCancel, preparePhoto = preparePetPhoto, signed = false } = props;
  const text = DOSE_TEXT[kind];
  const p = text.idPrefix;
  const withCertificate = hasCertificate(kind);
  const catalog = catalogFor(kind, species);
  const today = todayInSantiago();
  const inCatalog = vaccine ? catalog.some((entry) => entry.name === vaccine.name) : false;

  const [choice, setChoice] = useState(vaccine ? (inCatalog ? vaccine.name : OTHER) : catalog.length ? "" : OTHER);
  const [customName, setCustomName] = useState(vaccine && !inCatalog ? vaccine.name : "");
  const [appliedOn, setAppliedOn] = useState(vaccine?.appliedOn ?? today);
  const [periodKind, setPeriodKind] = useState<VaccinePeriodKind>(vaccine?.periodKind ?? DEFAULT_PERIOD[kind]);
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
      setPeriodValue(entry.periodValue ? String(entry.periodValue) : "");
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
      if (signed) result = vaccine ? await updateSharedDose(kind, petId, vaccine.id, shared) : await createSharedDose(kind, petId, shared);
      else result = vaccine ? await updateDose(kind, petId, vaccine.id, input) : await createDose(kind, petId, input);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 422) {
        const found = fieldErrors(caught.problem);
        const visible = new Set(["name", "appliedOn", "periodKind", "photo"]);
        if (withCertificate) visible.add("certificate");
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
    for (const [fileKind, file] of uploads) {
      try {
        await (signed ? uploadSharedDoseFile : uploadDoseFile)(kind, petId, result.id, fileKind, file);
      } catch (caught) {
        uploadFailed = true;
        // Too large or wrong format: the specific message says what to fix; network and 5xx keep the generic one.
        if (caught instanceof ApiError && (caught.status === 413 || caught.status === 422)) uploadMessage = errorMessage(caught);
      }
    }
    if (uploadFailed) setMessage(uploadMessage ?? text.uploadFailed);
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
        <label htmlFor={`${p}-choice`}>{text.choiceLabel}</label>
        <select {...field("name", `${p}-choice`)} value={choice} onChange={(event) => chooseVaccine(event.target.value)}>
          {catalog.length > 0 && <option value="" disabled>{text.choosePlaceholder}</option>}
          {catalog.map((entry) => <option key={entry.name} value={entry.name}>{entry.name}</option>)}
          <option value={OTHER}>{text.other}</option>
        </select>
        {choice !== OTHER && error("name", `${p}-choice`)}
      </div>

      {choice === OTHER && (
        <div className="vaccine-field">
          <label htmlFor={`${p}-name`}>{text.customNameLabel}</label>
          <input {...field("name", `${p}-name`)} value={customName} maxLength={80} onChange={(event) => { setCustomName(event.target.value); clearError("name"); }} />
          {error("name", `${p}-name`)}
        </div>
      )}

      <div className="vaccine-field">
        <label htmlFor={`${p}-applied`}>Fecha de aplicación</label>
        <input {...field("appliedOn", `${p}-applied`)} type="date" value={appliedOn} max={today} onChange={(event) => { setAppliedOn(event.target.value); clearError("appliedOn"); }} />
        {error("appliedOn", `${p}-applied`)}
      </div>

      <div className="vaccine-field">
        <label htmlFor={`${p}-period`}>Periodicidad</label>
        <select {...field("periodKind", `${p}-period`)} value={periodKind} onChange={(event) => choosePeriod(event.target.value as VaccinePeriodKind)}>
          {DOSE_PERIOD_KINDS[kind].map((option) => <option key={option} value={option}>{PERIOD_LABELS[option]}</option>)}
        </select>
        {error("periodKind", `${p}-period`)}
      </div>

      {range && (
        <div className="vaccine-field">
          <label htmlFor={`${p}-period-value`}>{periodKind === "weeks" ? "Número de semanas" : "Número de meses"}</label>
          <input
            {...field("periodValue", `${p}-period-value`)}
            type="number"
            inputMode="numeric"
            min={range[0]}
            max={range[1]}
            value={periodValue}
            onChange={(event) => { setPeriodValue(event.target.value); clearError("periodValue"); }}
          />
          <span className="form-hint inline">Entre {range[0]} y {range[1]}.</span>
          {error("periodValue", `${p}-period-value`)}
        </div>
      )}

      <div className="vaccine-field">
        <span className="vaccine-field-label" id={`${p}-next-label`}>{text.nextLabel}</span>
        {manual ? (
          <>
            <label className="sr-only" htmlFor={`${p}-next-manual`}>{text.nextManualLabel}</label>
            <input {...field("nextDueOn", `${p}-next-manual`)} type="date" value={manualDate} min={appliedOn} onChange={(event) => { setManualDate(event.target.value); clearError("nextDueOn"); }} />
            {error("nextDueOn", `${p}-next-manual`)}
            <button type="button" className="link-button" onClick={() => { setManual(false); setManualDate(""); clearError("nextDueOn"); }}>Usar fecha calculada</button>
          </>
        ) : (
          <>
            <output data-testid="next-due" aria-labelledby={`${p}-next-label`} className="vaccine-next-due">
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
            <label htmlFor={`${p}-vet`}>Veterinario</label>
            <input {...field("vetName", `${p}-vet`)} value={vetName} maxLength={80} onChange={(event) => { setVetName(event.target.value); clearError("vetName"); }} />
            {error("vetName", `${p}-vet`)}
          </div>

          <div className="vaccine-field">
            <label htmlFor={`${p}-place`}>Lugar</label>
            <input {...field("place", `${p}-place`)} value={place} maxLength={120} onChange={(event) => { setPlace(event.target.value); clearError("place"); }} />
            {error("place", `${p}-place`)}
          </div>
        </>
      )}

      <div className="vaccine-field">
        <label htmlFor={`${p}-photo`}>Foto</label>
        {vaccine?.hasPhoto && <span className="form-hint inline"><strong>Ya tiene foto</strong>. Elige otra para reemplazarla.</span>}
        <input {...field("photo", `${p}-photo`)} type="file" accept="image/jpeg,image/png" onChange={(event) => void onPhoto(event.target.files?.[0])} />
        {error("photo", `${p}-photo`)}
      </div>

      {withCertificate && (
        <div className="vaccine-field">
          <label htmlFor={`${p}-certificate`}>Certificado</label>
          {vaccine?.hasCertificate && <span className="form-hint inline"><strong>Ya tiene certificado</strong>. Elige otro para reemplazarlo.</span>}
          <input {...field("certificate", `${p}-certificate`)} type="file" accept="application/pdf,image/jpeg,image/png" onChange={(event) => onCertificate(event.target.files?.[0])} />
          <span className="form-hint inline">PDF, JPEG o PNG de hasta 5 MB.</span>
          {error("certificate", `${p}-certificate`)}
        </div>
      )}

      <div className="vaccine-form-actions">
        <button type="button" className="button secondary" onClick={onCancel}>Cancelar</button>
        <button type="submit" className="button primary" disabled={saving || preparingPhoto}>{saving ? "Guardando…" : "Guardar"}</button>
      </div>
    </form>
  );
}
