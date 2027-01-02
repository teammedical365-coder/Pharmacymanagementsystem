import crypto from "node:crypto";
import { PassThrough } from "node:stream";
import { ZipArchive } from "archiver";
import { Types } from "mongoose";
import { connectDB } from "../config/db.js";
import { HttpError } from "../middleware/error.middleware.js";
import { Branch } from "../models/Branch.js";
import { PharmacyBill } from "../models/PharmacyBill.js";
import { PharmacyInventory } from "../models/PharmacyInventory.js";
import { type UserRole } from "../models/User.js";
import {
  type IWebsiteSyncConfig,
  type WebsiteSyncBillingMode,
  type WebsiteSyncFrequency,
  type WebsiteSyncPlatformType,
  type WebsiteSyncRunStatus,
  type WebsiteSyncSyncScope,
  type WebsiteSyncWeekRangeMode,
  WebsiteSyncConfig,
} from "../models/WebsiteSyncConfig.js";
import {
  type WebsiteSyncTriggerSource,
  WebsiteSyncLog,
} from "../models/WebsiteSyncLog.js";
import { formatIstDate } from "../utils/csv-export.js";
import {
  computeNextRunAt,
  computeSchedulerOutcome,
  formatScheduleSummary,
  normalizeDaysOfWeek,
  resolveTargetWeekKey,
} from "../utils/website-sync-schedule.js";
import {
  assertSafeEndpointUrl,
  assertValidOutletCode,
  assignTenantOutletCodes,
  buildWhiteLabelCsv,
  decryptSyncSecret,
  parseIsoWeekKey,
  signSyncPayload,
} from "../utils/website-sync-security.js";

const MAX_OUTBOUND_PAYLOAD_BYTES = 8 * 1024 * 1024;
const OUTBOUND_TIMEOUT_MS = 15_000;
const SYNC_LOCK_LEASE_MS = 10 * 60 * 1000;

let indexesMigratedPromise: Promise<void> | null = null;

export async function ensureWebsiteSyncIndexesOnce(): Promise<void> {
  if (indexesMigratedPromise) {
    return indexesMigratedPromise;
  }
  indexesMigratedPromise = (async () => {
    await connectDB();
    try {
      await WebsiteSyncConfig.collection.dropIndex("tenantId_1_branchId_1");
    } catch {
      // Legacy branch-scoped index not present
    }
    try {
      await WebsiteSyncConfig.collection.updateMany(
        { branchId: { $exists: true } },
        { $unset: { branchId: "" } }
      );
    } catch {
      // No legacy docs to unset
    }
  })();
  return indexesMigratedPromise;
}

export interface ResolvedOutletInfo {
  id: string;
  name: string;
  code: string;
  outletCode: string;
  isMainBranch: boolean;
  status: string;
}

export interface WhiteLabelManifest {
  storeName: string;
  storeCode: string;
  branchName: string;
  outletCode: string;
  isMainOutlet: boolean;
  weekKey: string;
  fromDate: string;
  toDate: string;
  publishedAt: string;
  billingMode: WebsiteSyncBillingMode;
  inventoryFile: "inventory.csv";
  billingFile: "billing.csv";
  inventoryRows: number;
  billingRows: number;
  inventorySha256: string;
  billingSha256: string;
}

