"use client";

import { PetAvatar } from "@/components/pet-avatar";
import { useSession } from "@/components/session-provider";
import { LoadingState, Notice, PageHeader } from "@/components/ui";
import { listShared, requestByChip, requestNotSent } from "@/lib/access";
import { ApiError, errorMessage } from "@/lib/api";
import { sanitizeChipInput, speciesLabel } from "@/lib/pets";
import type { SharedPetSummary } from "@/lib/types";
import { ArrowRight, Cpu, Send, Stethoscope } from "lucide-react";
import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";

/** Same text whether the chip matched or not, so the answer never reveals which pets exist. */
const REQUEST_ACK = "Si el chip existe, avisamos a sus dueños. Te llegará un aviso cuando respondan.";
const TOO_MANY = "Demasiados intentos, intenta más tarde";
const CHIP_LENGTH = "El número de chip tiene entre 9 y 15 dígitos (normalmente 15).";
/** A never-verified vet and a suspended one both have verified === false: one neutral text serves both. */
const UNVERIFIED = "Tu cuenta de veterinario no está verificada. Un administrador debe verificarla.";

export default function PatientsPage() {
  const { user } = useSession();
  const [patients, setPatients] = useState<SharedPetSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setPatients(await listShared());
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const unverified = user?.verified === false;

  return (
    <>
      <PageHeader eyebrow="VETERINARIA" title="Mis pacientes" description="Las mascotas cuyos dueños te dieron acceso." />
      {unverified && <Notice message={UNVERIFIED} kind="error" />}
      <Notice message={error} kind="error" />

      <ChipRequest />

      {loading ? (
        <LoadingState />
      ) : patients.length === 0 && !error ? (
        <section className="panel empty-state pet-empty">
          <span className="pet-empty-icon"><Stethoscope size={30} /></span>
          <h3>Aún no tienes pacientes</h3>
          <p>Solicita acceso con el número de microchip. Cuando el dueño apruebe, la mascota aparecerá aquí.</p>
        </section>
      ) : (
        <ul className="pet-grid">
          {patients.map((patient) => (
            <li key={patient.id}>
              <Link href={`/dashboard/pacientes/${patient.id}`} className="pet-card">
                <PetAvatar pet={patient} size="large" />
                <div className="pet-card-body">
                  <h2>{patient.name}</h2>
                  <p>{speciesLabel(patient.species)}</p>
                  {patient.chipNumber && (
                    <div className="pet-card-tags">
                      <span className="status-badge neutral"><Cpu size={12} /> Chip {patient.chipNumber}</span>
                    </div>
                  )}
                </div>
                <ArrowRight size={18} className="pet-card-arrow" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function ChipRequest() {
  const [chip, setChip] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [result, setResult] = useState<{ message: string; kind: "success" | "error" } | null>(null);
  const [sending, setSending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    setResult(null);
    // Same rule as the pet form: digits only (sanitized while typing), 9 to 15 of them.
    if (chip.length < 9 || chip.length > 15) {
      setFieldError(CHIP_LENGTH);
      return;
    }
    setFieldError("");
    setSending(true);
    try {
      await requestByChip(chip);
      setResult({ message: REQUEST_ACK, kind: "success" });
      setChip("");
    } catch (caught) {
      // Rate limit and "not sent" failures are reported; any other answer gets the same text as a success, so nothing leaks.
      if (caught instanceof ApiError && caught.status === 429) setResult({ message: TOO_MANY, kind: "error" });
      else if (requestNotSent(caught)) setResult({ message: errorMessage(caught), kind: "error" });
      else setResult({ message: REQUEST_ACK, kind: "success" });
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="panel">
      <div className="panel-heading"><div><h2>Solicitar acceso a un paciente</h2><p>Escribe el número de microchip que leíste. Sus dueños deciden si te dan acceso.</p></div></div>
      <form className="pet-section-body" onSubmit={submit} noValidate>
        <Notice message={result?.message} kind={result?.kind} />
        <label htmlFor="patient-chip">Número de microchip</label>
        <input
          id="patient-chip"
          inputMode="numeric"
          autoComplete="off"
          value={chip}
          placeholder="15 dígitos, ej: 900123456789012"
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={fieldError ? "patient-chip-error" : undefined}
          onChange={(event) => { setChip(sanitizeChipInput(event.target.value)); setFieldError(""); }}
        />
        {fieldError && <span className="field-error" id="patient-chip-error" role="alert">{fieldError}</span>}
        <button type="submit" className="button primary" disabled={sending}>
          {sending ? <span className="spinner" /> : <Send size={16} />} Solicitar acceso
        </button>
      </form>
    </section>
  );
}
