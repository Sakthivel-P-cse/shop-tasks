import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { reviewProofs } from "@/server/proof/review";

/** What the person sent for this task (photos as short-lived links), plus any refused attempts. Auditors only. */
export const GET = route<{ id: string }>(async (req, { id }) =>
  Response.json(await reviewProofs(await requireUser(req, { roles: ["ADMIN", "MANAGER"] }), id)),
);