export interface GeneratedSyncBundle {
  weekKey: string;
  fromDate: string;
  toDate: string;
  branchId: string;
  branchName: string;
  outletCode: string;
  isMainOutlet: boolean;
  storeName: string;
  storeCode: string;
  billingMode: WebsiteSyncBillingMode;
  includePtrPtc: boolean;
  inventoryHeaders: string[];
  inventoryRowsData: Array<Array<unknown>>;
  inventoryCsv: string;
  inventoryRows: number;
  inventorySha256: string;
  billingHeaders: string[];
  billingRowsData: Array<Array<unknown>>;
  billingCsv: string;
  billingRows: number;
  billingSha256: string;
  manifest: WhiteLabelManifest;
  piiExcluded: boolean;
  schemaNotes: {
    inventoryPtrField: string;
    inventoryPtcField: string;
    inventoryMrpField: string;
    billPtrField: string;
    billPtcField: string;
  };
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function toNumberOrBlank(value: number | null | undefined): number | "" {
  if (value === null || value === undefined) return "";
  const num = Number(value);
  if (!Number.isFinite(num)) return "";
  return round2(num);
}

function sha256Hex(content: string): string {
  return crypto.createHash("sha256").update(content, "utf8").digest("hex");
}

function sanitizeStoreCodeFallback(rawCode: string, fallback: string): string {
  const base = (rawCode || fallback || "store")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || "store";
}

function verifyHeadersHaveNoPii(headers: string[]): boolean {
  const forbidden = [
    "patient",
    "phone",
    "mobile",
    "address",
    "doctor",
    "prescription",
    "parchi",
    "vendor",
    "supplier",
    "invoice",
    "bill no",
  ];
  return !headers.some((h) => {
    const lower = h.toLowerCase();
    return forbidden.some((token) => lower.includes(token));
  });
}

export async function resolveTenantOutletsWithCodes(
  tenantId: string
): Promise<ResolvedOutletInfo[]> {
  if (!Types.ObjectId.isValid(tenantId)) {
    throw new HttpError(400, "Invalid tenantId.");
  }
  await connectDB();

  const branches = await Branch.find({
    tenantId: new Types.ObjectId(tenantId),
  })
    .select("_id name code isMainBranch status createdAt")
    .sort({ isMainBranch: -1, createdAt: 1, _id: 1 })
    .lean();

  return assignTenantOutletCodes(branches).map((b) => ({
    id: b._id.toString(),
    name: b.name,
    code: b.code,
    outletCode: b.outletCode,
    isMainBranch: Boolean(b.isMainBranch),
    status: b.status,
  }));
}

export async function resolveTargetOutletsForConfig(params: {
  tenantId: string;
  config?: Pick<IWebsiteSyncConfig, "syncScope" | "selectedBranchIds"> | null;
  explicitBranchIds?: string[];
}): Promise<ResolvedOutletInfo[]> {
  const allOutlets = await resolveTenantOutletsWithCodes(params.tenantId);
  const activeOutlets = allOutlets.filter((o) => o.status === "ACTIVE");

  if (params.explicitBranchIds && params.explicitBranchIds.length > 0) {
    const requestedSet = new Set<string>();
    for (const rawId of params.explicitBranchIds) {
      const cleanId = rawId.trim();
      if (!Types.ObjectId.isValid(cleanId)) {
        throw new HttpError(400, `Invalid branchId "${cleanId}".`);
      }
      if (!allOutlets.some((o) => o.id === cleanId)) {
        throw new HttpError(
          403,
          "Selected outlet does not belong to this organization."
        );
      }
      requestedSet.add(cleanId);
    }
    const matched = activeOutlets.filter((o) => requestedSet.has(o.id));
    if (matched.length === 0) {
      throw new HttpError(
        400,
        "Selected outlet(s) are inactive or unavailable for syncing."
      );
    }
    return matched;
  }

  if (params.config?.syncScope === "selected") {
    const selectedSet = new Set(
      (params.config.selectedBranchIds ?? []).map((id) => id.toString())
    );
    const matched = activeOutlets.filter((o) => selectedSet.has(o.id));
    return matched;
  }

  return activeOutlets;
}

export async function generateWebsiteSyncBundle(params: {
  tenantId: string;
  branchId: string;
  outletCode?: string;
  weekKey?: unknown;
  billingMode?: WebsiteSyncBillingMode;
  includePtrPtc?: boolean;
  storeDisplayName?: string;
  storeCode?: string;
}): Promise<GeneratedSyncBundle> {
  if (
    !Types.ObjectId.isValid(params.tenantId) ||
    !Types.ObjectId.isValid(params.branchId)
  ) {
    throw new HttpError(400, "Invalid tenantId or branchId.");
  }

  await ensureWebsiteSyncIndexesOnce();
  const window = parseIsoWeekKey(params.weekKey);
  await connectDB();

  const tenantObjId = new Types.ObjectId(params.tenantId);
  const branchObjId = new Types.ObjectId(params.branchId);

  const [allOutlets, savedConfig] = await Promise.all([
    resolveTenantOutletsWithCodes(params.tenantId),
    WebsiteSyncConfig.findOne({ tenantId: tenantObjId }).lean(),
  ]);

  const branch = allOutlets.find((o) => o.id === params.branchId);
  if (!branch) {
    throw new HttpError(404, "Branch not found for this organization.");
  }

  const resolvedOutletCode = assertValidOutletCode(
    params.outletCode ?? branch.outletCode
  );

  const billingMode: WebsiteSyncBillingMode =
    params.billingMode ?? savedConfig?.billingMode ?? "anonymized_lines";
  const includePtrPtc =
    params.includePtrPtc !== undefined
      ? Boolean(params.includePtrPtc)
      : savedConfig
        ? Boolean(savedConfig.includePtrPtc)
        : true;

  const storeName =
    (params.storeDisplayName ?? savedConfig?.storeDisplayName ?? "").trim() ||
    branch.name;
  const storeCode = sanitizeStoreCodeFallback(
    params.storeCode ?? savedConfig?.storeCode ?? "",
    branch.code
  );

  const snapshotDateStr = formatIstDate(new Date());

  const [invDocs, billDocs] = await Promise.all([
    PharmacyInventory.find({ tenantId: tenantObjId, branchId: branchObjId })
      .select(
        "name manufacturer salt genericName packSize unit unitsPerStrip batchNumber expiryDate stock sellingPrice ptr ptc"
      )
      .sort({ name: 1, batchNumber: 1 })
      .lean(),
    PharmacyBill.find({
      tenantId: tenantObjId,
      branchId: branchObjId,
      createdAt: { $gte: window.startUtc, $lte: window.endUtc },
    })
      .select("items discountPercent createdAt")
      .sort({ createdAt: 1, _id: 1 })
      .lean(),
  ]);

  const inventoryHeaders = includePtrPtc
    ? [
        "Medicine Name",
        "Manufacturer",
        "Salt/Generic",
        "Form/Pack",
        "Batch No.",
        "Expiry Date",
        "Available Stock",
        "MRP",
        "PTR",
        "PTC",
        "Branch Name",
        "Snapshot Date",
      ]
    : [
        "Medicine Name",
        "Manufacturer",
        "Salt/Generic",
        "Form/Pack",
        "Batch No.",
        "Expiry Date",
        "Available Stock",
        "MRP",
        "Branch Name",
        "Snapshot Date",
      ];

  const inventoryRowsData: Array<Array<unknown>> = invDocs.map((item) => {
    const ups = Math.max(1, Number(item.unitsPerStrip) || 1);
    const formPack = item.packSize
      ? `${item.packSize} (${ups} ${item.unit || "Units"})`
      : `${ups} ${item.unit || "Units"}`;
    const mrpVal =
      Number(item.sellingPrice) > 0 ? round2(Number(item.sellingPrice)) : "";
    const ptrVal = toNumberOrBlank(item.ptr);
    const ptcVal = toNumberOrBlank(item.ptc);

    if (includePtrPtc) {
      return [
        item.name || "",
        item.manufacturer || "",
        item.genericName || item.salt || "",
        formPack,
        item.batchNumber || "",
        formatIstDate(item.expiryDate),
        Number(item.stock) || 0,
        mrpVal,
        ptrVal,
        ptcVal,
        branch.name,
        snapshotDateStr,
      ];
    }

    return [
      item.name || "",
      item.manufacturer || "",
      item.genericName || item.salt || "",
      formPack,
      item.batchNumber || "",
      formatIstDate(item.expiryDate),
      Number(item.stock) || 0,
      mrpVal,
      branch.name,
      snapshotDateStr,
    ];
  });

  let billingHeaders: string[];
  const billingRowsData: Array<Array<unknown>> = [];

  if (billingMode === "medicine_summary") {
    billingHeaders = includePtrPtc
      ? [
          "Medicine Name",
          "Generic/Salt",
          "Total Qty Sold",
          "Avg/Unit Billed Rate",
          "MRP",
          "PTR",
          "Total Taxable",
          "Total GST",
          "Total Net Value",
        ]
      : [
          "Medicine Name",
          "Generic/Salt",
          "Total Qty Sold",
          "Avg/Unit Billed Rate",
          "MRP",
          "Total Taxable",
          "Total GST",
          "Total Net Value",
        ];

    interface SummaryBucket {
      medicineName: string;
      genericSalt: string;
      totalQty: number;
      mrp: number | null;
      ptr: number | null;
      totalTaxable: number;
      totalGst: number;
      totalNet: number;
    }

    const buckets = new Map<string, SummaryBucket>();

    for (const bill of billDocs) {
      for (const item of bill.items || []) {
        const medName = (item.medicineName || "").trim();
        const saltName = (item.genericName || item.salt || "").trim();
        const key = `${medName.toLowerCase()}||${saltName.toLowerCase()}`;
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = {
            medicineName: medName,
            genericSalt: saltName,
            totalQty: 0,
            mrp: null,
            ptr: null,
            totalTaxable: 0,
            totalGst: 0,
            totalNet: 0,
          };
          buckets.set(key, bucket);
        }

        const soldUnits =
          Number(item.deductedStockUnits) || Number(item.qty) || 0;
        bucket.totalQty += soldUnits;
        bucket.totalTaxable = round2(
          bucket.totalTaxable + (Number(item.taxableAmount) || 0)
        );
        bucket.totalGst = round2(
          bucket.totalGst +
            (Number(item.cgstAmount) || 0) +
            (Number(item.sgstAmount) || 0)
        );
        bucket.totalNet = round2(
          bucket.totalNet + (Number(item.lineTotal) || 0)
        );

        if (bucket.mrp === null && item.mrp !== null && item.mrp !== undefined) {
          bucket.mrp = round2(Number(item.mrp));
        }
        if (bucket.ptr === null && item.ptr !== null && item.ptr !== undefined) {
          bucket.ptr = round2(Number(item.ptr));
        }
      }
    }

    const sortedBuckets = Array.from(buckets.values()).sort((a, b) =>
      a.medicineName.localeCompare(b.medicineName)
    );

    for (const bucket of sortedBuckets) {
      const avgUnitRate =
        bucket.totalQty > 0 ? round2(bucket.totalNet / bucket.totalQty) : 0;
      const mrpVal = toNumberOrBlank(bucket.mrp);
      const ptrVal = toNumberOrBlank(bucket.ptr);

      if (includePtrPtc) {
        billingRowsData.push([
          bucket.medicineName,
          bucket.genericSalt,
          bucket.totalQty,
          avgUnitRate,
          mrpVal,
          ptrVal,
          bucket.totalTaxable,
          bucket.totalGst,
          bucket.totalNet,
        ]);
      } else {
        billingRowsData.push([
          bucket.medicineName,
          bucket.genericSalt,
          bucket.totalQty,
          avgUnitRate,
          mrpVal,
          bucket.totalTaxable,
          bucket.totalGst,
          bucket.totalNet,
        ]);
      }
    }
  } else {
    billingHeaders = includePtrPtc
      ? [
          "Date",
          "Masked Ref",
          "Medicine Name",
          "Batch No.",
          "Qty",
          "MRP",
          "PTR",
          "Billed Rate / PTC",
          "Discount %",
          "GST %",
          "Net Line Total",
        ]
      : [
          "Date",
          "Masked Ref",
          "Medicine Name",
          "Batch No.",
          "Qty",
          "MRP",
          "Billed Rate",
          "Discount %",
          "GST %",
          "Net Line Total",
        ];

    billDocs.forEach((bill, billIndex) => {
      const billDateStr = formatIstDate(bill.createdAt);
      const maskedRef = `${window.weekKey}-${String(billIndex + 1).padStart(3, "0")}`;
      const discountPct = round2(Number(bill.discountPercent) || 0);

      for (const item of bill.items || []) {
        const ups = Math.max(1, Number(item.unitsPerStrip) || 1);
        const isPack = item.billingUnit === "PACK" && ups > 1;
        const qtyUnits =
          Number(item.deductedStockUnits) || Number(item.qty) || 0;
        const billedUnitRate = isPack
          ? round2((Number(item.unitRate) || 0) / ups)
          : round2(Number(item.unitRate) || 0);

        const mrpVal = toNumberOrBlank(item.mrp);
        const ptrVal = toNumberOrBlank(item.ptr);
        const ptcOrBilled =
          includePtrPtc && item.ptc !== null && item.ptc !== undefined
            ? round2(Number(item.ptc))
            : billedUnitRate;
        const gstPct = round2(Number(item.gstPercent) || 0);
        const netTotal = round2(Number(item.lineTotal) || 0);

        if (includePtrPtc) {
          billingRowsData.push([
            billDateStr,
            maskedRef,
            item.medicineName || "",
            item.batchNumber || "",
            qtyUnits,
            mrpVal,
            ptrVal,
            ptcOrBilled,
            discountPct,
            gstPct,
            netTotal,
          ]);
        } else {
          billingRowsData.push([
            billDateStr,
            maskedRef,
            item.medicineName || "",
            item.batchNumber || "",
            qtyUnits,
            mrpVal,
            billedUnitRate,
            discountPct,
            gstPct,
            netTotal,
          ]);
        }
      }
    });
  }

