"use client";

import { Notice } from "@/components/ui";
import { createSharedConsultation, deleteSharedAttachment, sharedAttachmentUrl, updateSharedConsultation, uploadSharedAttachment } from "@/lib/access";
import { ApiError, errorMessage } from "@/lib/api";
import {
  CONSULTATION_KINDS,
  EARLIEST_CONSULTATION_YEAR,
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_PDF_BYTES,
  TEMPERATURE_DECIMALS,
  TEMPERATURE_RANGE,
  WEIGHT_DECIMALS,
  WEIGHT_RANGE,
  attachmentUrl,
  createConsultation,
  deleteAttachment,
  formatDecimal,
  nowInSantiago,
  parseDecimal,
  updateConsultation,
  uploadAttachment,
  validateDecimal,
} from "@/lib/history";
import { preparePetPhoto } from "@/lib/pets";
import type { Consultation, ConsultationAttachment, ConsultationInput, ConsultationKind, SharedConsultation, SharedConsultationInput } from "@/lib/types";
import { Trash2, X } from "lucide-react";
import { FormEvent, useState } from "react";

export const CONSULTATION_HELP = "Si no quieres llenar todo, sube fotos de la ficha o los exámenes.";
const LIMIT_MESSAGE = `Puedes adjuntar hasta ${MAX_ATTACHMENTS} archivos por consulta.`;
const WEIGHT_MESSAGE = "Debe estar entre 0,01 y 150 kg";
const TEMPERATURE_MESSAGE = "Debe estar entre 30 y 45 °C";
/** Messages of a typed weight or temperature by problem (see validateDecimal). */
const DECIMAL_MESSAGES = {
  weightKg: { number: "Escribe un número, por ejemplo 12,5", decimals: "Usa como máximo 2 decimales", range: WEIGHT_MESSAGE },
  temperatureC: { number: "Escribe un número, por ejemplo 38,5", decimals: "Usa como máximo 1 decimal", range: TEMPERATURE_MESSAGE },
};
/** Why one upload failed when the server gave no specific reason (network, 5xx). */
const UPLOAD_GENERIC_REASON = "no se pudo enviar";

export type ConsultationSavedResult = { uploadFailed: boolean; uploadMessage?: string };

type CommonProps = {
  petId: string;
  onCancel: () => void;
  /** Called after an attachment already on the server was deleted, so the list behind the form can refresh. */
  onAttachmentRemoved?: () => void;
  /** Shrinks and strips images before upload; defaults to the pet photo pipeline. */
  preparePhoto?: (file: File) => Promise<Blob>;
};

/** The owner's own consultation: doctor and place are free text. */
type OwnerProps = CommonProps & {
  signed?: false;
  consultation?: Consultation;
  onSaved: (consultation: Consultation, result: ConsultationSavedResult) => void;
};

/** A vet signs the consultation: the server fills the doctor and place, so the form hides them and uses the vet routes. */
type SignedProps = CommonProps & {
  signed: true;
  consultation?: SharedConsultation;
  onSaved: (consultation: SharedConsultation, result: ConsultationSavedResult) => void;
};

type Props = OwnerProps | SignedProps;

type PendingFile = { key: number; file: File };

const FIELD_MESSAGES: Record<string, string> = {
  required: "Completa este campo",
  max: "Es demasiado largo",
  future: "No puede ser una fecha futura",
  too_old: `La fecha debe ser de ${EARLIEST_CONSULTATION_YEAR} o posterior`,
  range: "Revisa el valor",
  invalid: "Fecha o valor no válido",
  control: "Contiene caracteres no permitidos",
  format: "El archivo debe ser JPEG, PNG o PDF.",
};

function messageFor(field: string, code: string): string {
  if (code === "range" && field === "weightKg") return WEIGHT_MESSAGE;
  if (code === "range" && field === "temperatureC") return TEMPERATURE_MESSAGE;
  if (code === "future" && field === "occurredTime") return "No puede ser una hora futura";
  return FIELD_MESSAGES[code] || "Revisa este dato";
}

