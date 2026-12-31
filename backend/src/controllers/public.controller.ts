import type { Request, Response } from "express";
import {
  getDefaultBranding,
  parseTenantHost,
  resolveTenantContext,
} from "../utils/tenant-resolver.js";

export async function getPublicTenantContext(req: Request, res: Response) {
  const queryHost =
    typeof req.query.host === "string" ? req.query.host : undefined;
  const headerTenantHost =
    typeof req.headers["x-tenant-host"] === "string"
      ? req.headers["x-tenant-host"]
      : undefined;
  const rawHost = queryHost ?? headerTenantHost ?? req.headers.host ?? "";

  const queryTenant =
    typeof req.query.tenant === "string" ? req.query.tenant : undefined;
  const headerTenantSlug =
    typeof req.headers["x-tenant-slug"] === "string"
      ? req.headers["x-tenant-slug"]
      : undefined;
  const rawSlug = queryTenant ?? headerTenantSlug ?? "";

  try {
    const context = await resolveTenantContext({ rawHost, rawSlug });

    res.json({
      ok: true,
      displayName: context.branding.displayName,
      logoUrl: context.branding.logoUrl,
      primaryColor: context.branding.primaryColor,
      accentColor: context.branding.accentColor,
      supportPhone: context.branding.supportPhone,
      whiteLabelEnabled: context.whiteLabelActive,
      status: context.tenant?.status ?? "ACTIVE",
      lockReason: context.tenant?.lockReason ?? null,
      tenant: context.tenant
        ? {
            id: context.tenant.id,
            name: context.tenant.name,
            slug: context.tenant.slug,
            subdomain: context.tenant.subdomain,
            customDomain: context.tenant.customDomain ?? null,
            status: context.tenant.status,
            lockReason: context.tenant.lockReason ?? null,
            modules: {
              white_label: context.tenant.modules.white_label,
            },
          }
        : null,
      branding: context.branding,
      isRootDomain: context.isRootDomain,
      whiteLabelActive: context.whiteLabelActive,
      tenantNotFound: context.tenantNotFound,
      host: context.host,
    });
  } catch (err) {
    console.warn("[public/tenant-context] Falling back to default branding:", err);
    const parsed = parseTenantHost(rawHost);
    const defaults = getDefaultBranding();
    res.json({
      ok: true,
      displayName: defaults.displayName,
      logoUrl: defaults.logoUrl,
      primaryColor: defaults.primaryColor,
      accentColor: defaults.accentColor,
      supportPhone: defaults.supportPhone,
      whiteLabelEnabled: false,
      status: "ACTIVE",
      lockReason: null,
      tenant: null,
      branding: defaults,
      isRootDomain: parsed.kind === "root",
      whiteLabelActive: false,
      tenantNotFound: false,
      host: parsed.hostname || "localhost",
    });
  }
}
