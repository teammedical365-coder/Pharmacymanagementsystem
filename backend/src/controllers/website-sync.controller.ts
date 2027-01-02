import type { Request, Response } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { connectDB } from "../config/db.js";
import { HttpError } from "../middleware/error.middleware.js";
import { Tenant } from "../models/Tenant.js";
import {
  WEBSITE_SYNC_BILLING_MODES,
  WEBSITE_SYNC_FREQUENCIES,
  WEBSITE_SYNC_PLATFORM_TYPES,
  WEBSITE_SYNC_SYNC_SCOPES,
  WEBSITE_SYNC_WEEK_RANGE_MODES,
  WebsiteSyncConfig,
} from "../models/WebsiteSyncConfig.js";
import { WebsiteSyncLog } from "../models/WebsiteSyncLog.js";
import {
  buildMultiOutletZipBuffer,
  ensureWebsiteSyncIndexesOnce,
  generateMergedOutletCsv,
  generateWebsiteSyncBundle,
  resolveTargetOutletsForConfig,
  resolveTenantOutletsWithCodes,
  serializeSuperAdminWebsiteSyncConfig,
  startTenantWebsiteSyncRun,
  testWebsiteSyncConnection,
} from "../services/website-sync.service.js";
import {
  assertValidTimeOfDay,
  assertValidTimezone,
  computeNextRunAt,
  formatScheduleSummary,
  normalizeDaysOfWeek,
  resolveTargetWeekKey,
} from "../utils/website-sync-schedule.js";
import {
  assertEncryptionKeyConfigured,
  assertSafeEndpointUrl,
  assertSafePublicPageUrl,
  encryptSyncSecret,
  generateSyncSecret,
  getIsoWeekKeyFromUtcDate,
  parseIsoWeekKey,
} from "../utils/website-sync-security.js";

const SECRET_MASKED_LABEL = "whsec_************************";

const saveConfigSchema = z.object({
  enabled: z.boolean().default(false),
  syncScope: z.enum(WEBSITE_SYNC_SYNC_SCOPES).default("all_active"),
  selectedBranchIds: z.array(z.string().trim().min(1)).default([]),
  platformType: z.enum(WEBSITE_SYNC_PLATFORM_TYPES).default("html_php"),
  storeDisplayName: z.string().trim().max(120).default(""),
  storeCode: z.string().trim().max(64).default(""),
  endpointUrl: z.string().trim().max(500).default(""),
  publicPageUrl: z.string().trim().max(500).default(""),
  billingMode: z.enum(WEBSITE_SYNC_BILLING_MODES).default("anonymized_lines"),
  includePtrPtc: z.boolean().default(true),
  autoSyncEnabled: z.boolean().default(false),
  frequency: z.enum(WEBSITE_SYNC_FREQUENCIES).default("weekly"),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).default([1]),
  dayOfMonth: z.number().int().min(1).max(31).default(1),
  timeOfDay: z.string().trim().default("06:00"),
  timezone: z.string().trim().max(80).default("Asia/Kolkata"),
  weekRangeMode: z
    .enum(WEBSITE_SYNC_WEEK_RANGE_MODES)
    .default("previous_completed_week"),
});

const superAdminPublishSchema = z.object({
  weekKey: z.string().trim().max(20).optional(),
  branchIds: z.array(z.string().trim().min(1)).optional(),
});

const tenantPublishSchema = z.object({
  weekKey: z.string().trim().max(20).optional(),
});

function requireSuperAdminActor(req: Request): { userId: string } {
  const access = req.access;
  if (!access || access.user.role !== "SUPER_ADMIN") {
    throw new HttpError(403, "Forbidden: Super Admin access required.");
  }
  return { userId: access.user.id };
}

