import { route } from "@/lib/http";
import { getMe } from "@/server/auth/account";
import { requireUser } from "@/server/auth/guard";

export const GET = route(async (req) => Response.json(await getMe(await requireUser(req, { allowIncomplete: true }))));
