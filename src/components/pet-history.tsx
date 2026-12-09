"use client";

import { ConsultationForm, type ConsultationSavedResult } from "@/components/consultation-form";
import { LoadingState, Notice } from "@/components/ui";
import { DOSE_TEXT } from "@/components/vaccine-form";
import { ApiError, errorMessage } from "@/lib/api";
import {
  attachmentUrl,
  consultationKindLabel,
  deleteConsultation,
  formatDecimal,
  listHistory,
  ownerCanDelete,
  ownerCanEdit,
} from "@/lib/history";
import { formatDate } from "@/lib/format";
import type {
  Consultation,
  CursorPage,
  HistoryEntry,
  HistorySource,
  SharedConsultation,
  SharedHistoryEntry,
  SharedVaccine,
  Vaccine,
} from "@/lib/types";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

export const HISTORY_EMPTY = "Aún no hay consultas registradas. Agrega la primera o sube los papeles antiguos.";
const SECTION_ID = "historial";
const SUMMARY_LENGTH = 160;

type AnyConsultation = Consultation | SharedConsultation;
type AnyEntry = HistoryEntry | SharedHistoryEntry;
type AnyDose = Vaccine | SharedVaccine;

/** What changes between the owner's history and the vet's view of a patient. */
export type HistoryViewer = {
  /** true for a vet: consultations are signed and go through the /v1/shared routes. */
  signed: boolean;
  subtitle: string;
  load: (petId: string, cursor?: string) => Promise<CursorPage<AnyEntry>>;
  remove: (petId: string, consultationId: string) => Promise<void>;
  fileUrl: (petId: string, consultationId: string, attachmentId: string) => string;
  canEdit: (consultation: AnyConsultation) => boolean;
  canDelete: (consultation: AnyConsultation) => boolean;
};

type FormState = { key: number; consultation?: AnyConsultation } | null;

const entryKey = (entry: AnyEntry) => `${entry.source}:${entry.id}`;

function day(value: string): string {
  return formatDate(`${value}T12:00:00`);
}

function summaryOf(consultation: AnyConsultation): string {
  const text = (consultation.diagnosis || consultation.observations || "").replace(/\s+/g, " ").trim();
  return text.length > SUMMARY_LENGTH ? `${text.slice(0, SUMMARY_LENGTH - 1)}…` : text;
}

function hasDetail(consultation: AnyConsultation): boolean {
  return consultation.weightKg != null || consultation.temperatureC != null || Boolean(consultation.observations)
    || Boolean(consultation.diagnosis) || Boolean(consultation.medicalOrder) || (consultation.attachments?.length ?? 0) > 0;
}

type SectionProps = {
  petId: string;
  viewer: HistoryViewer;
  /** Test seam: forwarded to the form to avoid canvas processing. */
  preparePhoto?: (file: File) => Promise<Blob>;
};

/**
 * The medical history (#historial): consultations, vaccines and dewormings in the order the server gives
 * (newest first), page by page. Doses are read-only here and link to their own sections.
 */
