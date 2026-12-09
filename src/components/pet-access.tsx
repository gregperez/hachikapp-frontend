"use client";

import { LoadingState, Notice } from "@/components/ui";
import { ApiError, errorMessage } from "@/lib/api";
import { decideAccess, inviteWalker, listAccess, revokeAccess } from "@/lib/access";
import { formatDate } from "@/lib/format";
import type { AccessEntry } from "@/lib/types";
import { Check, Send, UserMinus, X } from "lucide-react";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

/** What an approved vet sees (the access request email says the same). */
export const VET_ACCESS_SCOPE = "El acceso de un veterinario incluye sus vacunas, desparasitantes e historial médico.";
const SUSPENDED_TITLE = "No puedes aprobar a un veterinario suspendido. Puedes rechazar la solicitud.";
const SUSPENDED_APPROVE = "Este veterinario está suspendido, por eso no puedes aprobar su solicitud. Puedes rechazarla.";

function inviteError(caught: unknown): string {
  if (caught instanceof ApiError) {
    if (caught.status === 409) {
      return /deactivated/i.test(caught.message)
        ? "La cuenta de este paseador está desactivada y no se la puede invitar."
        : "Ese correo ya pertenece a otro tipo de cuenta, por lo que no podemos invitarlo como paseador.";
    }
    if (caught.status === 429) return "Enviaste demasiadas invitaciones. Espera un momento e intenta de nuevo.";
    if (caught.status === 503) return "Las invitaciones a paseadores no están disponibles por ahora. Intenta más tarde.";
  }
  return errorMessage(caught);
}

function approveError(caught: unknown): string {
  return caught instanceof ApiError && caught.status === 409 ? SUSPENDED_APPROVE : errorMessage(caught);
}

function suspendedVet(entry: AccessEntry): boolean {
  return entry.kind === "vet" && !entry.verified;
}

function kindLabel(entry: AccessEntry): string {
  return entry.kind === "vet" ? "Veterinario" : "Paseador";
}

