"use client";

import { HistorySection, type HistoryViewer } from "@/components/pet-history";
import { deleteSharedConsultation, listSharedHistory, sharedAttachmentUrl } from "@/lib/access";
import type { Consultation, SharedConsultation } from "@/lib/types";

const signedByMe = (consultation: Consultation | SharedConsultation) => "signedByMe" in consultation && consultation.signedByMe === true;

const VET_VIEWER: HistoryViewer = {
  signed: true,
  subtitle: "Las consultas que registres quedan firmadas con tu nombre",
  load: listSharedHistory,
  remove: deleteSharedConsultation,
  fileUrl: sharedAttachmentUrl,
  // A vet sees every entry but changes only the consultations it signed.
  canEdit: signedByMe,
  canDelete: signedByMe,
};

type Props = {
  petId: string;
  /** Test seam: forwarded to the form to avoid canvas processing. */
  preparePhoto?: (file: File) => Promise<Blob>;
};

/** A patient's medical history (#historial) as its vet sees it. */
export function PatientHistory({ petId, preparePhoto }: Props) {
  return <HistorySection petId={petId} viewer={VET_VIEWER} preparePhoto={preparePhoto} />;
}
