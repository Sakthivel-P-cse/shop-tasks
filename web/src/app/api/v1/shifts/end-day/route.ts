import { route } from "@/lib/http";
import { requireUser } from "@/server/auth/guard";
import { endDay } from "@/server/shifts/service";

export const POST = route(async (req) => Response.json(await endDay(await requireUser(req), new Date())));
