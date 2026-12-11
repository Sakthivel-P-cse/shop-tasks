import type { Evidence, ProofKind, Step } from "@shop/shared";
import type { Prisma } from "@/generated/prisma/client";
import type { AuthUser } from "@/server/auth/guard";
import type { Storage } from "@/server/storage/storage";

/** Everything a checker may need to know about the run being submitted. */
export interface ProofContext {
  actor: AuthUser;
  run: {
    id: string;
    siteId: string;
    site: { lat: number; lng: number; radiusM: number };
    task: { targetLat: number | null; targetLng: number | null; expectedCode: string | null };
  };
  steps: Step[];
  now: Date;
  storage: Storage;
  isPhotoUsed(hash: string): Promise<boolean>;
}

export type StoredProof = Partial<
  Pick<Prisma.ProofUncheckedCreateInput, "photoKey" | "photoHash" | "lat" | "lng" | "accuracyM" | "number" | "scanned">
>;

export type CheckResult = { ok: true; record: StoredProof } | { ok: false; reason: string };

/** One class per proof kind: a new kind is a new checker, not a change to the submit flow. */
export interface ProofChecker {
  kind: ProofKind;
  /** The one-time code is required when the proof depends on where or when it was made. */
  needsNonce: boolean;
  check(evidence: Evidence, ctx: ProofContext): Promise<CheckResult>;
}