  const inventoryCsv = buildWhiteLabelCsv(inventoryHeaders, inventoryRowsData);
  const billingCsv = buildWhiteLabelCsv(billingHeaders, billingRowsData);

  const inventorySha256 = sha256Hex(inventoryCsv);
  const billingSha256 = sha256Hex(billingCsv);

  const manifest: WhiteLabelManifest = {
    storeName,
    storeCode,
    branchName: branch.name,
    outletCode: resolvedOutletCode,
    isMainOutlet: branch.isMainBranch,
    weekKey: window.weekKey,
    fromDate: window.fromDate,
    toDate: window.toDate,
    publishedAt: new Date().toISOString(),
    billingMode,
    inventoryFile: "inventory.csv",
    billingFile: "billing.csv",
    inventoryRows: inventoryRowsData.length,
    billingRows: billingRowsData.length,
    inventorySha256,
    billingSha256,
  };

  const piiExcluded =
    verifyHeadersHaveNoPii(inventoryHeaders) &&
    verifyHeadersHaveNoPii(billingHeaders);

  return {
    weekKey: window.weekKey,
    fromDate: window.fromDate,
    toDate: window.toDate,
    branchId: branch.id,
    branchName: branch.name,
    outletCode: resolvedOutletCode,
    isMainOutlet: branch.isMainBranch,
    storeName,
    storeCode,
    billingMode,
    includePtrPtc,
    inventoryHeaders,
    inventoryRowsData,
    inventoryCsv,
    inventoryRows: inventoryRowsData.length,
    inventorySha256,
    billingHeaders,
    billingRowsData,
    billingCsv,
    billingRows: billingRowsData.length,
    billingSha256,
    manifest,
    piiExcluded,
    schemaNotes: {
      inventoryPtrField:
        "PharmacyInventory.ptr (nullable number; exported blank if null)",
      inventoryPtcField:
        "PharmacyInventory.ptc (nullable number; exported blank if null)",
      inventoryMrpField:
        "PharmacyInventory.sellingPrice (pack MRP; exported blank if <= 0)",
      billPtrField:
        "PharmacyBill.items[].ptr (nullable unit PTR; exported blank if null)",
      billPtcField:
        "PharmacyBill.items[].ptc (nullable unit PTC; falls back to billed unit rate if null)",
    },
  };
}

