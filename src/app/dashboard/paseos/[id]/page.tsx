"use client";

import { PetAvatar } from "@/components/pet-avatar";
import { LoadingState, Notice, PageHeader } from "@/components/ui";
import { getSharedPet, postComment } from "@/lib/access";
import { ApiError, errorMessage } from "@/lib/api";
import { sexLabel, sizeLabel, speciesLabel } from "@/lib/pets";
import type { SharedPet } from "@/lib/types";
import { ArrowLeft, HeartPulse, IdCard, MessageSquareText, Phone, Send } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";

const NO_ACCESS = "No tienes acceso a esta mascota";
const COMMENT_MAX = 500;
const COMMENT_EMPTY = "Escribe un comentario antes de enviarlo.";
const COMMENT_SENT = "Comentario enviado. Su dueño lo verá en la ficha.";
const COMMENT_LIMIT = "Llegaste al límite de comentarios de hoy para esta mascota";

/**
 * A pet as its walker sees it. Only the walker's whitelist is rendered (photo, traits, allergies,
 * conditions, temperament and the owners' contact), and only the fields the API sent: chip, weight,
 * birth date, surgeries or address are never shown, even if a payload carried them.
 */
export default function WalkPage() {
  const { id } = useParams<{ id: string }>();
  const [pet, setPet] = useState<SharedPet | null>(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    getSharedPet(id)
      .then(setPet)
      .catch((caught) => setLoadError(caught instanceof ApiError && caught.status === 404 ? NO_ACCESS : errorMessage(caught)));
  }, [id]);

  const back = <Link href="/dashboard/paseos" className="button secondary"><ArrowLeft size={16} /> Volver a mis paseos</Link>;

  if (loadError) {
    return (
      <>
        <PageHeader eyebrow="MIS PASEOS" title="Ficha no disponible" description="No pudimos abrir esta ficha." />
        <Notice message={loadError} kind="error" />
        {back}
      </>
    );
  }
  if (!pet) return <LoadingState />;

  const health = pet.health;
  const traits: Array<[string, string]> = [
    ["Especie", speciesLabel(pet.species)],
    ["Raza", pet.breed ?? ""],
    ["Color", pet.color ?? ""],
    ["Sexo", pet.sex ? sexLabel(pet.sex) : ""],
    ["Tamaño", pet.size ? sizeLabel(pet.size) : ""],
    ["Rasgos característicos", pet.distinctiveFeatures ?? ""],
  ];
  const healthLists: Array<[string, string[]]> = health
    ? [["Alergias", health.allergies ?? []], ["Condiciones especiales", health.specialConditions ?? []]]
    : [];
  const hasHealth = Boolean(health && (health.temperament || healthLists.some(([, items]) => items.length > 0)));
  const contacts = [
    { label: "Dueño", name: pet.owner?.fullName, phones: [pet.owner?.phone, pet.owner?.phoneAlt] },
    { label: "Segundo contacto", name: pet.secondOwner?.fullName, phones: [pet.secondOwner?.phone] },
  ]
    .map((contact) => ({ ...contact, phones: contact.phones.filter((phone): phone is string => Boolean(phone)) }))
    .filter((contact) => contact.name || contact.phones.length > 0);

  return (
    <>
      <PageHeader eyebrow="MIS PASEOS" title={pet.name} description="Ficha compartida por sus dueños." actions={back} />

      <section className="panel pet-hero">
        <PetAvatar pet={pet} size="hero" />
        <div className="pet-hero-copy">
          <h2>{pet.name}</h2>
          <p>{[speciesLabel(pet.species), pet.breed].filter(Boolean).join(" · ")}</p>
        </div>
      </section>

      <div className="pet-detail-grid">
        <section className="panel">
          <div className="panel-heading icon-heading"><span className="metric-icon indigo"><IdCard size={20} /></span><div><h2>Rasgos</h2><p>Para reconocer a {pet.name} en el paseo</p></div></div>
          <dl className="pet-facts">
            {traits.filter(([, value]) => value).map(([label, value]) => (
              <div key={label} className={label === "Rasgos característicos" ? "wide" : undefined}><dt>{label}</dt><dd>{value}</dd></div>
            ))}
          </dl>
        </section>

        {hasHealth && health && (
          <section className="panel">
            <div className="panel-heading icon-heading"><span className="metric-icon amber"><HeartPulse size={20} /></span><div><h2>Salud</h2><p>Lo que debes tener presente en el paseo</p></div></div>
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

        {contacts.length > 0 && (
          <section className="panel">
            <div className="panel-heading icon-heading"><span className="metric-icon green"><Phone size={20} /></span><div><h2>Contacto</h2><p>Para avisar ante cualquier emergencia</p></div></div>
            <dl className="pet-facts single">
              {contacts.map((contact) => (
                <div key={contact.label} className="wide">
                  <dt>{contact.label}</dt>
                  {contact.name && <dd>{contact.name}</dd>}
                  {contact.phones.map((phone, index) => (
                    <dd key={index}><a href={`tel:${phone.replace(/[^\d+]/g, "")}`}>{phone}</a></dd>
                  ))}
                </div>
              ))}
            </dl>
          </section>
        )}
      </div>

      <div className="pet-sections">
        <CommentBox petId={pet.id} />
      </div>
    </>
  );
}

function CommentBox({ petId }: { petId: string }) {
  const [body, setBody] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [result, setResult] = useState<{ message: string; kind: "success" | "error" } | null>(null);
  const [sending, setSending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    setResult(null);
    const text = body.trim();
    if (!text) {
      setFieldError(COMMENT_EMPTY);
      return;
    }
    setFieldError("");
    setSending(true);
    try {
      await postComment(petId, text);
      setBody("");
      setResult({ message: COMMENT_SENT, kind: "success" });
    } catch (caught) {
      // The API answers the daily limit with 409; 429 is the generic rate limit, same meaning for the walker.
      const status = caught instanceof ApiError ? caught.status : 0;
      const message = status === 409 || status === 429 ? COMMENT_LIMIT : status === 404 ? NO_ACCESS : errorMessage(caught);
      setResult({ message, kind: "error" });
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="panel">
      <div className="panel-heading icon-heading"><span className="metric-icon indigo"><MessageSquareText size={20} /></span><div><h2>Comentario del paseo</h2><p>Opcional: cuéntale al dueño cómo le fue hoy</p></div></div>
      <form className="pet-section-body walk-comment" onSubmit={submit} noValidate>
        <Notice message={result?.message} kind={result?.kind} />
        <label htmlFor="walk-comment">Comentario (opcional)</label>
        <textarea
          id="walk-comment"
          value={body}
          maxLength={COMMENT_MAX}
          rows={4}
          placeholder="Ej: paseo tranquilo, tomó agua al volver."
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={fieldError ? "walk-comment-error" : undefined}
          onChange={(event) => { setBody(event.target.value); setFieldError(""); }}
        />
        <span className="public-counter">{body.length}/{COMMENT_MAX}</span>
        {fieldError && <span className="field-error" id="walk-comment-error" role="alert">{fieldError}</span>}
        <button type="submit" className="button primary" disabled={sending}>
          {sending ? <span className="spinner" /> : <Send size={16} />} Dejar un comentario
        </button>
      </form>
    </section>
  );
}