async function resolveSuperAdminTenantAndOutlets(tenantId: string) {
  if (!Types.ObjectId.isValid(tenantId)) {
    throw new HttpError(400, "Invalid tenantId.");
  }
  await ensureWebsiteSyncIndexesOnce();
  await connectDB();

  const tenant = await Tenant.findById(new Types.ObjectId(tenantId))
    .select("name slug status")
    .lean();
  if (!tenant) {
    throw new HttpError(404, "Tenant not found.");
  }

  const outlets = await resolveTenantOutletsWithCodes(tenantId);
  if (outlets.length === 0) {
    throw new HttpError(404, "No branches found for this tenant.");
  }

  return { tenant, outlets };
}

function buildRecentWeekOptions(count = 8) {
  const options: Array<{
    weekKey: string;
    fromDate: string;
    toDate: string;
  }> = [];
  const seen = new Set<string>();
  const now = Date.now();
  for (let i = 0; i < count + 3 && options.length < count; i++) {
    const probe = new Date(now - i * 7 * 86_400_000);
    const key = getIsoWeekKeyFromUtcDate(probe);
    if (seen.has(key)) continue;
    seen.add(key);
    const win = parseIsoWeekKey(key);
    options.push({
      weekKey: win.weekKey,
      fromDate: win.fromDate,
      toDate: win.toDate,
    });
  }
  return options;
}

export async function getSuperAdminWebsiteSyncConfig(
  req: Request,
  res: Response
) {
  requireSuperAdminActor(req);
  const { tenantId } = req.params;

  const { tenant, outlets } = await resolveSuperAdminTenantAndOutlets(tenantId);

  const cfg = await WebsiteSyncConfig.findOne({
    tenantId: new Types.ObjectId(tenantId),
  })
    .select("+secretKeyEncrypted")
    .lean();

  const hasSecret = Boolean(cfg?.secretKeyEncrypted);
  const serializedConfig = serializeSuperAdminWebsiteSyncConfig(
    cfg,
    tenant.name,
    tenant.slug,
    hasSecret
  );

  const defaultTargetWeekKey = resolveTargetWeekKey(
    new Date(),
    serializedConfig.timezone,
    serializedConfig.weekRangeMode
  );

  res.json({
    ok: true,
    outlets,
    config: serializedConfig,
    currentWeekKey: getIsoWeekKeyFromUtcDate(),
    defaultTargetWeekKey,
    weekOptions: buildRecentWeekOptions(8),
  });
}

