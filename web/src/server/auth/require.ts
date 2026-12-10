import { AppError } from "@/lib/errors";
import type { AuthUser } from "./guard";

export function requireAdmin(actor: AuthUser): void {
  if (actor.role !== "ADMIN") throw new AppError("FORBIDDEN", "Only an admin can do this");
}
