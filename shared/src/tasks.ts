import { z } from "zod";
import { normalizePhone } from "./phone";

export const proofKindSchema = z.enum(["CHECK", "PHOTO", "LOCATION", "QR", "NUMBER", "OTP"]);
export type ProofKind = z.infer<typeof proofKindSchema>;

const stepSchema = z.object({
  name: z.string().trim().min(1, "Step name is required").max(80),
  proofs: z.array(proofKindSchema).min(1).max(6).refine((proofs) => new Set(proofs).size === proofs.length, {
    message: "Choose each proof once per step",
  }),
  /** LOCATION only: SITE checks the shop, TASK checks the task's own point (the customer's address). */
  target: z.enum(["SITE", "TASK"]).optional(),
  /** QR only: ANY accepts a product barcode and stores it; SITE (default) needs the shop's code. */
  scan: z.enum(["SITE", "ANY"]).optional(),
});
export type Step = z.infer<typeof stepSchema>;

export const taskTypeSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  steps: z
    .array(stepSchema)
    .min(1)
    .max(10)
    .refine(
      (steps) => !steps.some((s) => s.proofs.includes("OTP")) || steps.every((s) => s.proofs.every((p) => p !== "PHOTO" && p !== "QR")),
      "A delivery with a customer code cannot also ask for photos or code scans",
    ),
  trackLocation: z.boolean().optional(),
  active: z.boolean().optional(),
});
export const taskTypeUpdateSchema = taskTypeSchema.partial();
export type TaskTypeCreate = z.infer<typeof taskTypeSchema>;
export type TaskTypeUpdate = z.infer<typeof taskTypeUpdateSchema>;

export const dateSchema = z.iso.date();
export const deadlineTimeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm (24-hour time)");

export const taskCreateSchema = z.object({
  taskTypeId: z.uuid(),
  title: z.string().trim().min(1, "Title is required").max(120),
  details: z.string().trim().max(2000).default(""),
  siteId: z.uuid(),
  assigneeId: z.uuid().nullish(),
  deadlineTime: deadlineTimeSchema,
  repeat: z.enum(["ONCE", "DAILY", "WEEKLY", "MONTHLY"]),
  /** AUTO: the checked-in staff member with the fewest open tasks gets it. */
  assignMode: z.enum(["PERSON", "SITE_OPEN", "AUTO"]).optional(),
  startToday: z.boolean().optional(),
  referencePhotoKey: z.string().min(1).max(120).nullish(),
  voiceNoteKey: z.string().min(1).max(120).nullish(),
  targetLat: z.number().min(-90).max(90).nullish(),
  targetLng: z.number().min(-180).max(180).nullish(),
  address: z.string().trim().min(1).max(200).nullish(),
  customerPhone: z
    .string()
    .nullish()
    .refine((v) => !v || normalizePhone(v) !== null, "Not a valid Indian mobile number"),
  cashDue: z.number().min(0).max(10_000_000).nullish(),
  /** The code a QR step must match, e.g. a product barcode. */
  expectedCode: z.string().trim().min(1).max(200).nullish(),
});
export type TaskCreate = z.infer<typeof taskCreateSchema>;

export const runStatusSchema = z.enum(["PENDING", "IN_PROGRESS", "SUBMITTED", "APPROVED", "FAILED", "OVERDUE", "EXCUSED"]);
export type RunStatus = z.infer<typeof runStatusSchema>;
export const runReasonSchema = z.string().trim().min(1, "A reason is required").max(500);

export interface PublicTaskType {
  id: string;
  name: string;
  steps: Step[];
  trackLocation: boolean;
  active: boolean;
}

export interface PublicRun {
  id: string;
  taskId: string;
  date: string;
  siteId: string;
  assigneeId: string | null;
  steps: Step[];
  /** How many steps are done; the next step to submit has this index. */
  stepsDone: number;
  /** An automatic task that its holder has not accepted yet. */
  needsAccept: boolean;
  /** Set when a delivery's cash does not match what was due. */
  flagReason: string | null;
  dueAt: string;
  status: RunStatus;
  submittedAt: string | null;
  reviewedAt: string | null;
  reason: string | null;
  assignee: { id: string; name: string; phone: string } | null;
  site: { id: string; name: string };
  task: {
    id: string;
    title: string;
    details: string;
    hasReferencePhoto: boolean;
    hasVoiceNote: boolean;
    address: string | null;
    cashDue: number | null;
    /** Only the assignee, managers and admins receive this. */
    customerPhone: string | null;
    /** Made by the system (an event or a spot check), not by a person. */
    automatic: boolean;
  };
}

export interface PublicLeave {
  id: string;
  userId: string;
  fromDate: string;
  toDate: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  approvedById: string | null;
  user: { id: string; name: string };
}

export const readingSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyM: z.number().min(0).max(100_000),
  mocked: z.boolean(),
});

/** What the delivery screen sends while it is open. */
export const positionSchema = readingSchema.pick({ lat: true, lng: true, accuracyM: true });
export type Position = z.infer<typeof positionSchema>;

export const evidenceSchema = z.object({
  step: z.number().int().min(0).max(9),
  kind: proofKindSchema,
  photoKey: z.string().min(1).max(120).optional(),
  location: readingSchema.optional(),
  number: z.number().optional(),
  scanned: z.string().min(1).max(200).optional(),
  /** The six digits the customer gives (OTP). */
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code").optional(),
});
export type Evidence = z.infer<typeof evidenceSchema>;

export const submitProofSchema = z.object({
  /** Made by the phone for each send, so a repeated send is recognised. */
  submissionId: z.uuid(),
  nonce: z.string().min(1).max(100).optional(),
  evidence: z.array(evidenceSchema).max(60).default([]),
  integrityToken: z.string().min(1).max(10_000).optional(),
});
export type SubmitProof = z.infer<typeof submitProofSchema>;

/** One step's send. The step number comes from the URL. */
export const submitStepSchema = z.object({
  submissionId: z.uuid(),
  nonce: z.string().min(1).max(100).optional(),
  evidence: z.array(evidenceSchema.omit({ step: true })).max(20).default([]),
  integrityToken: z.string().min(1).max(10_000).optional(),
});
export type SubmitStep = z.infer<typeof submitStepSchema>;

export const checkInSchema = z.object({
  nonce: z.string().min(1).max(100),
  location: readingSchema,
  integrityToken: z.string().min(1).max(10_000).optional(),
});
export const forceOutSchema = z.object({ reason: runReasonSchema });