function fieldErrors(problem?: { errors?: Array<{ field: string; code: string }> }): Record<string, string> {
  const out: Record<string, string> = {};
  for (const error of problem?.errors || []) out[error.field] = messageFor(error.field, error.code);
  return out;
}

/** "ficha.png" becomes "ficha.jpg": prepared images are always JPEG. */
function jpegName(name: string): string {
  const stem = name.replace(/\.[^.]*$/, "");
  return `${stem || "imagen"}.jpg`;
}

function isPdf(file: File): boolean {
  return file.type === "application/pdf" || (!file.type && /\.pdf$/i.test(file.name));
}

/** "a", "a ni b", "a, b ni c": the files that could not be uploaded. */
function joinFailures(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ni ${items[items.length - 1]}`;
}

let nextKey = 0;

export function ConsultationForm(props: Props) {
  const { petId, consultation, onCancel, onAttachmentRemoved, preparePhoto = preparePetPhoto, signed = false } = props;
  const p = "consultation";
  const today = nowInSantiago().day;

  const [kind, setKind] = useState<ConsultationKind | "">(consultation?.kind ?? "");
  const [occurredOn, setOccurredOn] = useState(consultation?.occurredOn ?? today);
  const [occurredTime, setOccurredTime] = useState(consultation?.occurredTime ?? "");
  const [doctorName, setDoctorName] = useState(consultation?.doctorName ?? "");
  const [place, setPlace] = useState(consultation?.place ?? "");
  const [weight, setWeight] = useState(consultation?.weightKg != null ? formatDecimal(consultation.weightKg) : "");
  const [temperature, setTemperature] = useState(consultation?.temperatureC != null ? formatDecimal(consultation.temperatureC) : "");
  const [observations, setObservations] = useState(consultation?.observations ?? "");
  const [diagnosis, setDiagnosis] = useState(consultation?.diagnosis ?? "");
  const [medicalOrder, setMedicalOrder] = useState(consultation?.medicalOrder ?? "");
  const [existing, setExisting] = useState<ConsultationAttachment[]>(consultation?.attachments ?? []);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [fileProblems, setFileProblems] = useState<string[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  function clearError(field: string) {
    setErrors((current) => {
      if (!current[field]) return current;
      const rest = { ...current };
      delete rest[field];
      return rest;
    });
  }

  async function onFiles(selected: File[]) {
    if (selected.length === 0) return;
    setPreparing(true);
    const problems: string[] = [];
    const ready: PendingFile[] = [];
    let room = MAX_ATTACHMENTS - existing.length - pending.length;
    let overLimit = false;
    for (const file of selected) {
      if (room <= 0) {
        overLimit = true;
        continue;
      }
      if (isPdf(file)) {
        if (file.size > MAX_ATTACHMENT_PDF_BYTES) problems.push(`${file.name}: El PDF supera el tamaño máximo (5 MB).`);
        else {
          ready.push({ key: ++nextKey, file });
          room -= 1;
        }
        continue;
      }
      if (!file.type.startsWith("image/")) {
        problems.push(`${file.name}: El archivo debe ser JPEG, PNG o PDF.`);
        continue;
      }
      try {
        // Images are shrunk and re-encoded on the device, like the pet photo, so they fit the 1 MB limit.
        const blob = await preparePhoto(file);
        ready.push({ key: ++nextKey, file: new File([blob], jpegName(file.name), { type: blob.type || "image/jpeg" }) });
        room -= 1;
      } catch (caught) {
        problems.push(`${file.name}: ${caught instanceof Error ? caught.message : "No pudimos leer esa imagen."}`);
      }
    }
    if (overLimit) problems.push(LIMIT_MESSAGE);
    setPending((current) => [...current, ...ready]);
    setFileProblems(problems);
    setPreparing(false);
  }

  async function removeExisting(attachment: ConsultationAttachment) {
    if (!consultation) return;
    setRemovingId(attachment.id);
    setFileProblems([]);
    try {
      if (signed) await deleteSharedAttachment(petId, consultation.id, attachment.id);
      else await deleteAttachment(petId, consultation.id, attachment.id);
      setExisting((current) => current.filter((item) => item.id !== attachment.id));
      onAttachmentRemoved?.();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 404) {
        setExisting((current) => current.filter((item) => item.id !== attachment.id));
        onAttachmentRemoved?.();
      } else {
        setFileProblems([`${attachment.filename}: ${errorMessage(caught)}`]);
      }
    } finally {
      setRemovingId(null);
    }
  }

  function validate(): Record<string, string> {
    const found: Record<string, string> = {};
    if (!kind) found.kind = FIELD_MESSAGES.required;
    if (!occurredOn) found.occurredOn = FIELD_MESSAGES.required;
    else if (occurredOn > today) found.occurredOn = FIELD_MESSAGES.future;
    else if (Number(occurredOn.slice(0, 4)) < EARLIEST_CONSULTATION_YEAR) found.occurredOn = FIELD_MESSAGES.too_old;
    else if (occurredTime && occurredOn === today && occurredTime > nowInSantiago().time) found.occurredTime = messageFor("occurredTime", "future");
    const weightProblem = validateDecimal(weight, WEIGHT_RANGE, WEIGHT_DECIMALS);
    if (weightProblem) found.weightKg = DECIMAL_MESSAGES.weightKg[weightProblem];
    const temperatureProblem = validateDecimal(temperature, TEMPERATURE_RANGE, TEMPERATURE_DECIMALS);
    if (temperatureProblem) found.temperatureC = DECIMAL_MESSAGES.temperatureC[temperatureProblem];
    return found;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || preparing) return;
    const weightKg = parseDecimal(weight);
    const temperatureC = parseDecimal(temperature);
    const local = validate();
    setErrors(local);
    setMessage("");
    if (Object.keys(local).length > 0 || !kind) return;

    // Only what was filled is sent: an emptied field is cleared on update. The vet routes take no doctor or place.
    const shared: SharedConsultationInput = { kind, occurredOn };
    if (occurredTime) shared.occurredTime = occurredTime;
    if (weightKg !== undefined) shared.weightKg = weightKg;
    if (temperatureC !== undefined) shared.temperatureC = temperatureC;
    if (observations.trim()) shared.observations = observations.trim();
    if (diagnosis.trim()) shared.diagnosis = diagnosis.trim();
    if (medicalOrder.trim()) shared.medicalOrder = medicalOrder.trim();
    if (consultation) shared.version = consultation.version;
    const input: ConsultationInput = { ...shared };
    if (!signed) {
      if (doctorName.trim()) input.doctorName = doctorName.trim();
      if (place.trim()) input.place = place.trim();
    }

    setSaving(true);
    let result: Consultation | SharedConsultation;
    try {
      if (signed) result = consultation ? await updateSharedConsultation(petId, consultation.id, shared) : await createSharedConsultation(petId, shared);
      else result = consultation ? await updateConsultation(petId, consultation.id, input) : await createConsultation(petId, input);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 422) {
        const found = fieldErrors(caught.problem);
        const visible = new Set(["kind", "occurredOn", "occurredTime", "weightKg", "temperatureC", "observations", "diagnosis", "medicalOrder"]);
        if (!signed) ["doctorName", "place"].forEach((key) => visible.add(key));
        setErrors(found);
        setMessage(Object.keys(found).some((key) => visible.has(key)) ? "Revisa los datos marcados." : errorMessage(caught));
      } else {
        setMessage(errorMessage(caught));
      }
      setSaving(false);
      return;
    }

    // Attachments go after the consultation is saved; a failed file never undoes the consultation.
    const uploaded: ConsultationAttachment[] = [];
    const failures: string[] = [];
    for (const { file } of pending) {
      try {
        uploaded.push(signed ? await uploadSharedAttachment(petId, result.id, file) : await uploadAttachment(petId, result.id, file));
      } catch (caught) {
        const specific = caught instanceof ApiError && [409, 413, 422].includes(caught.status);
        failures.push(`${file.name} (${specific ? errorMessage(caught) : UPLOAD_GENERIC_REASON})`);
      }
    }
    const attachments = [...(result.attachments ?? []), ...uploaded];
    const saved = { ...result, attachments, attachmentCount: (result.attachmentCount ?? 0) + uploaded.length };
    setPending([]);
    setExisting(attachments);
    setSaving(false);

    const outcome: ConsultationSavedResult = { uploadFailed: failures.length > 0 };
    if (failures.length > 0) {
      outcome.uploadMessage = `La consulta quedó guardada, pero no pudimos subir ${joinFailures(failures)}. Vuelve a elegir esos archivos para intentarlo de nuevo.`;
      setMessage(outcome.uploadMessage);
    }
    // The result comes from the same mode as props.onSaved, so its type matches the callback.
    const notify = props.onSaved as (value: Consultation | SharedConsultation, result: ConsultationSavedResult) => void;
    notify(saved, outcome);
  }

  const field = (name: string, id: string) => ({
    id,
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `${id}-error` : undefined,
  });
  const error = (name: string, id: string) =>
    errors[name] ? <span className="field-error" id={`${id}-error`} role="alert">{errors[name]}</span> : null;
  const fileUrl = (attachment: ConsultationAttachment) =>
    consultation ? (signed ? sharedAttachmentUrl : attachmentUrl)(petId, consultation.id, attachment.id) : "#";

  return (
    <form className="vaccine-form consultation-form" onSubmit={submit} noValidate>
      <Notice message={message} kind="error" />
      <p className="form-hint inline">{CONSULTATION_HELP}</p>

      <div className="consultation-grid">
        <div className="vaccine-field">
          <label htmlFor={`${p}-kind`}>Tipo</label>
          <select {...field("kind", `${p}-kind`)} value={kind} onChange={(event) => { setKind(event.target.value as ConsultationKind); clearError("kind"); }}>
            <option value="" disabled>Elige el tipo</option>
            {CONSULTATION_KINDS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          {error("kind", `${p}-kind`)}
        </div>

        <div className="vaccine-field">
          <label htmlFor={`${p}-date`}>Fecha</label>
          <input {...field("occurredOn", `${p}-date`)} type="date" value={occurredOn} max={today} onChange={(event) => { setOccurredOn(event.target.value); clearError("occurredOn"); clearError("occurredTime"); }} />
          {error("occurredOn", `${p}-date`)}
        </div>

        <div className="vaccine-field">
          <label htmlFor={`${p}-time`}>Hora (opcional)</label>
          <input {...field("occurredTime", `${p}-time`)} type="time" value={occurredTime} onChange={(event) => { setOccurredTime(event.target.value); clearError("occurredTime"); }} />
          <span className="form-hint inline">Déjala vacía si no la sabes.</span>
          {error("occurredTime", `${p}-time`)}
        </div>

        {!signed && (
          <>
            <div className="vaccine-field">
              <label htmlFor={`${p}-doctor`}>Doctor</label>
              <input {...field("doctorName", `${p}-doctor`)} value={doctorName} maxLength={80} onChange={(event) => { setDoctorName(event.target.value); clearError("doctorName"); }} />
              {error("doctorName", `${p}-doctor`)}
            </div>

            <div className="vaccine-field">
              <label htmlFor={`${p}-place`}>Lugar</label>
              <input {...field("place", `${p}-place`)} value={place} maxLength={120} onChange={(event) => { setPlace(event.target.value); clearError("place"); }} />
              {error("place", `${p}-place`)}
            </div>
          </>
        )}

        <div className="vaccine-field">
          <label htmlFor={`${p}-weight`}>Peso (kg)</label>
          <input {...field("weightKg", `${p}-weight`)} inputMode="decimal" value={weight} maxLength={7} onChange={(event) => { setWeight(event.target.value); clearError("weightKg"); }} />
          <span className="form-hint inline">Entre 0,01 y 150 kg, hasta 2 decimales. No cambia el peso de la ficha.</span>
          {error("weightKg", `${p}-weight`)}
        </div>

        <div className="vaccine-field">
          <label htmlFor={`${p}-temperature`}>Temperatura (°C)</label>
          <input {...field("temperatureC", `${p}-temperature`)} inputMode="decimal" value={temperature} maxLength={5} onChange={(event) => { setTemperature(event.target.value); clearError("temperatureC"); }} />
          <span className="form-hint inline">Entre 30 y 45 °C, hasta 1 decimal.</span>
          {error("temperatureC", `${p}-temperature`)}
        </div>
      </div>

      <div className="vaccine-field">
        <label htmlFor={`${p}-observations`}>Observaciones</label>
        <textarea {...field("observations", `${p}-observations`)} rows={3} value={observations} maxLength={2000} onChange={(event) => { setObservations(event.target.value); clearError("observations"); }} />
        {error("observations", `${p}-observations`)}
      </div>

      <div className="vaccine-field">
        <label htmlFor={`${p}-diagnosis`}>Diagnóstico</label>
        <textarea {...field("diagnosis", `${p}-diagnosis`)} rows={2} value={diagnosis} maxLength={1000} onChange={(event) => { setDiagnosis(event.target.value); clearError("diagnosis"); }} />
        {error("diagnosis", `${p}-diagnosis`)}
      </div>

      <div className="vaccine-field">
        <label htmlFor={`${p}-order`}>Orden médica</label>
        <textarea {...field("medicalOrder", `${p}-order`)} rows={3} value={medicalOrder} maxLength={2000} onChange={(event) => { setMedicalOrder(event.target.value); clearError("medicalOrder"); }} />
        {error("medicalOrder", `${p}-order`)}
      </div>

      <div className="vaccine-field">
        <label htmlFor={`${p}-files`}>Adjuntos</label>
        {existing.length > 0 && (
          <ul className="consultation-files" aria-label="Archivos adjuntos">
            {existing.map((attachment) => (
              <li key={attachment.id}>
                <a className="vaccine-link" href={fileUrl(attachment)} download>{attachment.filename}</a>
                <button type="button" className="button ghost compact" aria-label={`Eliminar adjunto ${attachment.filename}`} disabled={removingId !== null || saving} onClick={() => void removeExisting(attachment)}>
                  <Trash2 size={14} /> Eliminar
                </button>
              </li>
            ))}
          </ul>
        )}
        <input
          id={`${p}-files`}
          type="file"
          multiple
          accept="image/*,application/pdf"
          disabled={preparing || saving}
          aria-describedby={`${p}-files-hint`}
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            void onFiles(files);
          }}
        />
        <span className="form-hint inline" id={`${p}-files-hint`}>Fotos o PDF de hasta 5 MB; hasta {MAX_ATTACHMENTS} archivos por consulta. Se suben al guardar.</span>
        {pending.length > 0 && (
          <ul className="consultation-files" aria-label="Archivos por subir">
            {pending.map(({ key, file }) => (
              <li key={key}>
                <span>{file.name}</span>
                <button type="button" className="button ghost compact" aria-label={`Quitar ${file.name}`} disabled={saving} onClick={() => setPending((current) => current.filter((item) => item.key !== key))}>
                  <X size={14} /> Quitar
                </button>
              </li>
            ))}
          </ul>
        )}
        {fileProblems.map((problem) => <span key={problem} className="field-error" role="alert">{problem}</span>)}
      </div>

      <div className="vaccine-form-actions">
        <button type="button" className="button secondary" onClick={onCancel}>Cancelar</button>
        <button type="submit" className="button primary" disabled={saving || preparing}>{saving ? "Guardando…" : "Guardar"}</button>
      </div>
    </form>
  );
}
