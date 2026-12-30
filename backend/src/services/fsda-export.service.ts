import { Types } from "mongoose";
import { connectDB } from "../config/db.js";
import { HttpError } from "../middleware/error.middleware.js";
import { Branch } from "../models/Branch.js";
import { ConsumptionLog } from "../models/ConsumptionLog.js";
import { PharmacyBill } from "../models/PharmacyBill.js";
import { PharmacyInventory } from "../models/PharmacyInventory.js";
import { PurchaseInvoiceMedicine } from "../models/PurchaseInvoiceMedicine.js";
import { Tenant } from "../models/Tenant.js";
import { VendorReturn } from "../models/VendorReturn.js";
import {
  buildCsvDocument,
  formatIstDate,
  formatIstDateTime,
  parseWeeklyDateRange,
} from "../utils/csv-export.js";

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function fmtMoney(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  return round2(n).toFixed(2);
}

function convertPacksToBaseUnits(
  packQty: number,
  unit: string,
  unitsPerStrip: number
): number {
  const ups = Math.max(1, Number(unitsPerStrip) || 1);
  if (["Strip", "Capsules", "Tablets"].includes(unit) && ups > 1) {
    return Math.round(packQty * ups);
  }
  return Math.round(packQty);
}

interface ExportScopeOptions {
  tenantId: string;
  branchId?: string | null;
  weekStart?: unknown;
  weekEnd?: unknown;
}

function assertValidExportIds(
  tenantId: string,
  branchId?: string | null
): { tenantObjId: Types.ObjectId; branchObjId: Types.ObjectId } {
  if (!tenantId || !Types.ObjectId.isValid(tenantId)) {
    throw new HttpError(400, "A valid tenantId is required.");
  }
  if (!branchId || !Types.ObjectId.isValid(branchId)) {
    throw new HttpError(
      400,
      "A valid branchId is required to export a branch report."
    );
  }
  return {
    tenantObjId: new Types.ObjectId(tenantId),
    branchObjId: new Types.ObjectId(branchId),
  };
}

async function resolveExportBranch(
  tenantId: string,
  branchId?: string | null
) {
  const { tenantObjId, branchObjId } = assertValidExportIds(tenantId, branchId);
  const [tenant, branch] = await Promise.all([
    Tenant.findById(tenantObjId).select("slug name").lean(),
    Branch.findOne({
      _id: branchObjId,
      tenantId: tenantObjId,
    }).lean(),
  ]);

  if (!tenant) {
    throw new HttpError(404, "Tenant not found.");
  }

  if (!branch) {
    throw new HttpError(404, "Branch not found for this tenant.");
  }

  const branchCodeSlug =
    branch.code.trim().replace(/[^a-zA-Z0-9_-]+/g, "-") || "BRANCH";

  return {
    tenant,
    branch,
    branchMap: new Map([[branch._id.toString(), branch]]),
    scope: {
      tenantId: tenantObjId,
      branchId: branch._id as Types.ObjectId,
    },
    branchCodeSlug,
  };
}

const WEEKLY_INVENTORY_HEADERS = [
  "Reporting Week",
  "Pharmacy / Outlet Name",
  "Outlet Code",
  "Pharmacy Registration No.",
  "DL 20 / 20B",
  "DL 21 / 21B",
  "GSTIN",
  "Medicine Brand Name",
  "Generic / Salt Composition",
  "Manufacturer",
  "Category / Schedule",
  "HSN Code",
  "Batch No.",
  "Expiry Date",
  "Pack / Units Per Strip",
  "Received Qty (Week)",
  "Sold Qty (Week)",
  "Returned / Consumed Qty (Week)",
  "Current Available Stock (Units)",
  "PTR (Price to Retailer)",
  "PTC (Price to Consumer)",
  "MRP",
  "GST %",
  "Stock Valuation (PTR)",
  "Stock Status",
];