export function PetAccess({ petId }: { petId: string }) {
  const [entries, setEntries] = useState<AccessEntry[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState<{ id: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [inviting, setInviting] = useState(false);
  const [invite, setInvite] = useState<{ message: string; kind: "success" | "error" } | null>(null);
  const scrolled = useRef(false);

  const load = useCallback(async () => {
    try {
      const result = await listAccess(petId);
      setEntries(Array.isArray(result) ? result : []);
      setLoadError("");
    } catch (caught) {
      setLoadError(errorMessage(caught));
      setEntries((current) => current ?? []);
    }
  }, [petId]);

  useEffect(() => {
    void load();
  }, [load]);

  const loaded = entries !== null;
  useEffect(() => {
    if (!loaded || scrolled.current) return;
    scrolled.current = true;
    if (window.location.hash === "#accesos") {
      const node = document.getElementById("accesos");
      if (node && typeof node.scrollIntoView === "function") node.scrollIntoView();
    }
  }, [loaded]);

  async function act(entry: AccessEntry, action: () => Promise<void>, describe: (caught: unknown) => string) {
    setBusy(true);
    setActionError(null);
    try {
      await action();
      setConfirmId(null);
      await load();
    } catch (caught) {
      setActionError({ id: entry.id, message: describe(caught) });
    } finally {
      setBusy(false);
    }
  }

  async function submitInvite(event: FormEvent) {
    event.preventDefault();
    const value = email.trim();
    if (!value || inviting) return;
    setInviting(true);
    setInvite(null);
    try {
      await inviteWalker(petId, value);
      setEmail("");
      setInvite({ message: "Invitación enviada. Si el paseador aún no tiene cuenta, le llegará un correo para crearla.", kind: "success" });
      await load();
    } catch (caught) {
      setInvite({ message: inviteError(caught), kind: "error" });
    } finally {
      setInviting(false);
    }
  }

  if (!entries) return <section id="accesos" className="panel"><LoadingState /></section>;

  const pending = entries.filter((entry) => entry.status === "pending");
  const active = entries.filter((entry) => entry.status === "active");

  function badge(entry: AccessEntry) {
    if (entry.kind !== "vet") return null;
    return entry.verified
      ? <span className="status-badge success"><i />Veterinario verificado</span>
      : <span className="status-badge danger"><i />Veterinario suspendido</span>;
  }

  function errorFor(entry: AccessEntry) {
    return actionError?.id === entry.id ? <span className="field-error" role="alert">{actionError.message}</span> : null;
  }

  return (
    <section id="accesos" className="panel pet-access">
      <div className="panel-heading">
        <div><h2>Quién tiene acceso</h2><p>Veterinarios y paseadores que pueden ver esta ficha</p></div>
      </div>
      <div className="pet-section-body">
        <Notice message={loadError} kind="error" />
        <p className="pet-access-scope">{VET_ACCESS_SCOPE}</p>

        {pending.length > 0 && (
          <>
            <h3>Solicitudes pendientes</h3>
            <ul className="pet-tag-list">
              {pending.map((entry) => (
                <li key={entry.id} className="pet-tag-row">
                  <div className="pet-tag-main">
                    <strong>{entry.name}</strong>
                    <p>
                      <span>{kindLabel(entry)}</span>
                      {entry.clinic && <span>{entry.clinic}</span>}
                      {badge(entry)}
                      <span>Solicitó el {formatDate(entry.requestedAt)}</span>
                    </p>
                    {errorFor(entry)}
                  </div>
                  <div className="pet-tag-actions">
                    <button type="button" className="button primary compact" aria-label="Aprobar" disabled={busy || suspendedVet(entry)} title={suspendedVet(entry) ? SUSPENDED_TITLE : undefined} onClick={() => act(entry, () => decideAccess(entry.id, true), approveError)}><Check size={14} /> Aprobar</button>
                    <button type="button" className="button secondary compact" aria-label="Rechazar" disabled={busy} onClick={() => act(entry, () => decideAccess(entry.id, false), errorMessage)}><X size={14} /> Rechazar</button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}

        {!loadError && active.length === 0 && pending.length === 0 && (
          <p className="pet-section-empty">Nadie más tiene acceso a esta ficha.</p>
        )}

        {active.length > 0 && (
          <ul className="pet-tag-list">
            {active.map((entry) => (
              <li key={entry.id} className="pet-tag-row">
                <div className="pet-tag-main">
                  <strong>{entry.name}</strong>
                  <p>
                    <span>{kindLabel(entry)}</span>
                    {entry.clinic && <span>{entry.clinic}</span>}
                    {badge(entry)}
                    <span>Desde el {formatDate(entry.decidedAt ?? entry.requestedAt)}</span>
                  </p>
                </div>
                {confirmId === entry.id ? (
                  <div className="pet-tag-confirm" role="group" aria-label={`Confirmar quitar acceso a ${entry.name}`}>
                    <span>¿Quitar el acceso a {entry.name}? Dejará de ver esta ficha.</span>
                    <button type="button" className="button danger compact" disabled={busy} onClick={() => act(entry, () => revokeAccess(entry.id), errorMessage)}>Quitar acceso</button>
                    <button type="button" className="button secondary compact" onClick={() => setConfirmId(null)}>Cancelar</button>
                    {errorFor(entry)}
                  </div>
                ) : (
                  <div className="pet-tag-actions">
                    <button type="button" className="button ghost compact" aria-label={`Quitar acceso a ${entry.name}`} disabled={busy} onClick={() => { setActionError(null); setConfirmId(entry.id); }}><UserMinus size={14} /> Quitar acceso</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        <form className="pet-access-invite" onSubmit={submitInvite} noValidate>
          <h3>Invitar a un paseador</h3>
          <Notice message={invite?.message} kind={invite?.kind} />
          <label htmlFor="walker-email">Correo del paseador</label>
          <input id="walker-email" type="email" autoComplete="off" value={email} maxLength={254} onChange={(event) => { setEmail(event.target.value); setInvite(null); }} />
          <button type="submit" className="button primary compact" disabled={inviting || !email.trim()}><Send size={14} /> Invitar</button>
        </form>
      </div>
    </section>
  );
}
