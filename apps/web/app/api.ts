/** API refused a request. `code` is the error body's code. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(`API refused the request: ${code} (${status}).`);
    this.status = status;
    this.code = code;
  }
}

export interface ApiRequest {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export function decodeClaims(token: string): Record<string, unknown> {
  const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(atob(payload));
}

/**
 * Gives the signed-in user's access token, asking Auth for another a minute
 * before it ends. Auth limits token requests, and counts everyone behind one
 * address together, so a page that refreshes cannot ask for one each time. A
 * token kept this long gives no more access: API checks membership itself.
 */
export function tokenSource(authUrl: string): () => Promise<string> {
  let token: Promise<string> | null = null;
  let until = 0;

  async function issue() {
    const issued = await fetch(`${authUrl}/api/auth/token`, {
      credentials: "include",
      // Every request waits for this one, so it may not hang.
      signal: AbortSignal.timeout(10_000),
    });
    if (!issued.ok) throw new Error(`Auth did not issue a token (${issued.status}).`);
    const { token } = (await issued.json()) as { token: string };
    const { iat, exp } = decodeClaims(token) as { iat: number; exp: number };
    // The token's own length, because this clock can differ from Auth's.
    until = Date.now() + (exp - iat - 60) * 1000;
    return token;
  }

  return () => {
    if (!token || Date.now() >= until) {
      until = Infinity;
      token = issue().catch((error) => {
        until = 0;
        throw error;
      });
    }
    return token;
  };
}

/**
 * Calls API as the signed-in user, with a token from `tokenSource`. A successful
 * status whose body is not a JSON object throws a plain error, because the
 * request may still have taken effect.
 */
export async function callApi<T>(
  token: () => Promise<string>,
  apiUrl: string,
  path: string,
  request: ApiRequest = {},
): Promise<T> {
  const headers: Record<string, string> = {
    ...request.headers,
    authorization: `Bearer ${await token()}`,
  };
  if (request.body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${apiUrl}${path}`, {
    method: request.method ?? "GET",
    headers,
    body: request.body === undefined ? undefined : JSON.stringify(request.body),
  });
  const body: unknown = await response.json().catch(() => null);
  const read = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : null;
  if (!response.ok) {
    throw new ApiError(response.status, typeof read?.code === "string" ? read.code : "unknown");
  }
  if (!read) throw new Error(`API's answer could not be read (${response.status}).`);
  return read as T;
}

/**
 * How API answered a request. `unconfirmed` means no answer says whether it
 * took effect: the connection failed, the answer could not be read, or API
 * answered 5xx.
 */
export type Answer<T> =
  | { kind: "answered"; value: T }
  | { kind: "refused"; status: number; code: string }
  | { kind: "unconfirmed"; reason: string };

export async function answer<T>(call: () => Promise<T>): Promise<Answer<T>> {
  try {
    return { kind: "answered", value: await call() };
  } catch (caught) {
    if (caught instanceof ApiError && caught.status < 500) {
      return { kind: "refused", status: caught.status, code: caught.code };
    }
    return {
      kind: "unconfirmed",
      reason: caught instanceof Error ? caught.message : String(caught),
    };
  }
}
