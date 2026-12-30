import type { Request, Response } from "express";
import { Types } from "mongoose";
import { connectDB } from "../config/db.js";
import { HttpError } from "../middleware/error.middleware.js";
import { Branch } from "../models/Branch.js";
import { PharmacyBill } from "../models/PharmacyBill.js";
import { PharmacyInventory } from "../models/PharmacyInventory.js";
import { PurchaseInvoice } from "../models/PurchaseInvoice.js";
import {
  generateWeeklyBillingCsv,
  generateWeeklyInventoryCsv,
} from "../services/fsda-export.service.js";
import { requireHqTenantIds } from "../utils/hq-helpers.js";
import { getIstStartOfDay } from "./pharmacy.controller.js";

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function escapeRegExp(val: string): string {
  return val.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function resolveOptionalBranchFilter(
  tenantId: string,
  branchIdParam: unknown
): Record<string, unknown> {
  const filter: Record<string, unknown> = {
    tenantId: new Types.ObjectId(tenantId),
  };
  if (
    typeof branchIdParam === "string" &&
    branchIdParam.trim() &&
    branchIdParam.trim().toUpperCase() !== "ALL"
  ) {
    if (!Types.ObjectId.isValid(branchIdParam.trim())) {
      throw new HttpError(400, "Invalid outlet branchId filter.");
    }
    filter.branchId = new Types.ObjectId(branchIdParam.trim());
  }
  return filter;
}

async function getBranchLookupMap(tenantId: string) {
  const branches = await Branch.find({
    tenantId: new Types.ObjectId(tenantId),
  })
    .select("_id name code isMainBranch status")
    .lean();
  const map = new Map(
    branches.map((b) => [
      b._id.toString(),
      {
        id: b._id.toString(),
        name: b.name,
        code: b.code,
        isMainBranch: b.isMainBranch,
        status: b.status,
      },
    ])
  );
  return { branches, map };
}

// MASTER TENANT NETWORK OVERSIGHT (ALL OUTLETS / PER-OUTLET FILTERABLE)

export async function getOversightSummary(req: Request, res: Response) {
  const { tenantId } = requireHqTenantIds(req);
  await connectDB();

  const scope = resolveOptionalBranchFilter(tenantId, req.query.branchId);
  const istTodayStart = getIstStartOfDay();
  const now = new Date();
  const in90Days = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);

  const [
    { branches, map },
    billsAgg,
    todayAgg,
    invAgg,
    purchaseAgg,
  ] = await Promise.all([
    getBranchLookupMap(tenantId),
    PharmacyBill.aggregate<{
      _id: Types.ObjectId;
      billCount: number;
      totalSales: number;
      totalCogs: number;
    }>([
      { $match: scope },
      {
        $group: {
          _id: "$branchId",
          billCount: { $sum: 1 },
          totalSales: { $sum: "$grandTotal" },
          totalCogs: { $sum: "$cogsTotal" },
        },
      },
    ]),
    PharmacyBill.aggregate<{
      _id: Types.ObjectId;
      todayBills: number;
      todaySales: number;
    }>([
      { $match: { ...scope, createdAt: { $gte: istTodayStart } } },
      {
        $group: {
          _id: "$branchId",
          todayBills: { $sum: 1 },
          todaySales: { $sum: "$grandTotal" },
        },
      },
    ]),
    PharmacyInventory.aggregate<{
      _id: Types.ObjectId;
      totalItems: number;
      totalUnits: number;
      lowStock: number;
      expiredCount: number;
      expiringSoon: number;
    }>([
      { $match: scope },
      {
        $group: {
          _id: "$branchId",
          totalItems: { $sum: 1 },
          totalUnits: { $sum: "$stock" },
          lowStock: {
            $sum: {
              $cond: [
                { $in: ["$status", ["Low Stock", "Out of Stock"]] },
                1,
                0,
              ],
            },
          },
          expiredCount: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $gt: ["$stock", 0] },
                    { $ne: ["$expiryDate", null] },
                    { $lte: ["$expiryDate", now] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          expiringSoon: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $gt: ["$stock", 0] },
                    { $gt: ["$expiryDate", now] },
                    { $lte: ["$expiryDate", in90Days] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
    ]),
    PurchaseInvoice.aggregate<{
      _id: Types.ObjectId;
      invoiceCount: number;
      totalPurchases: number;
    }>([
      { $match: scope },
      {
        $group: {
          _id: "$branchId",
          invoiceCount: { $sum: 1 },
          totalPurchases: { $sum: "$grandTotal" },
        },
      },
    ]),
  ]);

  const billByBr = new Map(billsAgg.map((b) => [String(b._id), b]));
  const todayByBr = new Map(todayAgg.map((b) => [String(b._id), b]));
  const invByBr = new Map(invAgg.map((i) => [String(i._id), i]));
  const purByBr = new Map(purchaseAgg.map((p) => [String(p._id), p]));

  const targetBranchIds = scope.branchId
    ? [String(scope.branchId)]
    : branches.map((b) => b._id.toString());

  let networkTodaySales = 0;
  let networkTotalSales = 0;
  let networkCogs = 0;
  let networkTotalBills = 0;
  let networkTotalInventory = 0;
  let networkLowStock = 0;
  let networkExpiringSoon = 0;
  let networkExpired = 0;
  let networkPurchaseTotal = 0;

  const outletSummaries = targetBranchIds.map((id) => {
    const br = map.get(id);
    const b = billByBr.get(id);
    const t = todayByBr.get(id);
    const inv = invByBr.get(id);
    const pur = purByBr.get(id);

    const sales = round2(b?.totalSales ?? 0);
    const cogs = round2(b?.totalCogs ?? 0);
    const todaySales = round2(t?.todaySales ?? 0);
    const purTotal = round2(pur?.totalPurchases ?? 0);

    networkTodaySales = round2(networkTodaySales + todaySales);
    networkTotalSales = round2(networkTotalSales + sales);
    networkCogs = round2(networkCogs + cogs);
    networkTotalBills += b?.billCount ?? 0;
    networkTotalInventory += inv?.totalItems ?? 0;
    networkLowStock += inv?.lowStock ?? 0;
    networkExpiringSoon += inv?.expiringSoon ?? 0;
    networkExpired += inv?.expiredCount ?? 0;
    networkPurchaseTotal = round2(networkPurchaseTotal + purTotal);

    return {
      branchId: id,
      name: br?.name ?? "Outlet",
      code: br?.code ?? "",
      isMainBranch: Boolean(br?.isMainBranch),
      status: br?.status ?? "ACTIVE",
      todayBills: t?.todayBills ?? 0,
      todaySales,
      billCount: b?.billCount ?? 0,
      totalSales: sales,
      grossProfit: round2(sales - cogs),
      inventoryItems: inv?.totalItems ?? 0,
      totalStockUnits: inv?.totalUnits ?? 0,
      lowStockCount: inv?.lowStock ?? 0,
      expiredCount: inv?.expiredCount ?? 0,
      expiringSoonCount: inv?.expiringSoon ?? 0,
      purchaseInvoiceCount: pur?.invoiceCount ?? 0,
      purchaseTotal: purTotal,
    };
  });

  res.json({
    ok: true,
    branches: branches.map((b) => ({
      id: b._id.toString(),
      name: b.name,
      code: b.code,
      isMainBranch: b.isMainBranch,
      status: b.status,
    })),
    totals: {
      totalOutlets: branches.length,
      networkTodaySales,
      networkTotalSales,
      networkGrossProfit: round2(networkTotalSales - networkCogs),
      networkTotalBills,
      networkTotalInventory,
      networkLowStock,
      networkExpiringSoon,
      networkExpired,
      networkPurchaseTotal,
    },
    outlets: outletSummaries,
  });
}

export async function getOversightCollections(req: Request, res: Response) {
  const { tenantId } = requireHqTenantIds(req);
  await connectDB();

  const scope = resolveOptionalBranchFilter(tenantId, req.query.branchId);
  let start = getIstStartOfDay();
  let end = new Date();
  end.setHours(23, 59, 59, 999);

  if (typeof req.query.startDate === "string" && req.query.startDate) {
    const d = new Date(req.query.startDate);
    if (!Number.isNaN(d.getTime())) {
      d.setHours(0, 0, 0, 0);
      start = d;
    }
  }
  if (typeof req.query.endDate === "string" && req.query.endDate) {
    const d = new Date(req.query.endDate);
    if (!Number.isNaN(d.getTime())) {
      d.setHours(23, 59, 59, 999);
      end = d;
    }
  }

  scope.createdAt = { $gte: start, $lte: end };

  const [{ map }, bills] = await Promise.all([
    getBranchLookupMap(tenantId),
    PharmacyBill.find(scope).sort({ createdAt: -1 }).lean(),
  ]);

  let totalGrossSales = 0;
  let cashAmount = 0;
  let upiAmount = 0;
  let cardAmount = 0;
  let onlineAmount = 0;
  let cogs = 0;

  const byBranch = new Map<
    string,
    { branchId: string; branchName: string; branchCode: string; bills: number; sales: number; profit: number }
  >();
  const topItemMap = new Map<
    string,
    { medicineName: string; quantity: number; totalRevenue: number }
  >();

  for (const bill of bills) {
    const amt = Number(bill.grandTotal) || 0;
    const cost = Number(bill.cogsTotal) || 0;
    totalGrossSales = round2(totalGrossSales + amt);
    cogs = round2(cogs + cost);

    if (bill.paymentMode === "CASH") cashAmount = round2(cashAmount + amt);
    else if (bill.paymentMode === "UPI") upiAmount = round2(upiAmount + amt);
    else if (bill.paymentMode === "CARD") cardAmount = round2(cardAmount + amt);
    else onlineAmount = round2(onlineAmount + amt);

    const bId = bill.branchId.toString();
    const brInfo = map.get(bId);
    const prevBr = byBranch.get(bId) ?? {
      branchId: bId,
      branchName: brInfo?.name ?? "Outlet",
      branchCode: brInfo?.code ?? "",
      bills: 0,
      sales: 0,
      profit: 0,
    };
    prevBr.bills += 1;
    prevBr.sales = round2(prevBr.sales + amt);
    prevBr.profit = round2(prevBr.profit + (amt - cost));
    byBranch.set(bId, prevBr);

    for (const item of bill.items || []) {
      const prevIt = topItemMap.get(item.medicineName) ?? {
        medicineName: item.medicineName,
        quantity: 0,
        totalRevenue: 0,
      };
      prevIt.quantity += Number(item.qty) || 0;
      prevIt.totalRevenue = round2(
        prevIt.totalRevenue + (Number(item.lineTotal) || 0)
      );
      topItemMap.set(item.medicineName, prevIt);
    }
  }

  res.json({
    ok: true,
    summary: {
      totalGrossSales,
      netCollection: totalGrossSales,
      cashAmount,
      upiAmount,
      cardAmount,
      onlineAmount,
      cogs,
      grossProfit: round2(totalGrossSales - cogs),
      billCount: bills.length,
    },
    branchBreakdown: Array.from(byBranch.values()).sort(
      (a, b) => b.sales - a.sales
    ),
    topSellingItems: Array.from(topItemMap.values())
      .sort((a, b) => b.quantity - a.quantity || b.totalRevenue - a.totalRevenue)
      .slice(0, 10),
    recentTransactions: bills.slice(0, 25).map((b) => {
      const br = map.get(b.branchId.toString());
      return {
        id: b._id.toString(),
        billNo: b.billNo,
        branchName: br?.name ?? "Outlet",
        branchCode: br?.code ?? "",
        patientName: b.patientName,
        paymentMode: b.paymentMode,
        amount: b.grandTotal,
        createdAt: b.createdAt,
      };
    }),
  });
}

export async function getOversightInventory(req: Request, res: Response) {
  const { tenantId } = requireHqTenantIds(req);
  await connectDB();

  const scope = resolveOptionalBranchFilter(tenantId, req.query.branchId);
  const search =
    typeof req.query.search === "string" ? req.query.search.trim() : "";
  if (search) {
    const rx = new RegExp(escapeRegExp(search), "i");
    scope.$or = [
      { name: rx },
      { salt: rx },
      { batchNumber: rx },
      { vendorName: rx },
    ];
  }

  const expiryFilter =
    typeof req.query.expiryFilter === "string"
      ? req.query.expiryFilter.trim().toLowerCase()
      : "all";
  const now = new Date();
  const in90Days = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);

  if (expiryFilter === "expired") {
    scope.expiryDate = { $ne: null, $lte: now };
  } else if (expiryFilter === "expiring") {
    scope.expiryDate = { $gt: now, $lte: in90Days };
  } else if (expiryFilter === "low") {
    scope.status = { $in: ["Low Stock", "Out of Stock"] };
  }

  const [{ map }, items] = await Promise.all([
    getBranchLookupMap(tenantId),
    PharmacyInventory.find(scope).sort({ updatedAt: -1 }).limit(300).lean(),
  ]);

  res.json({
    ok: true,
    items: items.map((item) => {
      const br = map.get(item.branchId.toString());
      return {
        ...item,
        id: item._id.toString(),
        branchName: br?.name ?? "Outlet",
        branchCode: br?.code ?? "",
      };
    }),
  });
}

export async function getOversightBills(req: Request, res: Response) {
  const { tenantId } = requireHqTenantIds(req);
  await connectDB();

  const scope = resolveOptionalBranchFilter(tenantId, req.query.branchId);
  const search =
    typeof req.query.search === "string" ? req.query.search.trim() : "";
  if (search) {
    const rx = new RegExp(escapeRegExp(search), "i");
    scope.$or = [
      { billNo: rx },
      { patientName: rx },
      { patientPhone: rx },
      { doctorName: rx },
    ];
  }

  const [{ map }, bills] = await Promise.all([
    getBranchLookupMap(tenantId),
    PharmacyBill.find(scope).sort({ createdAt: -1 }).limit(150).lean(),
  ]);

  res.json({
    ok: true,
    bills: bills.map((b) => {
      const br = map.get(b.branchId.toString());
      return {
        id: b._id.toString(),
        billNo: b.billNo,
        branchName: br?.name ?? "Outlet",
        branchCode: br?.code ?? "",
        patientName: b.patientName,
        patientPhone: b.patientPhone,
        doctorName: b.doctorName,
        items: b.items,
        subtotal: b.subtotal,
        discountPercent: b.discountPercent,
        discountAmount: b.discountAmount,
        taxableAmount: b.taxableAmount,
        cgstAmount: b.cgstAmount,
        sgstAmount: b.sgstAmount,
        grandTotal: b.grandTotal,
        paymentMode: b.paymentMode,
        branchSnapshot: b.branchSnapshot,
        createdByName: b.createdByName,
        createdAt: b.createdAt,
      };
    }),
  });
}

export async function getOversightPurchaseInvoices(req: Request, res: Response) {
  const { tenantId } = requireHqTenantIds(req);
  await connectDB();

  const scope = resolveOptionalBranchFilter(tenantId, req.query.branchId);

  const [{ map }, invoices] = await Promise.all([
    getBranchLookupMap(tenantId),
    PurchaseInvoice.find(scope).sort({ createdAt: -1 }).limit(150).lean(),
  ]);

  res.json({
    ok: true,
    invoices: invoices.map((inv) => {
      const br = map.get(inv.branchId.toString());
      return {
        ...inv,
        id: inv._id.toString(),
        branchName: br?.name ?? "Outlet",
        branchCode: br?.code ?? "",
      };
    }),
  });
}

function requireSingleBranchIdParam(branchIdParam: unknown): string {
  if (typeof branchIdParam !== "string") {
    throw new HttpError(
      400,
      "A specific branchId query parameter is required for oversight export."
    );
  }
  const trimmed = branchIdParam.trim();
  if (!trimmed || trimmed.toUpperCase() === "ALL" || !Types.ObjectId.isValid(trimmed)) {
    throw new HttpError(
      400,
      "Invalid or missing branchId. Select a specific branch to export."
    );
  }
  return trimmed;
}

export async function exportMasterOversightWeeklyInventory(
  req: Request,
  res: Response
) {
  const { tenantId } = requireHqTenantIds(req);
  const branchId = requireSingleBranchIdParam(req.query.branchId);
  const { filename, csv } = await generateWeeklyInventoryCsv({
    tenantId,
    branchId,
    weekStart: req.query.weekStart,
    weekEnd: req.query.weekEnd,
  });

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(csv);
}

export async function exportMasterOversightWeeklyBilling(
  req: Request,
  res: Response
) {
  const { tenantId } = requireHqTenantIds(req);
  const branchId = requireSingleBranchIdParam(req.query.branchId);
  const { filename, csv } = await generateWeeklyBillingCsv({
    tenantId,
    branchId,
    weekStart: req.query.weekStart,
    weekEnd: req.query.weekEnd,
  });

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(csv);
}