export async function testWebsiteSyncConnection(params: {
  tenantId: string;
}): Promise<{
  ok: boolean;
  httpStatus: number | null;
  latencyMs: number;
  message: string;
}> {
  if (!Types.ObjectId.isValid(params.tenantId)) {
    throw new HttpError(400, "Invalid tenantId.");
  }
  await ensureWebsiteSyncIndexesOnce();
  await connectDB();

  const config = await WebsiteSyncConfig.findOne({
    tenantId: new Types.ObjectId(params.tenantId),
  })
    .select("+secretKeyEncrypted")
    .lean();

  if (!config || !config.endpointUrl) {
    throw new HttpError(
      400,
      "Save a receiver endpoint URL before testing connection."
    );
  }
  if (!config.secretKeyEncrypted) {
    throw new HttpError(
      400,
      "Generate a signing secret before testing connection."
    );
  }
  if (!config.storeCode) {
    throw new HttpError(400, "Save a store code before testing connection.");
  }

  const safeUrl = await assertSafeEndpointUrl(config.endpointUrl);
  const secret = decryptSyncSecret(config.secretKeyEncrypted);
  const storeCode = sanitizeStoreCodeFallback(config.storeCode, "store");

  const timestampSec = String(Math.floor(Date.now() / 1000));
  const rawBody = JSON.stringify({
    event: "ping",
    storeCode,
    sentAt: new Date().toISOString(),
  });
  const signature = signSyncPayload(secret, timestampSec, rawBody);

  const startedAt = Date.now();
  try {
    const response = await fetch(safeUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "ReportSync/1.0",
        "X-Sync-Timestamp": timestampSec,
        "X-Sync-Signature": signature,
        "X-Sync-Store": storeCode,
        "X-Sync-Event": "ping",
      },
      body: rawBody,
      redirect: "manual",
      signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
    });

    const latencyMs = Date.now() - startedAt;
    if (response.status >= 300 && response.status < 400) {
      return {
        ok: false,
        httpStatus: response.status,
        latencyMs,
        message:
          "Receiver endpoint attempted an HTTP redirect, which is blocked for security.",
      };
    }

    const ok = response.status >= 200 && response.status < 300;
    const responseSnippet = (await response.text().catch(() => ""))
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 180);

    return {
      ok,
      httpStatus: response.status,
      latencyMs,
      message: ok
        ? responseSnippet
          ? `Ping acknowledged (HTTP ${response.status}) in ${latencyMs} ms — ${responseSnippet}`
          : `Ping acknowledged (HTTP ${response.status}) in ${latencyMs} ms.`
        : responseSnippet
          ? `Receiver returned HTTP ${response.status}: ${responseSnippet}`
          : `Receiver returned HTTP ${response.status}.`,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    return {
      ok: false,
      httpStatus: null,
      latencyMs,
      message:
        err instanceof Error
          ? err.message
          : "Network failure while contacting receiver endpoint.",
    };
  }
}

