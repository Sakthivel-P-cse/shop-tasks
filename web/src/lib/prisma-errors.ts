import { Prisma } from "@/generated/prisma/client";

export const isPrismaError = (e: unknown, code: "P2002" | "P2034"): boolean =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === code;
