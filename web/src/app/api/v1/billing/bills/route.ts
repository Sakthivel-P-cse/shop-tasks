import { route } from "@/lib/http";
import { listBills } from "@/server/billing/import";
import { requireUser } from "@/server/auth/guard";

export const GET = route(async (req) => Response.json(await listBills(await requireUser(req, { roles: ["ADMIN"] }))));