async function runOutletPushSequence(params: {
  tenantId: string;
  config: IWebsiteSyncConfig;
  outlets: ResolvedOutletInfo[];
  weekKey: string;
  runId: string;
  triggerSource: WebsiteSyncTriggerSource;
  triggeredByUserId: string | null;
  triggeredByRole: UserRole | "SCHEDULER";
  attempt: number;
}): Promise<{
  syncedCount: number;
  failedBranchIds: string[];
}> {
  const { config, outlets, weekKey, runId } = params;
  const tenantObjId = new Types.ObjectId(params.tenantId);

  let preflightError: string | null = null;
  let safeUrl = "";
  let secret = "";
  try {
    safeUrl = await assertSafeEndpointUrl(config.endpointUrl);
    secret = decryptSyncSecret(config.secretKeyEncrypted);
  } catch (err) {
    preflightError =
      err instanceof Error ? err.message : "Invalid endpoint URL or secret.";
  }

  let syncedCount = 0;
  const failedBranchIds: string[] = [];

  for (const outlet of outlets) {
    let httpStatus: number | null = null;
    let errorMessage = "";
    let status: "success" | "failed" = "failed";
    let inventoryRows = 0;
    let billingRows = 0;
    let inventorySha256 = "";
    let billingSha256 = "";
    let fromDate = "";
    let toDate = "";

    try {
      const bundle = await generateWebsiteSyncBundle({
        tenantId: params.tenantId,
        branchId: outlet.id,
        outletCode: outlet.outletCode,
        weekKey,
        billingMode: config.billingMode,
        includePtrPtc: config.includePtrPtc,
        storeDisplayName: config.storeDisplayName,
        storeCode: config.storeCode,
      });

      fromDate = bundle.fromDate;
      toDate = bundle.toDate;
      inventoryRows = bundle.inventoryRows;
      billingRows = bundle.billingRows;
      inventorySha256 = bundle.inventorySha256;
      billingSha256 = bundle.billingSha256;

      if (!bundle.piiExcluded) {
        throw new Error("Refused publish: outbound dataset failed PII check.");
      }

      if (preflightError) {
        throw new Error(preflightError);
      }

      assertValidOutletCode(bundle.outletCode);

      const rawBody = JSON.stringify({
        weekKey: bundle.weekKey,
        outletCode: bundle.outletCode,
        manifest: bundle.manifest,
        inventoryCsv: bundle.inventoryCsv,
        billingCsv: bundle.billingCsv,
      });

      const payloadBytes = Buffer.byteLength(rawBody, "utf8");
      if (payloadBytes > MAX_OUTBOUND_PAYLOAD_BYTES) {
        throw new Error(
          "Outlet payload exceeds the 8 MB limit. Switch billing mode to medicine_summary."
        );
      }

      const timestampSec = String(Math.floor(Date.now() / 1000));
      const signature = signSyncPayload(secret, timestampSec, rawBody);

      const response = await fetch(safeUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "ReportSync/1.0",
          "X-Sync-Timestamp": timestampSec,
          "X-Sync-Signature": signature,
          "X-Sync-Store": bundle.storeCode,
          "X-Sync-Outlet": bundle.outletCode,
          "X-Sync-Event": "weekly-report-sync",
        },
        body: rawBody,
        redirect: "manual",
        signal: AbortSignal.timeout(OUTBOUND_TIMEOUT_MS),
      });

      httpStatus = response.status;
      if (response.status >= 300 && response.status < 400) {
        errorMessage =
          "Receiver attempted an HTTP redirect, which is disabled for security.";
      } else if (response.status >= 200 && response.status < 300) {
        status = "success";
      } else {
        const snippet = (await response.text().catch(() => ""))
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 240);
        errorMessage = snippet
          ? `HTTP ${response.status}: ${snippet}`
          : `HTTP ${response.status} from receiver endpoint.`;
      }
    } catch (err) {
      errorMessage =
        err instanceof Error
          ? err.message
          : "Network failure while publishing outlet report.";
      if (!fromDate || !toDate) {
        const win = parseIsoWeekKey(weekKey);
        fromDate = win.fromDate;
        toDate = win.toDate;
      }
    }

    if (status === "success") {
      syncedCount += 1;
    } else {
      failedBranchIds.push(outlet.id);
    }

    await WebsiteSyncLog.create({
      tenantId: tenantObjId,
      branchId: new Types.ObjectId(outlet.id),
      runId,
      outletCode: outlet.outletCode,
      branchName: outlet.name,
      weekKey,
      fromDate,
      toDate,
      triggeredByUserId: params.triggeredByUserId
        ? new Types.ObjectId(params.triggeredByUserId)
        : null,
      triggeredByRole: params.triggeredByRole,
      triggerSource: params.triggerSource,
      attempt: params.attempt,
      endpointUrl: config.endpointUrl,
      inventoryRows,
      billingRows,
      inventorySha256,
      billingSha256,
      httpStatus,
      status,
      errorMessage,
    });
  }

  return { syncedCount, failedBranchIds };
}

