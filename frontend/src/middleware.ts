import { NextResponse, type NextRequest } from "next/server";
import {
  SESSION_COOKIE_NAME,
  canAccessRouteTier,
  getRoleHomePath,
  verifySessionToken,
} from "@/lib/auth-token";

const PUBLIC_EXACT_PATHS = new Set([
  "/login",
  "/locked",
]);

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_EXACT_PATHS.has(pathname)) {
    return true;
  }
  return pathname.startsWith("/api/v1/public/");
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/api/")) {
    return NextResponse.next();
  }

  const rawHost =
    request.headers.get("x-forwarded-host") ??
    request.headers.get("host") ??
    "";
  const normalizedHost = rawHost.split(",")[0]?.trim().toLowerCase() ?? "";

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-tenant-host", normalizedHost);

  const rawTenantQuery = request.nextUrl.searchParams.get("tenant") ?? "";
  const cleanTenantQuery = rawTenantQuery
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "");
  if (cleanTenantQuery) {
    requestHeaders.set("x-tenant-slug", cleanTenantQuery);
  }

  const forwardWithHost = () =>
    NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    });

  if (isPublicPath(pathname)) {
    return forwardWithHost();
  }

  const rawCookie = request.headers.get("cookie") ?? "";
  const cookieCandidates: string[] = [];
  for (const part of rawCookie.split(";")) {
    const trimmed = part.trim();
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    if (trimmed.slice(0, eqIdx).trim() !== SESSION_COOKIE_NAME) continue;
    let val = trimmed.slice(eqIdx + 1).trim();
    if (val.length >= 2 && val.startsWith('"') && val.endsWith('"')) {
      val = val.slice(1, -1);
    }
    try {
      val = val.includes("%") ? decodeURIComponent(val) : val;
    } catch {
      // Keep raw cookie value if URI decoding fails
    }
    if (val && !cookieCandidates.includes(val)) {
      cookieCandidates.push(val);
    }
  }
  const fallbackToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (fallbackToken && !cookieCandidates.includes(fallbackToken)) {
    cookieCandidates.push(fallbackToken);
  }

  const validSessions = [];
  for (const candidate of cookieCandidates) {
    const verified = await verifySessionToken(candidate);
    if (verified) {
      validSessions.push(verified);
    }
  }
  validSessions.sort((a, b) => (b.iat ?? 0) - (a.iat ?? 0));
  const session = validSessions[0] ?? null;

  if (!session) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    const loginUrl = new URL("/login", request.url);
    if (pathname && pathname !== "/") {
      loginUrl.searchParams.set("next", pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  if (!canAccessRouteTier(session.role, pathname)) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
    }
    return NextResponse.redirect(
      new URL(getRoleHomePath(session.role), request.url)
    );
  }

  return forwardWithHost();
}

export const config = {
  matcher: [
    "/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
