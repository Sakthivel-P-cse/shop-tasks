import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { myProgress } from "@/server/ranking/rankings";

export const GET = route(async (req) => Response.json(await myProgress(await requireUser(req), new Date())));
