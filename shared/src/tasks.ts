import { z } from "zod";

export const proofKindSchema = z.enum(["CHECK", "PHOTO", "LOCATION", "QR", "NUMBER", "OTP"]);
export type ProofKind = z.infer<typeof proofKindSchema>;

const stepSchema = z.object({
  name: z.string().trim().min(1, "Step name is required").max(80),
  proofs: z.array(proofKindSchema).min(1).max(6).refine((proofs) => new Set(proofs).size === proofs.length, {
    message: "Choose each proof once per step",
  }),
});
export type Step = z.infer<typeof stepSchema>;

export const taskTypeSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  steps: z.array(stepSchema).min(1).max(10),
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
  repeat: z.enum(["ONCE", "DAILY"]),
  startToday: z.boolean().optional(),
  referencePhotoKey: z.string().min(1).max(120).nullish(),
  voiceNoteKey: z.string().min(1).max(120).nullish(),
  targetLat: z.number().min(-90).max(90).nullish(),
  targetLng: z.number().min(-180).max(180).nullish(),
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

export const evidenceSchema = z.object({
  step: z.number().int().min(0).max(9),
  kind: proofKindSchema,
  photoKey: z.string().min(1).max(120).optional(),
  location: readingSchema.optional(),
  number: z.number().optional(),
  scanned: z.string().min(1).max(200).optional(),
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

export const checkInSchema = z.object({ nonce: z.string().min(1).max(100), location: readingSchema });
export const forceOutSchema = z.object({ reason: runReasonSchema });
