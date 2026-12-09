"use client";

import { PatientHistory } from "@/components/patient-history";
import { PatientDewormings, PatientVaccines } from "@/components/patient-vaccines";
import { PetAvatar } from "@/components/pet-avatar";
import { LoadingState, Notice, PageHeader } from "@/components/ui";
import { getSharedPet } from "@/lib/access";
import { ApiError, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { petAge, sexLabel, sizeLabel, speciesLabel } from "@/lib/pets";
import type { SharedPet } from "@/lib/types";
import { ArrowLeft, Cpu, HeartPulse, IdCard, UserRound } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

const NO_ACCESS = "No tienes acceso a esta mascota";

/** A patient's file as its vet sees it. Only the fields the API sent are shown: no placeholders for private data. */
export default function PatientPage() {
  const { id } = useParams<{ id: string }>();
  const [pet, setPet] = useState<SharedPet | null>(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    getSharedPet(id)
      .then(setPet)
      .catch((caught) => setLoadError(caught instanceof ApiError && caught.status === 404 ? NO_ACCESS : errorMessage(caught)));
  }, [id]);

  const back = <Link href="/dashboard/pacientes" className="button secondary"><ArrowLeft size={16} /> Volver a mis pacientes</Link>;

  if (loadError) {
    return (
      <>
        <PageHeader eyebrow="MIS PACIENTES" title="Ficha no disponible" description="No pudimos abrir esta ficha." />
        <Notice message={loadError} kind="error" />
        {back}
      </>
    );
  }
  if (!pet) return <LoadingState />;

  const age = pet.birthDate ? petAge(pet.birthDate) : "";
  const health = pet.health;
  const identity: Array<[string, string]> = [
    ["Especie", speciesLabel(pet.species)],
    ["Raza", pet.breed ?? ""],
    ["Color", pet.color ?? ""],
    ["Sexo", pet.sex ? sexLabel(pet.sex) : ""],
    ["Nacimiento", pet.birthDate ? `${formatDate(`${pet.birthDate}T12:00:00`)}${age ? ` (${age})` : ""}` : ""],
    ["Microchip", pet.chipNumber ?? ""],
    ["Peso", pet.weightKg != null ? `${pet.weightKg.toLocaleString("es-CL")} kg` : ""],
    ["Tamaño", pet.size ? sizeLabel(pet.size) : ""],
    ["Rasgos característicos", pet.distinctiveFeatures ?? ""],
  ];
  const healthLists: Array<[string, string[]]> = health
    ? [["Alergias", health.allergies], ["Condiciones especiales", health.specialConditions], ["Cirugías", health.surgeries ?? []]]
    : [];
  const hasHealth = Boolean(health && (health.temperament || healthLists.some(([, items]) => items.length > 0)));
  const ownerName = pet.owner?.fullName;

  return (
    <>
      <PageHeader eyebrow="MIS PACIENTES" title={pet.name} description="Ficha compartida por sus dueños." actions={back} />

      <section className="panel pet-hero">
        <PetAvatar pet={pet} size="hero" />
        <div className="pet-hero-copy">
          <h2>{pet.name}</h2>
          <p>{[speciesLabel(pet.species), pet.breed, age].filter(Boolean).join(" · ")}</p>
          {pet.chipNumber && (
            <div className="pet-card-tags">
              <span className="status-badge success"><Cpu size={12} /> Chip {pet.chipNumber}</span>
            </div>
          )}
        </div>
      </section>

      <div className="pet-detail-grid">
        <section className="panel">
          <div className="panel-heading icon-heading"><span className="metric-icon indigo"><IdCard size={20} /></span><div><h2>Identificación</h2><p>Datos de su carnet</p></div></div>
          <dl className="pet-facts">
            {identity.filter(([, value]) => value).map(([label, value]) => (
              <div key={label} className={label === "Rasgos característicos" ? "wide" : undefined}><dt>{label}</dt><dd>{value}</dd></div>
            ))}
          </dl>
        </section>

        {hasHealth && health && (
          <section className="panel">
            <div className="panel-heading icon-heading"><span className="metric-icon amber"><HeartPulse size={20} /></span><div><h2>Salud</h2><p>Condiciones a tener presentes</p></div></div>
            <dl className="pet-facts single">
              {healthLists.filter(([, items]) => items.length > 0).map(([label, items]) => (
                <div key={label} className="wide">
                  <dt>{label}</dt>
                  <dd><ul className="tag-list">{items.map((item) => <li key={item} className="tag">{item}</li>)}</ul></dd>
                </div>
              ))}
              {health.temperament && <div className="wide"><dt>Temperamento</dt><dd>{health.temperament}</dd></div>}
            </dl>
          </section>
        )}

        {ownerName && (
          <section className="panel">
            <div className="panel-heading icon-heading"><span className="metric-icon green"><UserRound size={20} /></span><div><h2>Dueño</h2><p>Quien te dio acceso a la ficha</p></div></div>
            <dl className="pet-facts single">
              <div><dt>Nombre</dt><dd>{ownerName}</dd></div>
            </dl>
          </section>
        )}
      </div>

      {pet.kind === "vet" && (
        <div className="pet-sections">
          <PatientVaccines petId={pet.id} species={pet.species} />
          <PatientDewormings petId={pet.id} species={pet.species} />
          <PatientHistory petId={pet.id} />
        </div>
      )}
    </>
  );
}