export function HistorySection({ petId, viewer, preparePhoto }: SectionProps) {
  const [entries, setEntries] = useState<AnyEntry[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | undefined>();
  const [loadError, setLoadError] = useState("");
  const [moreError, setMoreError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [form, setForm] = useState<FormState>(null);
  const [banner, setBanner] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<{ id: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [openDetail, setOpenDetail] = useState<Set<string>>(new Set());
  const section = useRef<HTMLElement>(null);
  const formWrap = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);
  const formKey = useRef(0);
  /** Bumped on every reload from the first page, so a "Ver más" answer from before it is dropped. */
  const generation = useRef(0);

  const { load: loadPage } = viewer;
  const load = useCallback(async () => {
    generation.current += 1;
    try {
      const page = await loadPage(petId);
      setEntries(Array.isArray(page?.data) ? page.data : []);
      setNextCursor(page?.hasNext ? page.nextCursor : undefined);
      setLoadError("");
      setMoreError("");
    } catch (caught) {
      setLoadError(errorMessage(caught));
      setEntries((current) => current ?? []);
    }
  }, [loadPage, petId]);

  useEffect(() => {
    void load();
  }, [load]);

  const loaded = entries !== null;
  useEffect(() => {
    if (!loaded || scrolled.current) return;
    scrolled.current = true;
    if (window.location.hash === `#${SECTION_ID}`) {
      const node = section.current;
      if (node && typeof node.scrollIntoView === "function") node.scrollIntoView();
    }
  }, [loaded]);

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    const started = generation.current;
    setLoadingMore(true);
    setMoreError("");
    try {
      const page = await loadPage(petId, nextCursor);
      if (started !== generation.current) return;
      const more = Array.isArray(page?.data) ? page.data : [];
      setEntries((current) => {
        const seen = new Set((current ?? []).map(entryKey));
        return [...(current ?? []), ...more.filter((entry) => !seen.has(entryKey(entry)))];
      });
      setNextCursor(page?.hasNext ? page.nextCursor : undefined);
    } catch (caught) {
      if (started === generation.current) setMoreError(errorMessage(caught));
    } finally {
      setLoadingMore(false);
    }
  }

  function clearMessages() {
    setBanner("");
    setDeleteError(null);
  }

  function openForm(consultation?: AnyConsultation) {
    clearMessages();
    setConfirmId(null);
    setForm({ key: ++formKey.current, consultation });
    // Wait for the form to mount, then bring it into view and focus its first field.
    setTimeout(() => {
      const wrap = formWrap.current;
      if (!wrap) return;
      if (typeof wrap.scrollIntoView === "function") wrap.scrollIntoView({ block: "nearest" });
      wrap.querySelector<HTMLElement>("select, input, textarea")?.focus();
    }, 0);
  }

  function onSaved(consultation: AnyConsultation, result: ConsultationSavedResult) {
    // A failed attachment reopens the saved consultation in edit mode, so a retry updates it instead of duplicating it.
    setForm(result.uploadFailed ? { key: ++formKey.current, consultation } : null);
    setDeleteError(null);
    setBanner(result.uploadFailed ? result.uploadMessage ?? "" : "");
    void load();
  }

  async function remove(consultation: AnyConsultation) {
    setBusy(true);
    clearMessages();
    try {
      await viewer.remove(petId, consultation.id);
      setConfirmId(null);
      await load();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 404) {
        setConfirmId(null);
        await load();
      } else {
        setDeleteError({ id: consultation.id, message: errorMessage(caught) });
      }
    } finally {
      setBusy(false);
    }
  }

  function toggleDetail(key: string) {
    setOpenDetail((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function actions(consultation: AnyConsultation, name: string) {
    const editable = viewer.canEdit(consultation);
    const deletable = viewer.canDelete(consultation);
    if (!editable && !deletable) return null;
    if (confirmId === consultation.id) {
      return (
        <div className="pet-tag-confirm" role="group" aria-label={`Confirmar eliminación de ${name}`}>
          <span>¿Eliminar esta consulta y sus adjuntos? No se puede deshacer.</span>
          <button type="button" className="button danger compact" onClick={() => remove(consultation)} disabled={busy}>Eliminar</button>
          <button type="button" className="button secondary compact" onClick={() => setConfirmId(null)}>Cancelar</button>
          {deleteError?.id === consultation.id && <span className="field-error" role="alert">{deleteError.message}</span>}
        </div>
      );
    }
    return (
      <div className="pet-tag-actions">
        {editable && (
          <button type="button" className="button secondary compact" aria-label={`Editar ${name}`} onClick={() => openForm(consultation)}><Pencil size={14} /> Editar</button>
        )}
        {deletable && (
          <button type="button" className="button ghost compact" aria-label={`Eliminar ${name}`} onClick={() => { clearMessages(); setConfirmId(consultation.id); }} disabled={busy}><Trash2 size={14} /> Eliminar</button>
        )}
      </div>
    );
  }

  function detail(consultation: AnyConsultation) {
    const texts: Array<[string, string | undefined]> = [
      ["Observaciones", consultation.observations],
      ["Diagnóstico", consultation.diagnosis],
      ["Orden médica", consultation.medicalOrder],
    ];
    const attachments = consultation.attachments ?? [];
    return (
      <dl className="pet-facts history-detail">
        {consultation.weightKg != null && <div><dt>Peso</dt><dd>{formatDecimal(consultation.weightKg)} kg</dd></div>}
        {consultation.temperatureC != null && <div><dt>Temperatura</dt><dd>{formatDecimal(consultation.temperatureC)} °C</dd></div>}
        {texts.filter(([, value]) => value).map(([label, value]) => (
          <div key={label} className="wide"><dt>{label}</dt><dd className="history-text">{value}</dd></div>
        ))}
        {attachments.length > 0 && (
          <div className="wide">
            <dt>Adjuntos</dt>
            <dd>
              <ul className="consultation-files">
                {attachments.map((attachment) => (
                  <li key={attachment.id}>
                    <a className="vaccine-link" href={viewer.fileUrl(petId, consultation.id, attachment.id)} download>{attachment.filename}</a>
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        )}
      </dl>
    );
  }

  function consultationEntry(key: string, consultation: AnyConsultation) {
    const kind = consultationKindLabel(consultation.kind);
    const when = `${day(consultation.occurredOn)}${consultation.occurredTime ? `, ${consultation.occurredTime} h` : ""}`;
    const meta = [consultation.doctorName, consultation.place].filter(Boolean).join(" · ");
    const summary = summaryOf(consultation);
    const count = consultation.attachmentCount ?? consultation.attachments?.length ?? 0;
    const open = openDetail.has(key);
    return (
      <>
        <div className="vaccine-row">
          <div className="pet-tag-main">
            <strong>{kind}</strong>
            <p>
              <span>{when}</span>
              {count > 0 && <span>{count === 1 ? "1 adjunto" : `${count} adjuntos`}</span>}
            </p>
            {consultation.recordedByLabel && <p><span className="status-badge success"><i />Registrada por {consultation.recordedByLabel}</span></p>}
            {meta && <p>{meta}</p>}
            {summary && !open && <p className="history-summary">{summary}</p>}
            {hasDetail(consultation) && (
              <button type="button" className="link-button" aria-expanded={open} onClick={() => toggleDetail(key)}>
                {open ? "Ocultar detalle" : "Ver detalle"}
              </button>
            )}
          </div>
          {actions(consultation, `consulta ${kind} del ${day(consultation.occurredOn)}`)}
        </div>
        {open && detail(consultation)}
      </>
    );
  }

  function doseEntry(source: Exclude<HistorySource, "consultation">, dose: AnyDose) {
    const text = DOSE_TEXT[source];
    const meta = [dose.vetName, dose.place].filter(Boolean).join(" · ");
    return (
      <div className="vaccine-row">
        <div className="pet-tag-main">
          <strong>{dose.name}</strong>
          <p>
            <span className="status-badge neutral"><i />{source === "vaccine" ? "Vacuna" : "Desparasitante"}</span>
            <span>{text.appliedOn} {day(dose.appliedOn)}</span>
          </p>
          {dose.locked && <p><span className="status-badge success"><i />{text.signedBy(dose.recordedByLabel || text.someVet)}</span></p>}
          {meta && <p>{meta}</p>}
          <p className="vaccine-links"><a className="vaccine-link" href={`#${text.sectionId}`}>Ver en {text.title}</a></p>
        </div>
      </div>
    );
  }

  if (!entries) return <section id={SECTION_ID} className="panel"><LoadingState /></section>;

  const editing = form?.consultation;

  return (
    <section id={SECTION_ID} ref={section} className="panel pet-vaccines pet-history">
      <div className="panel-heading">
        <div><h2>Historial médico</h2><p>{viewer.subtitle}</p></div>
        {!form && (
          <button type="button" className="button primary compact" onClick={() => openForm()}>
            <Plus size={16} /> Registrar consulta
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
            {viewer.signed ? (
              <ConsultationForm
                signed
                key={form.key}
                petId={petId}
                consultation={editing as SharedConsultation | undefined}
                onSaved={onSaved}
                onCancel={() => setForm(null)}
                onAttachmentRemoved={() => void load()}
                preparePhoto={preparePhoto}
              />
            ) : (
              <ConsultationForm
                key={form.key}
                petId={petId}
                consultation={editing as Consultation | undefined}
                onSaved={onSaved}
                onCancel={() => setForm(null)}
                onAttachmentRemoved={() => void load()}
                preparePhoto={preparePhoto}
              />
            )}
          </div>
        )}

        {!loadError && entries.length === 0 && <p className="pet-section-empty">{HISTORY_EMPTY}</p>}

        <ul className="vaccine-list">
          {entries.map((entry) => {
            const key = entryKey(entry);
            return (
              <li key={key} className="vaccine-item history-entry">
                {entry.source === "consultation" && entry.consultation
                  ? consultationEntry(key, entry.consultation)
                  : entry.source !== "consultation" && entry.dose ? doseEntry(entry.source, entry.dose) : null}
              </li>
            );
          })}
        </ul>

        {moreError && <Notice message={moreError} kind="error" />}
        {nextCursor && (
          <button type="button" className="button secondary compact history-more" onClick={() => void loadMore()} disabled={loadingMore}>
            {loadingMore ? "Cargando…" : "Ver más"}
          </button>
        )}
      </div>
    </section>
  );
}

const OWNER_VIEWER: HistoryViewer = {
  signed: false,
  subtitle: "Consultas, vacunas y desparasitantes, de la más reciente a la más antigua",
  load: listHistory,
  remove: deleteConsultation,
  fileUrl: attachmentUrl,
  // The owner never edits a signed consultation, and deletes only what the backend marks as deletable.
  canEdit: (consultation) => ownerCanEdit(consultation as Consultation),
  canDelete: (consultation) => ownerCanDelete(consultation as Consultation),
};

type Props = {
  petId: string;
  /** Test seam: forwarded to the form to avoid canvas processing. */
  preparePhoto?: (file: File) => Promise<Blob>;
};

/** The owner's medical history on the pet's file. */
export function PetHistory({ petId, preparePhoto }: Props) {
  return <HistorySection petId={petId} viewer={OWNER_VIEWER} preparePhoto={preparePhoto} />;
}