export async function updateSuperAdminWebsiteSyncConfig(
  req: Request,
  res: Response
) {
  requireSuperAdminActor(req);
  const { tenantId } = req.params;
  const parsed = saveConfigSchema.parse(req.body);

  assertEncryptionKeyConfigured();

  const { tenant, outlets } = await resolveSuperAdminTenantAndOutlets(tenantId);

  const cleanStoreCode = parsed.storeCode
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "");
  if (
    parsed.storeCode.trim() &&
    !/^[a-z0-9][a-z0-9_-]{1,63}$/.test(cleanStoreCode)
  ) {
    throw new HttpError(
      400,
      "Store code must be 2–64 characters using lowercase letters, numbers, hyphens, or underscores."
    );
  }

  const outletIdSet = new Set(outlets.map((o) => o.id));
  const cleanSelectedIds: Types.ObjectId[] = [];
  const seenSelected = new Set<string>();
  for (const id of parsed.selectedBranchIds) {
    if (!Types.ObjectId.isValid(id) || !outletIdSet.has(id)) {
      throw new HttpError(
        400,
        "All selectedBranchIds must belong to this tenant organization."
      );
    }
    if (!seenSelected.has(id)) {
      seenSelected.add(id);
      cleanSelectedIds.push(new Types.ObjectId(id));
    }
  }

  if (parsed.syncScope === "selected" && parsed.enabled && cleanSelectedIds.length === 0) {
    throw new HttpError(
      400,
      "Select at least one pharmacy outlet when Sync Scope is set to Selected Outlets."
    );
  }

  const { timeOfDay } = assertValidTimeOfDay(parsed.timeOfDay);
  const timezone = assertValidTimezone(parsed.timezone);
  const daysOfWeek = normalizeDaysOfWeek(parsed.daysOfWeek);

  let validatedEndpoint = "";
  if (parsed.endpointUrl.trim()) {
    validatedEndpoint = await assertSafeEndpointUrl(parsed.endpointUrl);
  }

  const validatedPublicPage = assertSafePublicPageUrl(parsed.publicPageUrl);

  const tenantObjId = new Types.ObjectId(tenantId);
  const existing = await WebsiteSyncConfig.findOne({ tenantId: tenantObjId })
    .select("+secretKeyEncrypted")
    .lean();

  const hasSecret = Boolean(existing?.secretKeyEncrypted);

  if (parsed.enabled) {
    if (!validatedEndpoint) {
      throw new HttpError(
        400,
        "A valid receiver endpoint URL is required before enabling Website Sync."
      );
    }
    if (!cleanStoreCode) {
      throw new HttpError(
        400,
        "A valid Store Code is required before enabling Website Sync."
      );
    }
    if (!hasSecret) {
      throw new HttpError(
        400,
        "Generate a signing secret before enabling Website Sync."
      );
    }
  }

  const computedNextRunAt =
    parsed.enabled && parsed.autoSyncEnabled
      ? computeNextRunAt(
          {
            enabled: parsed.enabled,
            autoSyncEnabled: parsed.autoSyncEnabled,
            frequency: parsed.frequency,
            daysOfWeek,
            dayOfMonth: parsed.dayOfMonth,
            timeOfDay,
            timezone,
          },
          new Date()
        )
      : null;

  const updated = await WebsiteSyncConfig.findOneAndUpdate(
    { tenantId: tenantObjId },
    {
      $set: {
        enabled: parsed.enabled,
        syncScope: parsed.syncScope,
        selectedBranchIds: cleanSelectedIds,
        platformType: parsed.platformType,
        storeDisplayName: parsed.storeDisplayName.trim() || tenant.name,
        storeCode: cleanStoreCode,
        endpointUrl: validatedEndpoint,
        publicPageUrl: validatedPublicPage,
        billingMode: parsed.billingMode,
        includePtrPtc: parsed.includePtrPtc,
        autoSyncEnabled: parsed.autoSyncEnabled,
        frequency: parsed.frequency,
        daysOfWeek,
        dayOfMonth: parsed.dayOfMonth,
        timeOfDay,
        timezone,
        weekRangeMode: parsed.weekRangeMode,
        nextRunAt: computedNextRunAt,
        retryCount: 0,
        pendingRetryBranchIds: [],
      },
      $setOnInsert: {
        tenantId: tenantObjId,
        lockUntil: null,
        activeRunId: null,
        lastRunId: null,
        lastRunAt: null,
        lastWeekKey: null,
        lastRunStatus: "never",
        lastSyncedCount: 0,
        lastTotalCount: 0,
      },
    },
    { new: true, upsert: true }
  ).lean();

  res.json({
    ok: true,
    config: serializeSuperAdminWebsiteSyncConfig(
      updated,
      tenant.name,
      tenant.slug,
      hasSecret
    ),
  });
}

export async function rotateSuperAdminWebsiteSyncSecret(
  req: Request,
  res: Response
) {
  requireSuperAdminActor(req);
  const { tenantId } = req.params;

  assertEncryptionKeyConfigured();

  const { tenant } = await resolveSuperAdminTenantAndOutlets(tenantId);

  const plaintextSecret = generateSyncSecret();
  const encrypted = encryptSyncSecret(plaintextSecret);
  const defaultStoreCode =
    tenant.slug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "") || "store";

  await WebsiteSyncConfig.findOneAndUpdate(
    { tenantId: new Types.ObjectId(tenantId) },
    {
      $set: {
        secretKeyEncrypted: encrypted,
      },
      $setOnInsert: {
        tenantId: new Types.ObjectId(tenantId),
        enabled: false,
        syncScope: "all_active",
        selectedBranchIds: [],
        platformType: "html_php",
        storeDisplayName: tenant.name,
        storeCode: defaultStoreCode,
        endpointUrl: "",
        publicPageUrl: "",
        billingMode: "anonymized_lines",
        includePtrPtc: true,
        autoSyncEnabled: false,
        frequency: "weekly",
        daysOfWeek: [1],
        dayOfMonth: 1,
        timeOfDay: "06:00",
        timezone: "Asia/Kolkata",
        weekRangeMode: "previous_completed_week",
        nextRunAt: null,
        lockUntil: null,
        activeRunId: null,
        retryCount: 0,
        pendingRetryBranchIds: [],
        lastRunId: null,
        lastRunAt: null,
        lastWeekKey: null,
        lastRunStatus: "never",
        lastSyncedCount: 0,
        lastTotalCount: 0,
      },
    },
    { new: true, upsert: true }
  );

  res.json({
    ok: true,
    secret: plaintextSecret,
    hasSecret: true,
    secretMasked: SECRET_MASKED_LABEL,
  });
}

