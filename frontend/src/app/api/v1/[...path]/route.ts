import { NextResponse, type NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HOP_BY_HOP_REQUEST_HEADERS = new Set([
  "host",
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-length",
]);

const HOP_BY_HOP_RESPONSE_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-encoding",
  "content-length",
]);

function getBackendBaseUrl(): string {
  return (
    process.env.BACKEND_API_URL?.trim() || "http://127.0.0.1:5000"
  ).replace(/\/+$/, "");
}

function normalizeHostHeader(request: NextRequest): string {
  const raw =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    "";
  return raw.split(",")[0]?.trim().toLowerCase() || "";
}

async function proxyToBackend(
  request: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
): Promise<NextResponse> {
  const params = await context.params;
  const incomingUrl = new URL(request.url);
  const pathSuffix = (params.path ?? [])
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  const pathname = incomingUrl.pathname.startsWith("/api/v1")
    ? incomingUrl.pathname
    : `/api/v1/${pathSuffix}`;

  const targetUrl = `${getBackendBaseUrl()}${pathname}${incomingUrl.search}`;

  const upstreamHeaders = new Headers();
  request.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (!HOP_BY_HOP_REQUEST_HEADERS.has(lower)) {
      upstreamHeaders.set(key, value);
    }
  });

  const rawCookieHeader = request.headers.get("cookie");
  const cookieFallback = request.cookies
    .getAll()
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join("; ");
  const cookieHeader =
    rawCookieHeader && rawCookieHeader.trim().length > 0
      ? rawCookieHeader
      : cookieFallback;
  if (cookieHeader) {
    upstreamHeaders.set("cookie", cookieHeader);
  }

  const normalizedHost = normalizeHostHeader(request);
  if (normalizedHost) {
    upstreamHeaders.set("x-tenant-host", normalizedHost);
    upstreamHeaders.set("x-forwarded-host", normalizedHost);
  }

  const proto =
    request.headers.get("x-forwarded-proto") ||
    incomingUrl.protocol.replace(":", "") ||
    "http";
  upstreamHeaders.set("x-forwarded-proto", proto);

  let body: ArrayBuffer | undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    const buf = await request.arrayBuffer();
    if (buf.byteLength > 0) {
      body = buf;
    }
  }

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetch(targetUrl, {
      method: request.method,
      headers: upstreamHeaders,
      body,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(60000),
    });
  } catch (err) {
    const message =
      err instanceof Error && err.name === "TimeoutError"
        ? "Backend API request timed out."
        : "Unable to reach backend API service.";
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }

  const responseHeaders = new Headers();
  upstreamResponse.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (!HOP_BY_HOP_RESPONSE_HEADERS.has(lower) && lower !== "set-cookie") {
      responseHeaders.set(key, value);
    }
  });

  const headersWithGetSetCookie = upstreamResponse.headers as Headers & {
    getSetCookie?: () => string[];
  };
  if (typeof headersWithGetSetCookie.getSetCookie === "function") {
    for (const cookieValue of headersWithGetSetCookie.getSetCookie()) {
      responseHeaders.append("set-cookie", cookieValue);
    }
  } else {
    const singleSetCookie = upstreamResponse.headers.get("set-cookie");
    if (singleSetCookie) {
      responseHeaders.append("set-cookie", singleSetCookie);
    }
  }

  const isBodylessStatus =
    upstreamResponse.status === 204 ||
    upstreamResponse.status === 205 ||
    upstreamResponse.status === 304;

  return new NextResponse(
    isBodylessStatus ? null : upstreamResponse.body,
    {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: responseHeaders,
    }
  );
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
) {
  return proxyToBackend(request, context);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
) {
  return proxyToBackend(request, context);
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
) {
  return proxyToBackend(request, context);
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
) {
  return proxyToBackend(request, context);
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
) {
  return proxyToBackend(request, context);
}

export async function OPTIONS(
  request: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
) {
  return proxyToBackend(request, context);
}
