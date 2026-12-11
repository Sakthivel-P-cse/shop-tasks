import { z, ZodError } from "zod";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";

export interface RouteContext<P> {
  params: Promise<P>;
}

function errorResponse(e: AppError): Response {
  const retryAfter = (e.details as { retryAfter?: number } | undefined)?.retryAfter;
  return Response.json(
    { error: { code: e.code, message: e.message, details: e.details } },
    { status: e.status, headers: retryAfter ? { "retry-after": String(retryAfter) } : undefined },
  );
}

export function route<P = Record<string, never>>(handler: (req: Request, params: P) => Promise<Response>) {
  return async (req: Request, ctx?: RouteContext<P>): Promise<Response> => {
    try {
      return await handler(req, (await ctx?.params) as P);
    } catch (e) {
      if (e instanceof AppError) return errorResponse(e);
      if (e instanceof ZodError) {
        return errorResponse(new AppError("VALIDATION", e.issues[0]?.message ?? "Invalid input", e.issues));
      }
      console.error(e);
      return errorResponse(new AppError("INTERNAL", "Something went wrong"));
    }
  };
}

export async function parseBody<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new AppError("VALIDATION", "Body must be JSON");
  }
  return schema.parse(body);
}

/** Reads a text body but stops at `maxBytes`, whatever the headers claim. */
export async function readText(req: Request, maxBytes: number): Promise<string> {
  const tooBig = () => new AppError("VALIDATION", "The file is larger than 1 MB");
  if (Number(req.headers.get("content-length") ?? 0) > maxBytes) throw tooBig();
  const reader = req.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw tooBig();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function getCookie(req: Request, name: string): string | undefined {
  for (const part of req.headers.get("cookie")?.split(";") ?? []) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return undefined;
}

/** Blocks other websites from using a visitor's cookies. */
export function assertSameOrigin(req: Request): void {
  if (req.headers.get("origin") !== new URL(env.APP_ORIGIN).origin) {
    throw new AppError("FORBIDDEN", "Request from an unknown origin");
  }
}