export async function startTenantWebsiteSyncRun(params: {
  tenantId: string;
  weekKey?: unknown;
  branchIds?: string[];
  triggerSource: "SUPER_ADMIN" | "HQ_ADMIN";
  triggeredByUserId: string;
  triggeredByRole: UserRole;
  attempt?: number;
  requireEnabled: boolean;
}): Promise<{
  runId: string;
  weekKey: string;
  totalOutlets: number;
  status: "running";
}> {
  if (!Types.ObjectId.isValid(params.tenantId)) {
    throw new HttpError(400, "Invalid tenantId.");
  }

  await ensureWebsiteSyncIndexesOnce();
  await connectDB();

  const tenantObjId = new Types.ObjectId(params.tenantId);
  const config = await WebsiteSyncConfig.findOne({ tenantId: tenantObjId })
    .select("+secretKeyEncrypted")
    .lean();

  if (
    !config ||
    !config.endpointUrl ||
    !config.secretKeyEncrypted ||
    !config.storeCode
  ) {
    throw new HttpError(
      params.requireEnabled ? 403 : 400,
      params.requireEnabled
        ? "Website report sync is not enabled yet. Please contact support."
        : "Save endpoint URL, store code, and signing secret before publishing."
    );
  }

  if (params.requireEnabled && !config.enabled) {
    throw new HttpError(
      403,
      "Website report sync is not enabled yet. Please contact support."
    );
  }

  const targetOutlets = await resolveTargetOutletsForConfig({
    tenantId: params.tenantId,
    config,
    explicitBranchIds: params.branchIds,
  });

  if (targetOutlets.length === 0) {
    throw new HttpError(
      400,
      "No active outlets match your selected Website Sync scope."
    );
  }

  const targetWeekKey =
    typeof params.weekKey === "string" && params.weekKey.trim()
      ? parseIsoWeekKey(params.weekKey).weekKey
      : resolveTargetWeekKey(new Date(), config.timezone, config.weekRangeMode);

  const now = new Date();
  const runId = crypto.randomUUID();
  const leaseUntil = new Date(now.getTime() + SYNC_LOCK_LEASE_MS);

  const claimed = await WebsiteSyncConfig.findOneAndUpdate(
    {
      tenantId: tenantObjId,
      $or: [{ lockUntil: null }, { lockUntil: { $lt: now } }],
    },
    {
      $set: {
        lockUntil: leaseUntil,
        activeRunId: runId,
        lastRunId: runId,
        lastRunStatus: "running",
        lastWeekKey: targetWeekKey,
        lastSyncedCount: 0,
        lastTotalCount: targetOutlets.length,
      },
    },
    { new: true }
  ).select("+secretKeyEncrypted");

  if (!claimed) {
    throw new HttpError(
      409,
      "A report sync run is already in progress. Please wait for it to finish."
    );
  }

  const attempt = Math.min(4, Math.max(1, params.attempt ?? 1));

  // Execute sequential multi-outlet delivery asynchronously so HTTP returns 202 promptly
  void (async () => {
    let runStatus: WebsiteSyncRunStatus = "failed";
    let syncedCount = 0;
    let failedBranchIds: string[] = [];

    try {
      const outcome = await runOutletPushSequence({
        tenantId: params.tenantId,
        config: claimed,
        outlets: targetOutlets,
        weekKey: targetWeekKey,
        runId,
        triggerSource: params.triggerSource,
        triggeredByUserId: params.triggeredByUserId,
        triggeredByRole: params.triggeredByRole,
        attempt,
      });
      syncedCount = outcome.syncedCount;
      failedBranchIds = outcome.failedBranchIds;
      runStatus =
        failedBranchIds.length === 0
          ? "success"
          : syncedCount > 0
            ? "partial"
            : "failed";
    } catch (err) {
      console.error("[website-sync] Unexpected error during async sync run:", err);
      runStatus = "failed";
    } finally {
      const updateSet: Record<string, unknown> = {
        lockUntil: null,
        activeRunId: null,
        lastRunAt: new Date(),
        lastRunId: runId,
        lastWeekKey: targetWeekKey,
        lastRunStatus: runStatus,
        lastSyncedCount: syncedCount,
        lastTotalCount: targetOutlets.length,
      };
      if (runStatus === "success" && (!params.branchIds || params.branchIds.length === 0)) {
        updateSet.retryCount = 0;
        updateSet.pendingRetryBranchIds = [];
      }
      await WebsiteSyncConfig.updateOne(
        { _id: claimed._id, activeRunId: runId },
        { $set: updateSet }
      ).catch((releaseErr) => {
        console.error("[website-sync] Failed releasing sync lock:", releaseErr);
      });
    }
  })();

  return {
    runId,
    weekKey: targetWeekKey,
    totalOutlets: targetOutlets.length,
    status: "running",
  };
}

