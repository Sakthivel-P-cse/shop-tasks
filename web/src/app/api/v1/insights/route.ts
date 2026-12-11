import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { insights } from "@/server/ranking/insights";

export const GET = route(async (req) => Response.json(await insights(await requireUser(req), new Date())));
