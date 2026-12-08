"use client";

import { PetAvatar } from "@/components/pet-avatar";
import { LoadingState, Notice, PageHeader } from "@/components/ui";
import { listShared } from "@/lib/access";
import { errorMessage } from "@/lib/api";
import { speciesLabel } from "@/lib/pets";
import type { SharedPetSummary } from "@/lib/types";
import { ArrowRight, Footprints } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

/** A walker's list of the pets their owners shared with them. */
export default function WalksPage() {
  const [walks, setWalks] = useState<SharedPetSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    listShared()
      .then(setWalks)
      .catch((caught) => setError(errorMessage(caught)))
      .finally(() => setLoading(false));
  }, []);

  return (
    <>
      <PageHeader eyebrow="PASEOS" title="Mis paseos" description="Las mascotas que sus dueños te confiaron." />
      <Notice message={error} kind="error" />

      {loading ? (
        <LoadingState />
      ) : walks.length === 0 && !error ? (
        <section className="panel empty-state pet-empty">
          <span className="pet-empty-icon"><Footprints size={30} /></span>
          <h3>Aún no tienes paseos</h3>
          <p>Cuando un dueño te invite a pasear a su mascota, aparecerá aquí.</p>
        </section>
      ) : (
        <ul className="pet-grid">
          {walks.map((walk) => (
            <li key={walk.id}>
              <Link href={`/dashboard/paseos/${walk.id}`} className="pet-card">
                <PetAvatar pet={walk} size="large" />
                <div className="pet-card-body">
                  <h2>{walk.name}</h2>
                  <p>{speciesLabel(walk.species)}</p>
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