export async function executeClaimedSchedulerRun(
  claimed: IWebsiteSyncConfig,
  runId: string
): Promise<void> {
  const tenantId = claimed.tenantId.toString();
  const schedule = {
    enabled: claimed.enabled,
    autoSyncEnabled: claimed.autoSyncEnabled,
    frequency: claimed.frequency,
    daysOfWeek: claimed.daysOfWeek,
    dayOfMonth: claimed.dayOfMonth,
    timeOfDay: claimed.timeOfDay,
    timezone: claimed.timezone,
  };

  let totalTargets = 0;
  let syncedCount = 0;
  let failedBranchIds: string[] = [];
  let targetWeekKey = resolveTargetWeekKey(
    new Date(),
    claimed.timezone,
    claimed.weekRangeMode
  );

  try {
    const isRetryAttempt =
      claimed.pendingRetryBranchIds.length > 0 &&
      claimed.retryCount > 0 &&
      claimed.retryCount <= 3;

    const targetOutlets = await resolveTargetOutletsForConfig({
      tenantId,
      config: claimed,
      explicitBranchIds: isRetryAttempt
        ? claimed.pendingRetryBranchIds.map((id) => id.toString())
        : undefined,
    });

    if (isRetryAttempt && claimed.lastWeekKey) {
      targetWeekKey = claimed.lastWeekKey;
    }

    totalTargets = targetOutlets.length;
    if (totalTargets === 0) {
      await WebsiteSyncConfig.updateOne(
        { _id: claimed._id, activeRunId: runId },
        {
          $set: {
            lockUntil: null,
            activeRunId: null,
            retryCount: 0,
            pendingRetryBranchIds: [],
            nextRunAt: computeNextRunAt(schedule, new Date()),
            lastRunStatus: "failed",
            lastRunAt: new Date(),
            lastSyncedCount: 0,
            lastTotalCount: 0,
          },
        }
      );
      return;
    }

    const attempt = isRetryAttempt ? Math.min(4, claimed.retryCount + 1) : 1;
    const outcome = await runOutletPushSequence({
      tenantId,
      config: claimed,
      outlets: targetOutlets,
      weekKey: targetWeekKey,
      runId,
      triggerSource: "SCHEDULER",
      triggeredByUserId: null,
      triggeredByRole: "SCHEDULER",
      attempt,
    });

    syncedCount = outcome.syncedCount;
    failedBranchIds = outcome.failedBranchIds;

    const schedulerResult = computeSchedulerOutcome({
      schedule,
      currentRetryCount: isRetryAttempt ? claimed.retryCount : 0,
      failedBranchIds,
      totalTargets,
      now: new Date(),
    });

    await WebsiteSyncConfig.updateOne(
      { _id: claimed._id, activeRunId: runId },
      {
        $set: {
          lockUntil: null,
          activeRunId: null,
          lastRunAt: new Date(),
          lastRunId: runId,
          lastWeekKey: targetWeekKey,
          lastRunStatus: schedulerResult.runStatus,
          lastSyncedCount: syncedCount,
          lastTotalCount: totalTargets,
          retryCount: schedulerResult.nextRetryCount,
          pendingRetryBranchIds: schedulerResult.nextPendingRetryBranchIds.map(
            (id) => new Types.ObjectId(id)
          ),
          nextRunAt: schedulerResult.nextRunAt,
        },
      }
    );
  } catch (err) {
    console.error("[website-sync-scheduler] Run execution failed:", err);
    await WebsiteSyncConfig.updateOne(
      { _id: claimed._id, activeRunId: runId },
      {
        $set: {
          lockUntil: null,
          activeRunId: null,
          lastRunAt: new Date(),
          lastRunStatus: "failed",
          retryCount: 0,
          pendingRetryBranchIds: [],
          nextRunAt: computeNextRunAt(schedule, new Date()),
        },
      }
    ).catch((releaseErr) => {
      console.error("[website-sync-scheduler] Lock cleanup failed:", releaseErr);
    });
  }
}

export async function buildMultiOutletZipBuffer(params: {
  tenantId: string;
  weekKey?: unknown;
}): Promise<{
  filename: string;
  buffer: Buffer;
  entryNames: string[];
  manifest: Record<string, unknown>;
}> {
  await ensureWebsiteSyncIndexesOnce();
  await connectDB();

  const config = await WebsiteSyncConfig.findOne({
    tenantId: new Types.ObjectId(params.tenantId),
  }).lean();

  const targetWeekKey =
    typeof params.weekKey === "string" && params.weekKey.trim()
      ? parseIsoWeekKey(params.weekKey).weekKey
      : resolveTargetWeekKey(
          new Date(),
          config?.timezone ?? "Asia/Kolkata",
          config?.weekRangeMode ?? "previous_completed_week"
        );

  const outlets = await resolveTargetOutletsForConfig({
    tenantId: params.tenantId,
    config,
  });

  if (outlets.length === 0) {
    throw new HttpError(400, "No active outlets found to export.");
  }

  const bundles = await Promise.all(
    outlets.map((o) =>
      generateWebsiteSyncBundle({
        tenantId: params.tenantId,
        branchId: o.id,
        outletCode: o.outletCode,
        weekKey: targetWeekKey,
      })
    )
  );

  const rootManifest = {
    storeName: bundles[0].storeName,
    storeCode: bundles[0].storeCode,
    weekKey: bundles[0].weekKey,
    fromDate: bundles[0].fromDate,
    toDate: bundles[0].toDate,
    generatedAt: new Date().toISOString(),
    outlets: bundles.map((b) => b.manifest),
  };

  const entryNames: string[] = [];
  const chunks: Buffer[] = [];
  const stream = new PassThrough();
  const archive = new ZipArchive({ zlib: { level: 6 } });

  const donePromise = new Promise<Buffer>((resolve, reject) => {
    stream.on("data", (chunk: Buffer) => chunks.push(chunk));
    stream.on("end", () => resolve(Buffer.concat(chunks)));
    stream.on("error", reject);
    archive.on("error", reject);
  });

  archive.pipe(stream);

  const manifestJson = JSON.stringify(rootManifest, null, 2);
  archive.append(Buffer.from(manifestJson, "utf8"), { name: "manifest.json" });
  entryNames.push("manifest.json");

  for (const b of bundles) {
    const invPath = `${b.outletCode}/${b.weekKey}/inventory.csv`;
    const billPath = `${b.outletCode}/${b.weekKey}/billing.csv`;
    archive.append(Buffer.from(b.inventoryCsv, "utf8"), { name: invPath });
    archive.append(Buffer.from(b.billingCsv, "utf8"), { name: billPath });
    entryNames.push(invPath, billPath);
  }

  await archive.finalize();
  const buffer = await donePromise;

  return {
    filename: `all-outlets-${targetWeekKey}.zip`,
    buffer,
    entryNames,
    manifest: rootManifest,
  };
}

