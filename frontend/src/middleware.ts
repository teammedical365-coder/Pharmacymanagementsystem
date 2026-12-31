import { NextResponse, type NextRequest } from "next/server";
import {
  SESSION_COOKIE_NAME,
  canAccessRouteTier,
  getRoleHomePath,
  verifySessionToken,
} from "@/lib/auth-token";
import { RESERVED_PATH_SEGMENTS } from "@/lib/hostname-resolver";

const PUBLIC_EXACT_PATHS = new Set([
  "/",
  "/login",
  "/locked",
  "/super-admin/login",
]);

const VALID_SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_EXACT_PATHS.has(pathname)) {
    return true;
  }
  return pathname.startsWith("/api/v1/public/");
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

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

  const forwardWithHost = () =>
    NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    });

  // Never treat /super-admin/login as a tenant slug or protected super-admin page
  if (pathname === "/super-admin/login") {
    requestHeaders.delete("x-tenant-slug");
    return forwardWithHost();
  }

  const segments = pathname.split("/").filter(Boolean);

  // Path-based tenant login/locked: /<slug>/login -> rewrite /login, /<slug>/locked -> rewrite /locked
  if (
    segments.length === 2 &&
    (segments[1] === "login" || segments[1] === "locked")
  ) {
    const rawSeg = segments[0]?.toLowerCase() ?? "";
    if (VALID_SLUG_RE.test(rawSeg) && !RESERVED_PATH_SEGMENTS.has(rawSeg)) {
      requestHeaders.set("x-tenant-slug", rawSeg);
      requestHeaders.set("x-portal-path-slug", rawSeg);
      const rewriteUrl = new URL(`/${segments[1]}${search}`, request.url);
      return NextResponse.rewrite(rewriteUrl, {
        request: {
          headers: requestHeaders,
        },
      });
    }
  }

  // Bare /<slug> -> redirect cleanly to /<slug>/login (preserving search params)
  if (segments.length === 1) {
    const rawSeg = segments[0]?.toLowerCase() ?? "";
    if (VALID_SLUG_RE.test(rawSeg) && !RESERVED_PATH_SEGMENTS.has(rawSeg)) {
      const redirectUrl = new URL(`/${rawSeg}/login${search}`, request.url);
      return NextResponse.redirect(redirectUrl);
    }
  }

  // Optional ?tenant=<slug> fallback on root /, /login, /locked
  if (pathname === "/" || pathname === "/login" || pathname === "/locked") {
    const rawTenantQuery = request.nextUrl.searchParams.get("tenant") ?? "";
    const cleanTenantQuery = rawTenantQuery
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "");
    if (cleanTenantQuery && !RESERVED_PATH_SEGMENTS.has(cleanTenantQuery)) {
      requestHeaders.set("x-tenant-slug", cleanTenantQuery);
    }
  }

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
    const isSuperAdminRoute =
      pathname === "/super-admin" || pathname.startsWith("/super-admin/");
    const loginPath = isSuperAdminRoute ? "/super-admin/login" : "/login";
    const loginUrl = new URL(loginPath, request.url);
    if (pathname && pathname !== "/" && pathname !== "/super-admin") {
      loginUrl.searchParams.set("next", pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  if (!canAccessRouteTier(session.role, pathname)) {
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