export async function testSuperAdminWebsiteSync(req: Request, res: Response) {
  requireSuperAdminActor(req);
  const { tenantId } = req.params;

  await resolveSuperAdminTenantAndOutlets(tenantId);

  const result = await testWebsiteSyncConnection({ tenantId });
  res.json(result);
}

export async function previewSuperAdminWebsiteSync(
  req: Request,
  res: Response
) {
  requireSuperAdminActor(req);
  const { tenantId } = req.params;
  const branchIdParam =
    typeof req.query.branchId === "string" ? req.query.branchId.trim() : "";
  const weekKeyParam =
    typeof req.query.weekKey === "string" ? req.query.weekKey : undefined;

  const { outlets } = await resolveSuperAdminTenantAndOutlets(tenantId);
  const targetOutlet = branchIdParam
    ? outlets.find((o) => o.id === branchIdParam)
    : outlets.find((o) => o.status === "ACTIVE") ?? outlets[0];

  if (!targetOutlet) {
    throw new HttpError(404, "Selected outlet not found for this tenant.");
  }

  const bundle = await generateWebsiteSyncBundle({
    tenantId,
    branchId: targetOutlet.id,
    outletCode: targetOutlet.outletCode,
    weekKey: weekKeyParam,
  });

  res.json({
    ok: true,
    branchId: targetOutlet.id,
    branchName: bundle.branchName,
    outletCode: bundle.outletCode,
    weekKey: bundle.weekKey,
    fromDate: bundle.fromDate,
    toDate: bundle.toDate,
    billingMode: bundle.billingMode,
    includePtrPtc: bundle.includePtrPtc,
    inventoryRows: bundle.inventoryRows,
    billingRows: bundle.billingRows,
    inventorySha256: bundle.inventorySha256,
    billingSha256: bundle.billingSha256,
    piiExcluded: bundle.piiExcluded,
    schemaNotes: bundle.schemaNotes,
    manifest: bundle.manifest,
    inventoryPreview: {
      headers: bundle.inventoryHeaders,
      rows: bundle.inventoryRowsData.slice(0, 3),
    },
    billingPreview: {
      headers: bundle.billingHeaders,
      rows: bundle.billingRowsData.slice(0, 3),
    },
  });
}

export async function publishSuperAdminWebsiteSync(
  req: Request,
  res: Response
) {
  const actor = requireSuperAdminActor(req);
  const { tenantId } = req.params;
  const parsed = superAdminPublishSchema.parse(req.body ?? {});

  await resolveSuperAdminTenantAndOutlets(tenantId);

  const started = await startTenantWebsiteSyncRun({
    tenantId,
    weekKey: parsed.weekKey,
    branchIds: parsed.branchIds,
    triggerSource: "SUPER_ADMIN",
    triggeredByUserId: actor.userId,
    triggeredByRole: "SUPER_ADMIN",
    requireEnabled: false,
  });

  res.status(202).json({
    ok: true,
    ...started,
  });
}

