import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { listSpotChecks } from "@/server/automation/spot-check";

export const GET = route(async (req) => Response.json(await listSpotChecks(await requireUser(req))));