export async function generateWeeklyInventoryCsv(
  options: ExportScopeOptions
): Promise<{ filename: string; csv: string }> {
  assertValidExportIds(options.tenantId, options.branchId);
  const window = parseWeeklyDateRange(options.weekStart, options.weekEnd);
  await connectDB();

  const { branchMap, scope, branchCodeSlug } = await resolveExportBranch(
    options.tenantId,
    options.branchId
  );

  const now = new Date();
  const in90Days = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);
  const weekRangeFilter = { $gte: window.startUtc, $lte: window.endUtc };

  const [items, receivedAgg, soldAgg, returnedAgg, consumedAgg] =
    await Promise.all([
      PharmacyInventory.find(scope)
        .sort({ branchId: 1, name: 1, batchNumber: 1 })
        .lean(),
      PurchaseInvoiceMedicine.aggregate<{
        _id: Types.ObjectId;
        rows: Array<{ totalQty: number; unit: string; unitsPerStrip: number }>;
      }>([
        {
          $match: {
            ...scope,
            status: "Imported",
            inventoryId: { $ne: null },
            createdAt: weekRangeFilter,
          },
        },
        {
          $group: {
            _id: "$inventoryId",
            rows: {
              $push: {
                totalQty: "$totalQty",
                unit: "$unit",
                unitsPerStrip: "$unitsPerStrip",
              },
            },
          },
        },
      ]),
      PharmacyBill.aggregate<{ _id: Types.ObjectId; soldUnits: number }>([
        { $match: { ...scope, createdAt: weekRangeFilter } },
        { $unwind: "$items" },
        {
          $group: {
            _id: "$items.inventoryId",
            soldUnits: { $sum: "$items.deductedStockUnits" },
          },
        },
      ]),
      VendorReturn.aggregate<{ _id: Types.ObjectId; returnedUnits: number }>([
        { $match: { ...scope, createdAt: weekRangeFilter } },
        { $unwind: "$items" },
        {
          $group: {
            _id: "$items.inventoryId",
            returnedUnits: { $sum: "$items.deductedStockUnits" },
          },
        },
      ]),
      ConsumptionLog.aggregate<{ _id: Types.ObjectId; consumedUnits: number }>([
        { $match: { ...scope, createdAt: weekRangeFilter } },
        {
          $group: {
            _id: "$inventoryId",
            consumedUnits: { $sum: "$quantity" },
          },
        },
      ]),
    ]);

  const receivedMap = new Map<string, number>();
  for (const entry of receivedAgg) {
    if (!entry._id) continue;
    let totalUnits = 0;
    for (const row of entry.rows) {
      totalUnits += convertPacksToBaseUnits(
        Number(row.totalQty) || 0,
        row.unit || "Tablets",
        Number(row.unitsPerStrip) || 1
      );
    }
    receivedMap.set(entry._id.toString(), totalUnits);
  }

  const soldMap = new Map(
    soldAgg.filter((s) => s._id).map((s) => [s._id.toString(), s.soldUnits])
  );
  const returnedMap = new Map(
    returnedAgg
      .filter((r) => r._id)
      .map((r) => [r._id.toString(), r.returnedUnits])
  );
  const consumedMap = new Map(
    consumedAgg
      .filter((c) => c._id)
      .map((c) => [c._id.toString(), c.consumedUnits])
  );

  const rows: Array<Array<unknown>> = items.map((item) => {
    const invId = item._id.toString();
    const branch = branchMap.get(item.branchId.toString());

    const soldQty = soldMap.get(invId) ?? 0;
    const returnedAndConsumedQty =
      (returnedMap.get(invId) ?? 0) + (consumedMap.get(invId) ?? 0);

    let receivedQty = receivedMap.get(invId) ?? 0;
    if (
      receivedQty === 0 &&
      !item.purchaseInvoiceId &&
      item.createdAt >= window.startUtc &&
      item.createdAt <= window.endUtc
    ) {
      const manualPacks =
        (Number(item.purchaseQty) || 0) + (Number(item.freeQty) || 0);
      if (manualPacks > 0) {
        receivedQty = convertPacksToBaseUnits(
          manualPacks,
          item.unit || "Tablets",
          Number(item.unitsPerStrip) || 1
        );
      } else {
        receivedQty = Math.max(
          0,
          (Number(item.stock) || 0) + soldQty + returnedAndConsumedQty
        );
      }
    }

    const ups = Math.max(1, Number(item.unitsPerStrip) || 1);
    const currentStock = Number(item.stock) || 0;

    const ptrVal =
      item.ptr !== null && item.ptr !== undefined
        ? Number(item.ptr)
        : Number(item.buyingPrice) > 0
          ? Number(item.buyingPrice)
          : null;

    const mrpVal =
      Number(item.sellingPrice) > 0
        ? Number(item.sellingPrice)
        : item.ptc !== null && item.ptc !== undefined
          ? Number(item.ptc)
          : null;

    const ptcVal =
      item.ptc !== null && item.ptc !== undefined ? Number(item.ptc) : mrpVal;

    const gstPct = round2(
      (Number(item.cgstPercent) || 0) + (Number(item.sgstPercent) || 0)
    );

    const stockValuationPtr =
      ptrVal !== null ? round2(currentStock * (ptrVal / ups)) : null;

    let stockStatus = "IN_STOCK";
    if (currentStock <= 0) {
      stockStatus = "OUT_OF_STOCK";
    } else if (item.expiryDate && item.expiryDate <= now) {
      stockStatus = "EXPIRED";
    } else if (item.expiryDate && item.expiryDate <= in90Days) {
      stockStatus = "EXPIRING_SOON";
    } else if (currentStock <= (Number(item.minStockAlertLevel) ?? 50)) {
      stockStatus = "LOW_STOCK";
    }

    const packInfo = item.packSize
      ? `${item.packSize} (${ups} ${item.unit || "Units"})`
      : `${ups} ${item.unit || "Units"}`;

    const categoryOrSchedule =
      item.scheduleCategory &&
      item.scheduleCategory !== "General" &&
      item.category &&
      item.category !== item.scheduleCategory
        ? `${item.category} / ${item.scheduleCategory}`
        : item.scheduleCategory || item.category || "";

    return [
      window.label,
      branch?.name || "",
      branch?.code || "",
      branch?.pharmacyRegistrationNumber || "",
      branch?.drugLicense20B || "",
      branch?.drugLicense21B || "",
      branch?.gstin || "",
      item.name,
      item.genericName || item.salt || "",
      item.manufacturer || "",
      categoryOrSchedule,
      item.hsnCode || "",
      item.batchNumber || "",
      formatIstDate(item.expiryDate),
      packInfo,
      receivedQty,
      soldQty,
      returnedAndConsumedQty,
      currentStock,
      fmtMoney(ptrVal),
      fmtMoney(ptcVal),
      fmtMoney(mrpVal),
      gstPct,
      fmtMoney(stockValuationPtr),
      stockStatus,
    ];
  });

  const csv = buildCsvDocument(WEEKLY_INVENTORY_HEADERS, rows);
  const filename = `weekly-inventory-${branchCodeSlug}-${window.weekStartStr}-to-${window.weekEndStr}.csv`;
  return { filename, csv };
}