export async function generateMergedOutletCsv(params: {
  tenantId: string;
  kind: "inventory" | "billing";
  weekKey?: unknown;
}): Promise<{
  filename: string;
  csv: string;
  rowCount: number;
  weekKey: string;
}> {
  await ensureWebsiteSyncIndexesOnce();
  await connectDB();

  const config = await WebsiteSyncConfig.findOne({
    tenantId: new Types.ObjectId(params.tenantId),
  }).lean();

  const targetWeekKey =
    typeof params.weekKey === "string" && params.weekKey.trim()
      ? parseIsoWeekKey(params.weekKey).weekKey
      : resolveTargetWeekKey(
          new Date(),
          config?.timezone ?? "Asia/Kolkata",
          config?.weekRangeMode ?? "previous_completed_week"
        );

  const outlets = await resolveTargetOutletsForConfig({
    tenantId: params.tenantId,
    config,
  });

  if (outlets.length === 0) {
    throw new HttpError(400, "No active outlets found to export.");
  }

  const bundles = await Promise.all(
    outlets.map((o) =>
      generateWebsiteSyncBundle({
        tenantId: params.tenantId,
        branchId: o.id,
        outletCode: o.outletCode,
        weekKey: targetWeekKey,
      })
    )
  );

  const baseHeaders =
    params.kind === "inventory"
      ? bundles[0].inventoryHeaders
      : bundles[0].billingHeaders;
  const mergedHeaders = ["Outlet Code", "Branch Name", ...baseHeaders];
  const mergedRows: Array<Array<unknown>> = [];

  for (const b of bundles) {
    const srcRows =
      params.kind === "inventory" ? b.inventoryRowsData : b.billingRowsData;
    for (const row of srcRows) {
      mergedRows.push([b.outletCode, b.branchName, ...row]);
    }
  }

  const csv = buildWhiteLabelCsv(mergedHeaders, mergedRows);
  return {
    filename: `all-outlets-${params.kind}-${targetWeekKey}.csv`,
    csv,
    rowCount: mergedRows.length,
    weekKey: targetWeekKey,
  };
}

export function serializeSuperAdminWebsiteSyncConfig(
  config: Partial<IWebsiteSyncConfig> | null | undefined,
  tenantName: string,
  tenantSlug: string,
  hasSecret: boolean
) {
  const autoSyncEnabled = Boolean(config?.autoSyncEnabled);
  const frequency = (config?.frequency ?? "weekly") as WebsiteSyncFrequency;
  const daysOfWeek = normalizeDaysOfWeek(config?.daysOfWeek);
  const dayOfMonth = Math.min(
    31,
    Math.max(1, Number(config?.dayOfMonth) || 1)
  );
  const timeOfDay = config?.timeOfDay ?? "06:00";
  const timezone = config?.timezone ?? "Asia/Kolkata";
  const weekRangeMode = (config?.weekRangeMode ??
    "previous_completed_week") as WebsiteSyncWeekRangeMode;

  const scheduleSummary = formatScheduleSummary({
    autoSyncEnabled,
    frequency,
    daysOfWeek,
    dayOfMonth,
    timeOfDay,
    timezone,
  });

  return {
    enabled: Boolean(config?.enabled),
    syncScope: (config?.syncScope ?? "all_active") as WebsiteSyncSyncScope,
    selectedBranchIds: (config?.selectedBranchIds ?? []).map((id) =>
      id.toString()
    ),
    platformType: (config?.platformType ??
      "html_php") as WebsiteSyncPlatformType,
    storeDisplayName: config?.storeDisplayName ?? tenantName,
    storeCode:
      config?.storeCode ??
      tenantSlug.toLowerCase().replace(/[^a-z0-9_-]/g, ""),
    endpointUrl: config?.endpointUrl ?? "",
    publicPageUrl: config?.publicPageUrl ?? "",
    hasSecret,
    secretMasked: hasSecret ? "whsec_************************" : null,
    billingMode: (config?.billingMode ??
      "anonymized_lines") as WebsiteSyncBillingMode,
    includePtrPtc: config ? Boolean(config.includePtrPtc) : true,
    autoSyncEnabled,
    frequency,
    daysOfWeek,
    dayOfMonth,
    timeOfDay,
    timezone,
    weekRangeMode,
    nextRunAt: config?.nextRunAt ?? null,
    scheduleSummary,
    activeRunId: config?.activeRunId ?? null,
    retryCount: Number(config?.retryCount) || 0,
    pendingRetryCount: (config?.pendingRetryBranchIds ?? []).length,
    lastRunId: config?.lastRunId ?? null,
    lastRunAt: config?.lastRunAt ?? null,
    lastWeekKey: config?.lastWeekKey ?? null,
    lastRunStatus: (config?.lastRunStatus ?? "never") as WebsiteSyncRunStatus,
    lastSyncedCount: Number(config?.lastSyncedCount) || 0,
    lastTotalCount: Number(config?.lastTotalCount) || 0,
  };
}
