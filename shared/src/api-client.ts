export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** Mobile returns the stored token; the web uses cookies and returns null. */
  getAccessToken: () => Promise<string | null>;
  /** Resolve false if the session is over; throw if the server could not be reached. */
  refresh: () => Promise<boolean>;
  onSignedOut: () => void;
}

interface ErrorBody {
  error?: { code?: string; message?: string; details?: unknown };
}

const MAX_WAIT_SECONDS = 5;

export function createApiClient(o: ApiClientOptions) {
  let refreshing: Promise<boolean> | null = null;

  async function send(path: string, init: RequestInit): Promise<Response> {
    const token = await o.getAccessToken();
    const headers: Record<string, string> = { ...(init.headers as Record<string, string> | undefined) };
    if (token) headers.authorization = `Bearer ${token}`;
    if (typeof init.body === "string" && !headers["content-type"]) headers["content-type"] = "application/json";
    return o.fetch(o.baseUrl + path, { ...init, headers });
  }

  async function toError(res: Response): Promise<ApiError> {
    const body = (await res.json().catch(() => ({}))) as ErrorBody;
    return new ApiError(
      body.error?.code ?? "INTERNAL",
      body.error?.message ?? "Something went wrong",
      res.status,
      body.error?.details,
    );
  }

  /** A short "slow down" is waited out once. The server refused before doing anything, so sending again is safe. */
  async function sendPatiently(path: string, init: RequestInit): Promise<Response> {
    const res = await send(path, init);
    const wait = res.status === 429 ? Number(res.headers.get("retry-after")) : 0;
    if (!(wait > 0 && wait <= MAX_WAIT_SECONDS)) return res;
    await new Promise((resolve) => setTimeout(resolve, wait * 1000));
    return send(path, init);
  }

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res = await sendPatiently(path, init);
    if (!res.ok) {
      const error = await toError(res);
      if (error.code !== "UNAUTHENTICATED") throw error;
      // All requests that fail together share one refresh.
      refreshing ??= o.refresh().finally(() => (refreshing = null));
      if (!(await refreshing)) {
        o.onSignedOut();
        throw error;
      }
      res = await send(path, init);
      if (!res.ok) throw await toError(res);
    }
    return (await res.json()) as T;
  }

  return { request };
}