export async function retryFailedSuperAdminWebsiteSyncRun(
  req: Request,
  res: Response
) {
  const actor = requireSuperAdminActor(req);
  const { tenantId, runId } = req.params;

  if (!runId || !runId.trim()) {
    throw new HttpError(400, "runId is required.");
  }

  await resolveSuperAdminTenantAndOutlets(tenantId);

  const runLogs = await WebsiteSyncLog.find({
    tenantId: new Types.ObjectId(tenantId),
    runId: runId.trim(),
  }).lean();

  if (runLogs.length === 0) {
    throw new HttpError(404, "No sync logs found for the specified runId.");
  }

  const failedLogs = runLogs.filter((l) => l.status === "failed");
  if (failedLogs.length === 0) {
    throw new HttpError(400, "All outlets in this run already succeeded.");
  }

  const failedBranchIds = Array.from(
    new Set(failedLogs.map((l) => l.branchId.toString()))
  );
  const maxAttempt = runLogs.reduce((m, l) => Math.max(m, l.attempt || 1), 1);

  const started = await startTenantWebsiteSyncRun({
    tenantId,
    weekKey: runLogs[0].weekKey,
    branchIds: failedBranchIds,
    triggerSource: "SUPER_ADMIN",
    triggeredByUserId: actor.userId,
    triggeredByRole: "SUPER_ADMIN",
    attempt: maxAttempt + 1,
    requireEnabled: false,
  });

  res.status(202).json({
    ok: true,
    ...started,
  });
}

export async function downloadSuperAdminWebsiteSyncFile(
  req: Request,
  res: Response
) {
  requireSuperAdminActor(req);
  const { tenantId } = req.params;
  const branchIdParam =
    typeof req.query.branchId === "string" ? req.query.branchId.trim() : "";
  const weekKeyParam =
    typeof req.query.weekKey === "string" ? req.query.weekKey : undefined;

  const rawFormat =
    typeof req.query.format === "string"
      ? req.query.format.trim().toLowerCase()
      : typeof req.query.type === "string"
        ? req.query.type.trim().toLowerCase()
        : "";

  const normalizedFormat =
    rawFormat === "inventory"
      ? "single_inventory"
      : rawFormat === "billing"
        ? "single_billing"
        : rawFormat;

  const allowedFormats = new Set([
    "zip",
    "merged_inventory",
    "merged_billing",
    "single_inventory",
    "single_billing",
    "manifest",
  ]);
  if (!allowedFormats.has(normalizedFormat)) {
    throw new HttpError(
      400,
      "Invalid download format. Expected zip, merged_inventory, merged_billing, single_inventory, single_billing, or manifest."
    );
  }

  const { outlets } = await resolveSuperAdminTenantAndOutlets(tenantId);
  res.setHeader("Cache-Control", "no-store");

  if (normalizedFormat === "zip") {
    const zipResult = await buildMultiOutletZipBuffer({
      tenantId,
      weekKey: weekKeyParam,
    });
    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${zipResult.filename}"`
    );
    res.send(zipResult.buffer);
    return;
  }

  if (
    normalizedFormat === "merged_inventory" ||
    normalizedFormat === "merged_billing"
  ) {
    const kind =
      normalizedFormat === "merged_inventory" ? "inventory" : "billing";
    const merged = await generateMergedOutletCsv({
      tenantId,
      kind,
      weekKey: weekKeyParam,
    });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${merged.filename}"`
    );
    res.send(merged.csv);
    return;
  }

  const targetOutlet = branchIdParam
    ? outlets.find((o) => o.id === branchIdParam)
    : outlets.find((o) => o.status === "ACTIVE") ?? outlets[0];

  if (!targetOutlet) {
    throw new HttpError(404, "Selected outlet not found for this tenant.");
  }

  const bundle = await generateWebsiteSyncBundle({
    tenantId,
    branchId: targetOutlet.id,
    outletCode: targetOutlet.outletCode,
    weekKey: weekKeyParam,
  });

  if (normalizedFormat === "manifest") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${bundle.outletCode}-manifest-${bundle.weekKey}.json"`
    );
    res.send(JSON.stringify(bundle.manifest, null, 2));
    return;
  }

  const csvBody =
    normalizedFormat === "single_inventory"
      ? bundle.inventoryCsv
      : bundle.billingCsv;
  const filename =
    normalizedFormat === "single_inventory"
      ? `${bundle.outletCode}-inventory-${bundle.weekKey}.csv`
      : `${bundle.outletCode}-billing-${bundle.weekKey}.csv`;

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(csvBody);
}

