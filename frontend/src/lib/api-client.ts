export interface ApiFetchResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
}

export function resolveApiUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (typeof window !== "undefined") {
    return normalized;
  }

  const backendBase =
    process.env.BACKEND_API_URL?.replace(/\/+$/, "") ||
    "http://127.0.0.1:5000";
  return `${backendBase}${normalized}`;
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<ApiFetchResult<T>> {
  const url = resolveApiUrl(path);
  const headers = new Headers(init.headers);

  if (
    init.body &&
    !(init.body instanceof FormData) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  const isServer = typeof window === "undefined";
  const timeoutMs = init.timeoutMs ?? (isServer ? 8000 : 20000);

  const timeoutSignal =
    typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
      ? AbortSignal.timeout(timeoutMs)
      : undefined;

  const combinedSignal =
    init.signal && timeoutSignal && "any" in AbortSignal
      ? AbortSignal.any([init.signal, timeoutSignal])
      : init.signal ?? timeoutSignal;

  const response = await fetch(url, {
    ...init,
    headers,
    signal: combinedSignal,
    credentials: init.credentials ?? "include",
    cache: init.cache ?? "no-store",
  });

  let data: T | null = null;
  try {
    data = (await response.json()) as T;
  } catch {
    data = null;
  }

  return {
    ok: response.ok,
    status: response.status,
    data,
  };
}
