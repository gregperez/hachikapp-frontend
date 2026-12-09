export const ENTITY_IDS = {
  USERS: "USERS",
  ROLES: "ROLES",
  USERS_PRIVILEGES: "USERS_PRIVILEGES",
  AUDIT_EVENTS: "AUDIT_EVENTS",
  SETTINGS: "SETTINGS",
  TAGS: "TAGS",
} as const;

export type EntityId = (typeof ENTITY_IDS)[keyof typeof ENTITY_IDS];
export type RouteId = EntityId;

export const PERMISSION_ACTIONS = ["create", "read", "update", "delete"] as const;
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

export type PermissionRequirement = {
  entity: EntityId;
  action: PermissionAction;
};

export type Permission = {
  entity: EntityId;
  create: boolean;
  read: boolean;
  update: boolean;
  delete: boolean;
};

export type Role = {
  id: string;
  name: string;
  active: boolean;
  routes: RouteId[];
  permissions: Permission[];
  createdAt?: string;
  updatedAt?: string;
};

export type AccountType = "owner" | "vet" | "walker";

export type User = {
  id: string;
  name: string;
  email: string;
  active: boolean;
  isAdmin: boolean;
  roles: Role[];
  permissions: Permission[];
  /** Absent on older payloads: a user without accountType is an owner. */
  accountType?: AccountType;
  /** Only meaningful for vets: an admin verified the professional. */
  verified?: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export type Session = {
  familyId: string;
  current: boolean;
  issuedAt: string;
  lastSeenAt: string;
  expiresAt: string;
  clientLabel: string;
  ipPrefix?: string;
};

export type AuditEvent = {
  id: string;
  occurredAt: string;
  category: string;
  action: string;
  outcome: string;
  actorId: string;
  subjectType: string;
  subjectId?: string;
  requestId?: string;
  metadata?: Record<string, unknown>;
};

export type AuditFilters = {
  action: string;
  outcome: string;
  actorId: string;
  subjectId: string;
  from: string;
  to: string;
};

export type PublicSettings = {
  displayName: string;
  logoUrl: string;
  defaultLocale: string;
};

export type AppSettings = PublicSettings & {
  version: number;
  /** Effective public signup switch: whether anyone can create an account. */
  signupEnabled: boolean;
  /** Effective minimum password length (8-64; 8 while unset). */
  passwordMinLength: number;
  updatedAt?: string;
  updatedBy?: string;
};

export type ThemePreference = "light" | "dark" | "system";

export type PersonalPreferences = {
  theme: ThemePreference;
  locale: string;
  timeZone: string;
};

export type CursorPage<T> = {
  data: T[];
  limit: number;
  hasNext: boolean;
  nextCursor?: string;
};

export type ApiEnvelope<T> = {
  status: number;
  message: string;
  data: T;
};

export type ApiProblem = {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  code?: string;
  requestId?: string;
  errors?: Array<{ field: string; code: string }>;
};

export type PetSpecies = "dog" | "cat" | "other";
export type PetSex = "male" | "female" | "unknown";
export type PetSize = "" | "small" | "medium" | "large" | "giant";
export type PetVisibility = "hidden" | "lost_only" | "always";
export type PetPublicField =
  | "photo"
  | "species"
  | "breed"
  | "color"
  | "sex"
  | "age"
  | "size"
  | "distinctiveFeatures"
  | "allergies"
  | "specialConditions"
  | "surgeries"
  | "temperament"
  | "ownerName"
  | "contactButton"
  | "comuna"
  | "secondOwner";

export type PetHealth = {
  allergies: string[];
  surgeries: string[];
  specialConditions: string[];
  temperament: string;
};

export type PetOwner = {
  fullName: string;
  address: string;
  comuna: string;
  phone: string;
  phoneAlt: string;
};

export type PetSecondOwner = {
  fullName: string;
  phone: string;
};

export type Pet = {
  id: string;
  name: string;
  species: PetSpecies;
  breed: string;
  color: string;
  sex: PetSex;
  birthDate: string;
  chipNumber: string;
  weightKg: number | null;
  size: PetSize;
  distinctiveFeatures: string;
  health: PetHealth;
  owner: PetOwner;
  secondOwner: PetSecondOwner;
  publicVisibility: Record<PetPublicField, PetVisibility>;
  photoUrl?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type PetRequest = Omit<Pet, "id" | "photoUrl" | "createdAt" | "updatedAt" | "secondOwner" | "version"> & {
  version?: number;
  secondOwner?: PetSecondOwner;
};

export type TagKind = "physical" | "digital";
export type TagStatus = "unassigned" | "active" | "disabled";

export type PetTag = {
  id: string;
  code: string;
  kind: TagKind;
  status: TagStatus;
  petId?: string;
  activatedAt?: string;
  disabledAt?: string;
  createdAt: string;
  url: string;
};

export type TagBatch = {
  id: string;
  label: string;
  quantity: number;
  createdBy?: string;
  createdAt: string;
};

export type PublicProfile = {
  name: string;
  photoUrl?: string;
  species?: string;
  breed?: string;
  color?: string;
  sex?: string;
  size?: string;
  ageMonths?: number;
  distinctiveFeatures?: string;
  allergies?: string[];
  specialConditions?: string[];
  surgeries?: string[];
  temperament?: string;
  ownerFirstName?: string;
  secondOwnerFirstName?: string;
  comuna?: string;
  canContact: boolean;
  lost: boolean;
};

export type PublicTagView = {
  state: "active" | "unassigned" | "disabled";
  profile?: PublicProfile;
};

export type ScanReceipt = {
  scanId: string;
  scanToken: string;
};

export type PublicContact = {
  phone: string;
  whatsappUrl: string;
};

export type ScanMessage = {
  id: string;
  body: string;
  finderName?: string;
  finderPhone?: string;
  createdAt: string;
};

export type ScanWithMessages = {
  id: string;
  tagCode: string;
  scannedAt: string;
  userAgentFamily: "ios" | "android" | "desktop" | "other";
  phoneRevealedAt?: string;
  location?: ScanLocation;
  messages: ScanMessage[];
};

export type ScanLocation = {
  lat: number;
  lng: number;
  accuracyM: number;
  at: string;
};

export type NotificationPayload = {
  petName: string;
  tagCode?: string;
  scannedAt?: string;
  vaccineName?: string;
  /** Deworming reminders name the product here instead of vaccineName. */
  productName?: string;
  dueOn?: string;
  appliedOn?: string;
  place?: string;
  vetName?: string;
  clinic?: string;
  decision?: "approved" | "rejected" | "invited";
  walkerName?: string;
  comment?: string;
  device?: "ios" | "android" | "desktop" | "other";
  location?: ScanLocation;
  message?: { body: string; finderName?: string; finderPhone?: string };
  phoneRevealed?: boolean;
};

export type AppNotification = {
  id: string;
  kind:
    | "tag_scanned"
    | "location_shared"
    | "finder_message"
    | "phone_revealed"
    | "vaccine_due_soon"
    | "vaccine_due"
    | "vaccine_overdue"
    | "deworming_due_soon"
    | "deworming_due"
    | "deworming_overdue"
    | "access_requested"
    | "access_decided"
    | "walker_comment";
  petId: string;
  tagId?: string;
  /** The dose of a vaccine or deworming reminder. */
  vaccineId?: string;
  scanId?: string;
  payload: NotificationPayload;
  readAt?: string;
  createdAt: string;
};

export type FinderMessageInput = {
  body: string;
  finderName?: string;
  finderPhone?: string;
  website?: string;
};

/** Vaccines and dewormings share the dose shape (Vaccine, SharedVaccine); a deworming's name is its product. */
export type DoseKind = "vaccine" | "deworming";

export type VaccinePeriodKind = "single" | "weeks" | "months" | "yearly";
export type VaccineStatus = "superseded" | "single" | "overdue" | "due_soon" | "up_to_date";

export type Vaccine = {
  id: string;
  petId: string;
  name: string;
  appliedOn: string;
  periodKind: VaccinePeriodKind;
  periodValue?: number;
  nextDueOn?: string;
  nextDueManual: boolean;
  vetName?: string;
  place?: string;
  hasPhoto: boolean;
  hasCertificate: boolean;
  status: VaccineStatus;
  /** true for a dose signed by a vet: the owner cannot edit or delete it. */
  locked: boolean;
  /** Signature copied when the vet signed the dose (only on locked doses). */
  recordedByLabel?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type VaccineInput = {
  name: string;
  appliedOn: string;
  periodKind: VaccinePeriodKind;
  periodValue?: number;
  nextDueOn?: string;
  vetName?: string;
  place?: string;
  version?: number;
};

export type AccessKind = "vet" | "walker";
export type AccessStatus = "pending" | "active";

/** One row of a pet's "who has access" list (owner view). */
export type AccessEntry = {
  id: string;
  kind: AccessKind;
  status: AccessStatus;
  name: string;
  clinic?: string;
  /** false on a vet means the vet is suspended. */
  verified: boolean;
  requestedAt: string;
  decidedAt?: string;
};

/** A pet shared with the caller, as listed in "Mis pacientes" / "Mis paseos". chipNumber: vets only. */
export type SharedPetSummary = {
  id: string;
  kind: AccessKind;
  name: string;
  species: PetSpecies;
  photoUrl?: string;
  chipNumber?: string;
};

export type SharedPetHealth = {
  allergies: string[];
  specialConditions: string[];
  temperament: string;
  /** Vets only. */
  surgeries?: string[];
};

export type SharedPetOwner = {
  fullName?: string;
  /** Walkers only. */
  phone?: string;
  phoneAlt?: string;
};

/** A shared pet as a vet or walker sees it; every field beyond the basics depends on the viewer's kind. */
export type SharedPet = {
  id: string;
  kind: AccessKind;
  name: string;
  species: PetSpecies;
  photoUrl?: string;
  breed?: string;
  color?: string;
  sex?: PetSex;
  size?: PetSize;
  distinctiveFeatures?: string;
  birthDate?: string;
  chipNumber?: string;
  weightKg?: number;
  health?: SharedPetHealth;
  owner?: SharedPetOwner;
  secondOwner?: PetSecondOwner;
};

/** A walker comment as the pet's owner sees it. */
export type Comment = {
  id: string;
  walkerName: string;
  body: string;
  createdAt: string;
};

/** A vaccine dose as a vet sees it on a patient. */
export type SharedVaccine = {
  id: string;
  name: string;
  appliedOn: string;
  periodKind: VaccinePeriodKind;
  periodValue?: number;
  nextDueOn?: string;
  nextDueManual: boolean;
  vetName?: string;
  place?: string;
  hasPhoto: boolean;
  hasCertificate: boolean;
  /** Signed doses cannot be changed except by the vet who signed them. */
  locked: boolean;
  recordedByLabel?: string;
  signedByMe: boolean;
  status: VaccineStatus;
  version: number;
};

/** vetName and place are filled by the server from the vet's profile. */
export type SharedVaccineInput = {
  name: string;
  appliedOn: string;
  periodKind: VaccinePeriodKind;
  periodValue?: number;
  nextDueOn?: string;
  version?: number;
};

/** The type of a consultation of the medical history. Vaccines and dewormings keep their own sections. */
export type ConsultationKind = "control" | "illness" | "emergency" | "surgery" | "exams" | "dental" | "grooming";

/** A file of a consultation, without its bytes: download it from .../attachments/{id}. */
export type ConsultationAttachment = {
  id: string;
  filename: string;
  contentType: "image/jpeg" | "image/png" | "application/pdf";
  createdAt: string;
};

/** Fields every viewer of a consultation gets. occurredTime is "HH:MM", absent when the time is unknown. */
type ConsultationFields = {
  id: string;
  kind: ConsultationKind;
  occurredOn: string;
  occurredTime?: string;
  doctorName?: string;
  place?: string;
  weightKg?: number;
  temperatureC?: number;
  observations?: string;
  diagnosis?: string;
  medicalOrder?: string;
  attachmentCount: number;
  attachments: ConsultationAttachment[];
  /** Signature copied when a vet signed the consultation. */
  recordedByLabel?: string;
  version: number;
};

/**
 * A consultation as its owner sees it. `locked` is true while the signing vet keeps its access; the owner still
 * never edits a signed consultation (one with recordedByLabel), and deletes it only when `deletable` is true.
 */
export type Consultation = ConsultationFields & {
  petId: string;
  locked: boolean;
  deletable: boolean;
  createdAt: string;
  updatedAt: string;
};

/** A consultation as a vet sees it on a patient: changes only on the ones the vet signed. */
export type SharedConsultation = ConsultationFields & {
  signedByMe: boolean;
};

/** Only kind and occurredOn are required; version is required on update. */
export type ConsultationInput = {
  kind: ConsultationKind;
  occurredOn: string;
  occurredTime?: string;
  doctorName?: string;
  place?: string;
  weightKg?: number;
  temperatureC?: number;
  observations?: string;
  diagnosis?: string;
  medicalOrder?: string;
  version?: number;
};

/** The vet signs the consultation: the server fills the doctor name and place from the vet's profile. */
export type SharedConsultationInput = Omit<ConsultationInput, "doctorName" | "place">;

export type HistorySource = "consultation" | "vaccine" | "deworming";

/** One entry of a pet's medical history: exactly one of consultation and dose is set, by source. Doses have no time. */
export type HistoryEntry = {
  source: HistorySource;
  id: string;
  occurredOn: string;
  occurredTime?: string;
  consultation?: Consultation;
  dose?: Vaccine;
};

/** One entry of a patient's medical history as a vet sees it. */
export type SharedHistoryEntry = {
  source: HistorySource;
  id: string;
  occurredOn: string;
  occurredTime?: string;
  consultation?: SharedConsultation;
  dose?: SharedVaccine;
};