export async function getSuperAdminWebsiteSyncLogs(
  req: Request,
  res: Response
) {
  requireSuperAdminActor(req);
  const { tenantId } = req.params;
  const branchIdParam =
    typeof req.query.branchId === "string" ? req.query.branchId.trim() : "";

  await resolveSuperAdminTenantAndOutlets(tenantId);

  const tenantObjId = new Types.ObjectId(tenantId);
  const filter: Record<string, unknown> = { tenantId: tenantObjId };
  if (branchIdParam) {
    if (!Types.ObjectId.isValid(branchIdParam)) {
      throw new HttpError(400, "Invalid branchId.");
    }
    filter.branchId = new Types.ObjectId(branchIdParam);
  }

  const rawLogs = await WebsiteSyncLog.find(filter)
    .sort({ createdAt: -1 })
    .limit(150)
    .lean();

  const serializedLogs = rawLogs.map((log) => ({
    id: log._id.toString(),
    runId: log.runId,
    branchId: log.branchId.toString(),
    outletCode: log.outletCode,
    branchName: log.branchName,
    weekKey: log.weekKey,
    fromDate: log.fromDate,
    toDate: log.toDate,
    triggeredByUserId: log.triggeredByUserId
      ? log.triggeredByUserId.toString()
      : null,
    triggeredByRole: log.triggeredByRole,
    triggerSource: log.triggerSource,
    attempt: log.attempt || 1,
    endpointUrl: log.endpointUrl,
    inventoryRows: log.inventoryRows,
    billingRows: log.billingRows,
    inventorySha256: log.inventorySha256,
    billingSha256: log.billingSha256,
    httpStatus: log.httpStatus ?? null,
    status: log.status,
    errorMessage: log.errorMessage || "",
    createdAt: log.createdAt,
  }));

  const runGroupMap = new Map<
    string,
    {
      runId: string;
      weekKey: string;
      fromDate: string;
      toDate: string;
      triggerSource: string;
      triggeredByRole: string;
      attempt: number;
      createdAt: Date;
      totalOutlets: number;
      syncedCount: number;
      failedCount: number;
      status: "success" | "partial" | "failed";
      items: typeof serializedLogs;
    }
  >();

  for (const item of serializedLogs) {
    let group = runGroupMap.get(item.runId);
    if (!group) {
      group = {
        runId: item.runId,
        weekKey: item.weekKey,
        fromDate: item.fromDate,
        toDate: item.toDate,
        triggerSource: item.triggerSource,
        triggeredByRole: item.triggeredByRole,
        attempt: item.attempt,
        createdAt: item.createdAt,
        totalOutlets: 0,
        syncedCount: 0,
        failedCount: 0,
        status: "success",
        items: [],
      };
      runGroupMap.set(item.runId, group);
    }
    group.items.push(item);
    group.totalOutlets += 1;
    if (item.status === "success") {
      group.syncedCount += 1;
    } else {
      group.failedCount += 1;
    }
    group.status =
      group.failedCount === 0
        ? "success"
        : group.syncedCount > 0
          ? "partial"
          : "failed";
  }

  res.json({
    ok: true,
    runs: Array.from(runGroupMap.values()),
    logs: serializedLogs,
  });
}

// ---------------------------------------------------------------------------
// Tenant HQ / Owner Only Endpoints (/api/v1/website-sync/*)
// Zero URLs, zero secrets, zero platformType/billingMode, zero raw errors.
// ---------------------------------------------------------------------------

function requireHqOwnerContext(req: Request): {
  userId: string;
  tenantId: string;
} {
  const access = req.access;
  if (!access || access.user.role !== "HQ_ADMIN" || !access.tenant?.id) {
    throw new HttpError(
      403,
      "Forbidden: Pharmacy owner / HQ administrator role required."
    );
  }
  return {
    userId: access.user.id,
    tenantId: access.tenant.id,
  };
}