const WEEKLY_BILLING_HEADERS = [
  "Reporting Week",
  "Bill No.",
  "Bill Date & Time (IST)",
  "Pharmacy / Outlet Name",
  "Outlet Code",
  "Pharmacy Registration No.",
  "DL 20 / 20B",
  "DL 21 / 21B",
  "GSTIN",
  "Patient Name",
  "Patient Phone",
  "Prescribing Doctor Name",
  "Medicine Brand Name",
  "Generic / Salt Composition",
  "Batch No.",
  "Expiry Date",
  "HSN Code",
  "Quantity Dispensed (Units)",
  "PTR (Price to Retailer)",
  "PTC / Selling Rate",
  "MRP",
  "Discount %",
  "Taxable Amount",
  "GST %",
  "GST Amount",
  "Line Total",
  "Bill Grand Total",
  "Payment Mode",
];

export async function generateWeeklyBillingCsv(
  options: ExportScopeOptions
): Promise<{ filename: string; csv: string }> {
  assertValidExportIds(options.tenantId, options.branchId);
  const window = parseWeeklyDateRange(options.weekStart, options.weekEnd);
  await connectDB();

  const { branchMap, scope, branchCodeSlug } = await resolveExportBranch(
    options.tenantId,
    options.branchId
  );

  const bills = await PharmacyBill.find({
    ...scope,
    createdAt: { $gte: window.startUtc, $lte: window.endUtc },
  })
    .sort({ createdAt: -1 })
    .lean();

  const invIds = Array.from(
    new Set(
      bills
        .flatMap((b) =>
          (b.items || []).map((it) => it.inventoryId?.toString())
        )
        .filter((id): id is string => Boolean(id && Types.ObjectId.isValid(id)))
    )
  );

  const invDocs =
    invIds.length > 0
      ? await PharmacyInventory.find({
          _id: { $in: invIds.map((id) => new Types.ObjectId(id)) },
          tenantId: new Types.ObjectId(options.tenantId),
        })
          .select("_id genericName salt ptr ptc buyingPrice sellingPrice unitsPerStrip")
          .lean()
      : [];

  const invMap = new Map(invDocs.map((d) => [d._id.toString(), d]));

  const rows: Array<Array<unknown>> = [];

  for (const bill of bills) {
    const branch = branchMap.get(bill.branchId.toString());
    const outletName = branch?.name || bill.branchSnapshot?.name || "";
    const outletCode = branch?.code || bill.branchSnapshot?.code || "";
    const regNo =
      branch?.pharmacyRegistrationNumber ||
      bill.branchSnapshot?.pharmacyRegistrationNumber ||
      "";
    const dl20 =
      branch?.drugLicense20B || bill.branchSnapshot?.drugLicense20B || "";
    const dl21 =
      branch?.drugLicense21B ||
      bill.branchSnapshot?.drugLicense21B ||
      bill.branchSnapshot?.dlNumber ||
      "";
    const gstin = branch?.gstin || bill.branchSnapshot?.gstin || "";

    for (const item of bill.items || []) {
      const inv = item.inventoryId
        ? invMap.get(item.inventoryId.toString())
        : undefined;

      const ups = Math.max(
        1,
        Number(item.unitsPerStrip) || Number(inv?.unitsPerStrip) || 1
      );
      const isPack = item.billingUnit === "PACK" && ups > 1;
      const qtyDispensedUnits = Number(item.deductedStockUnits) || item.qty;

      // Normalize rates cleanly per dispensed unit
      let ptrPerUnit: number | null = null;
      if (item.ptr !== null && item.ptr !== undefined) {
        ptrPerUnit = Number(item.ptr);
      } else if (Number(item.buyingRate) > 0) {
        ptrPerUnit = isPack
          ? round2(Number(item.buyingRate) / ups)
          : round2(Number(item.buyingRate));
      } else if (inv) {
        const packPtr =
          inv.ptr !== null && inv.ptr !== undefined
            ? Number(inv.ptr)
            : Number(inv.buyingPrice) > 0
              ? Number(inv.buyingPrice)
              : null;
        ptrPerUnit = packPtr !== null ? round2(packPtr / ups) : null;
      }

      const ptcPerUnit =
        item.ptc !== null && item.ptc !== undefined
          ? Number(item.ptc)
          : isPack
            ? round2((Number(item.unitRate) || 0) / ups)
            : round2(Number(item.unitRate) || 0);

      let mrpPerUnit: number | null = null;
      if (item.mrp !== null && item.mrp !== undefined) {
        mrpPerUnit = Number(item.mrp);
      } else if (inv && Number(inv.sellingPrice) > 0) {
        mrpPerUnit = round2(Number(inv.sellingPrice) / ups);
      } else {
        mrpPerUnit = ptcPerUnit;
      }

      const gstAmount = round2(
        (Number(item.cgstAmount) || 0) + (Number(item.sgstAmount) || 0)
      );

      rows.push([
        window.label,
        bill.billNo,
        formatIstDateTime(bill.createdAt),
        outletName,
        outletCode,
        regNo,
        dl20,
        dl21,
        gstin,
        bill.patientName || "",
        bill.patientPhone || "",
        bill.doctorName || "",
        item.medicineName,
        item.genericName || item.salt || inv?.genericName || inv?.salt || "",
        item.batchNumber || "",
        formatIstDate(item.expiryDate),
        item.hsnCode || "",
        qtyDispensedUnits,
        fmtMoney(ptrPerUnit),
        fmtMoney(ptcPerUnit),
        fmtMoney(mrpPerUnit),
        round2(Number(bill.discountPercent) || 0),
        fmtMoney(Number(item.taxableAmount) || 0),
        round2(Number(item.gstPercent) || 0),
        fmtMoney(gstAmount),
        fmtMoney(Number(item.lineTotal) || 0),
        fmtMoney(Number(bill.grandTotal) || 0),
        bill.paymentMode,
      ]);
    }
  }

  const csv = buildCsvDocument(WEEKLY_BILLING_HEADERS, rows);
  const filename = `weekly-billing-${branchCodeSlug}-${window.weekStartStr}-to-${window.weekEndStr}.csv`;
  return { filename, csv };
}