export async function getTenantWebsiteSyncStatus(req: Request, res: Response) {
  const { tenantId } = requireHqOwnerContext(req);
  await ensureWebsiteSyncIndexesOnce();
  await connectDB();

  const cfg = await WebsiteSyncConfig.findOne({
    tenantId: new Types.ObjectId(tenantId),
  })
    .select(
      "enabled syncScope selectedBranchIds endpointUrl publicPageUrl autoSyncEnabled frequency daysOfWeek dayOfMonth timeOfDay timezone weekRangeMode nextRunAt lockUntil activeRunId lastRunAt lastWeekKey lastRunStatus lastSyncedCount lastTotalCount +secretKeyEncrypted"
    )
    .lean();

  const hasSecret = Boolean(cfg?.secretKeyEncrypted?.trim());
  const isConnected = Boolean(
    cfg &&
      cfg.enabled &&
      typeof cfg.endpointUrl === "string" &&
      cfg.endpointUrl.trim().length > 0 &&
      hasSecret
  );

  const scopedOutlets = isConnected
    ? await resolveTargetOutletsForConfig({
        tenantId,
        config: cfg,
      })
    : [];

  const isRunning = Boolean(
    cfg?.activeRunId &&
      cfg?.lockUntil &&
      new Date(cfg.lockUntil).getTime() > Date.now()
  );

  const timezone = cfg?.timezone ?? "Asia/Kolkata";
  const weekRangeMode = cfg?.weekRangeMode ?? "previous_completed_week";
  const scheduleEnabled = Boolean(isConnected && cfg?.autoSyncEnabled);

  const scheduleSummary = formatScheduleSummary({
    autoSyncEnabled: scheduleEnabled,
    frequency: cfg?.frequency ?? "weekly",
    daysOfWeek: cfg?.daysOfWeek ?? [1],
    dayOfMonth: cfg?.dayOfMonth ?? 1,
    timeOfDay: cfg?.timeOfDay ?? "06:00",
    timezone,
  });

  res.json({
    ok: true,
    isConnected,
    isRunning,
    totalOutlets: scopedOutlets.length,
    scheduleEnabled,
    scheduleSummary,
    nextRunAt: scheduleEnabled ? cfg?.nextRunAt ?? null : null,
    defaultWeekKey: resolveTargetWeekKey(new Date(), timezone, weekRangeMode),
    weekOptions: buildRecentWeekOptions(6),
    lastWeekKey: cfg?.lastWeekKey ?? null,
    lastRunAt: cfg?.lastRunAt ?? null,
    lastRunStatus: cfg?.lastRunStatus ?? "never",
    lastSyncedCount: Number(cfg?.lastSyncedCount) || 0,
    lastTotalCount: Number(cfg?.lastTotalCount) || 0,
    publicPageUrl: isConnected ? cfg?.publicPageUrl || "" : "",
  });
}

export async function publishTenantWebsiteReport(req: Request, res: Response) {
  const { userId, tenantId } = requireHqOwnerContext(req);
  const parsed = tenantPublishSchema.parse(req.body ?? {});

  try {
    const started = await startTenantWebsiteSyncRun({
      tenantId,
      weekKey: parsed.weekKey,
      triggerSource: "HQ_ADMIN",
      triggeredByUserId: userId,
      triggeredByRole: "HQ_ADMIN",
      requireEnabled: true,
    });

    res.status(202).json({
      ok: true,
      ...started,
    });
  } catch (err) {
    if (err instanceof HttpError && (err.statusCode === 403 || err.statusCode === 409)) {
      throw err;
    }
    if (
      err instanceof HttpError &&
      err.statusCode === 400 &&
      err.message.includes("weekKey")
    ) {
      throw err;
    }
    throw new HttpError(
      502,
      "Could not publish right now. Please try again or contact support."
    );
  }
}
