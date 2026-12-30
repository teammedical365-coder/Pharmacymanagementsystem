import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import mongoose, { Types } from "mongoose";
import { z } from "zod";
import { connectDB } from "../config/db.js";
import { HttpError } from "../middleware/error.middleware.js";
import { Branch } from "../models/Branch.js";
import {
  CONSUMPTION_REASONS,
  ConsumptionLog,
} from "../models/ConsumptionLog.js";
import {
  PharmacyBill,
  BILL_PAYMENT_MODES,
  type IPharmacyBillItem,
} from "../models/PharmacyBill.js";
import {
  PharmacyInventory,
  computeInventoryStatus,
} from "../models/PharmacyInventory.js";
import { PurchaseInvoice } from "../models/PurchaseInvoice.js";
import { PurchaseInvoiceMedicine } from "../models/PurchaseInvoiceMedicine.js";
import { Tenant } from "../models/Tenant.js";
import { Vendor } from "../models/Vendor.js";
import { VendorReturn } from "../models/VendorReturn.js";
import {
  generateWeeklyBillingCsv,
  generateWeeklyInventoryCsv,
} from "../services/fsda-export.service.js";
import {
  ImageKitServiceError,
  buildSignedPdfUrl,
  deleteImageKitFile,
  isImageKitConfigured,
  uploadPurchaseInvoicePdf as uploadPdfToImageKit,
  type ImageKitUploadResult,
} from "../services/imagekit.service.js";
import {
  processInvoiceDocument,
  validateInvoicePdfUpload,
} from "../services/invoice-extractor.service.js";
import { generateNextDocNumber } from "../utils/counter.js";
import {
  extractDuplicateField,
  requireBranchOperationIds,
  writeBranchAuditLog,
} from "../utils/hq-helpers.js";
import {
  InvoiceParseError,
  validatePdfBuffer,
} from "../utils/invoice-parser.js";

const MAX_INVOICE_BYTES = 10 * 1024 * 1024;
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function escapeRegExp(val: string): string {
  return val.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sanitizeVendorName(raw: unknown): string {
  const val = String(raw || "").trim();
  if (!val) return "";
  if (/https?:\/\/|www\./i.test(val)) return "";
  return val;
}

export function getIstStartOfDay(date = new Date()): Date {
  const istOffsetMs = 330 * 60 * 1000;
  const istTime = new Date(date.getTime() + istOffsetMs);
  istTime.setUTCHours(0, 0, 0, 0);
  return new Date(istTime.getTime() - istOffsetMs);
}

function getUploadsRootDir(): string {
  return path.resolve(process.cwd(), "uploads", "invoices");
}

function cleanupUploadedFile(filePath?: string): void {
  if (filePath && fs.existsSync(filePath)) {
    try {
      fs.unlinkSync(filePath);
    } catch {
      // ignore cleanup failure
    }
  }
}

const invoiceStorage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const tenantId =
      req.access?.tenant?.id ?? req.sessionUser?.tenantId ?? "shared";
    const safeFolder = String(tenantId).replace(/[^a-zA-Z0-9_-]/g, "");
    const targetDir = path.join(getUploadsRootDir(), safeFolder);
    fs.mkdirSync(targetDir, { recursive: true });
    cb(null, targetDir);
  },
  filename: (_req, file, cb) => {
    const safeBase = file.originalname
      .replace(/\.pdf$/i, "")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 40);
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
    cb(null, `${unique}-${safeBase || "invoice"}.pdf`);
  },
});

const invoiceUpload = multer({
  storage: invoiceStorage,
  limits: { fileSize: MAX_INVOICE_BYTES },
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype || "")
      .toLowerCase()
      .split(";")[0]
      .trim();
    const ext = path.extname(file.originalname || "").toLowerCase();
    const isPdfMime = mime === "application/pdf";
    const hasValidExt = ext === "" || ext === ".pdf";
    if (!isPdfMime || !hasValidExt) {
      cb(
        new InvoiceParseError(
          "INVALID_FILE_TYPE",
          "Only PDF files (application/pdf) are supported for smart invoice import."
        )
      );
      return;
    }
    cb(null, true);
  },
});

export function handleInvoiceUploadMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  invoiceUpload.single("invoicePdf")(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        res.status(400).json({
          ok: false,
          code: "FILE_TOO_LARGE",
          message: "PDF exceeds the 10MB upload limit.",
        });
        return;
      }
      res.status(400).json({
        ok: false,
        code: err.code || "UPLOAD_ERROR",
        message: err.message,
      });
      return;
    }
    if (err instanceof InvoiceParseError) {
      res.status(400).json({
        ok: false,
        code: err.code,
        message: err.message,
      });
      return;
    }
    const msg = err instanceof Error ? err.message : "File upload failed.";
    res.status(400).json({ ok: false, code: "UPLOAD_ERROR", message: msg });
  });
}

// 1. DASHBOARD SUMMARY & BILLING SETTINGS

export async function getPharmacyDashboardSummary(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  await connectDB();

  const tenantObjId = new Types.ObjectId(tenantId);
  const branchObjId = new Types.ObjectId(branchId);
  const scope = { tenantId: tenantObjId, branchId: branchObjId };

  const istTodayStart = getIstStartOfDay();
  const now = new Date();
  const in90Days = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);

  const [
    branchDoc,
    tenantDoc,
    todayAgg,
    overallAgg,
    inventoryCount,
    lowStockCount,
    outOfStockCount,
    expiredCount,
    expiringSoonCount,
    totalVendors,
    pendingInvoicesCount,
    recentBills,
  ] = await Promise.all([
    Branch.findOne({ _id: branchObjId, tenantId: tenantObjId }).lean(),
    Tenant.findById(tenantObjId).lean(),
    PharmacyBill.aggregate<{ count: number; total: number }>([
      { $match: { ...scope, createdAt: { $gte: istTodayStart } } },
      { $group: { _id: null, count: { $sum: 1 }, total: { $sum: "$grandTotal" } } },
    ]),
    PharmacyBill.aggregate<{ count: number; total: number }>([
      { $match: scope },
      { $group: { _id: null, count: { $sum: 1 }, total: { $sum: "$grandTotal" } } },
    ]),
    PharmacyInventory.countDocuments(scope),
    PharmacyInventory.countDocuments({ ...scope, status: "Low Stock" }),
    PharmacyInventory.countDocuments({ ...scope, status: "Out of Stock" }),
    PharmacyInventory.countDocuments({
      ...scope,
      stock: { $gt: 0 },
      expiryDate: { $ne: null, $lte: now },
    }),
    PharmacyInventory.countDocuments({
      ...scope,
      stock: { $gt: 0 },
      expiryDate: { $gt: now, $lte: in90Days },
    }),
    Vendor.countDocuments(scope),
    PurchaseInvoice.countDocuments({
      ...scope,
      status: { $in: ["Pending", "Partially Imported"] },
    }),
    PharmacyBill.find(scope).sort({ createdAt: -1 }).limit(20).lean(),
  ]);

  res.json({
    ok: true,
    summary: {
      todayBillsCount: todayAgg[0]?.count ?? 0,
      todaySalesTotal: round2(todayAgg[0]?.total ?? 0),
      overallBillsCount: overallAgg[0]?.count ?? 0,
      overallSalesTotal: round2(overallAgg[0]?.total ?? 0),
      totalInventoryItems: inventoryCount,
      lowStockCount,
      outOfStockCount,
      expiredCount,
      expiringSoonCount,
      totalVendors,
      pendingInvoicesCount,
    },
    branch: branchDoc
      ? {
          id: branchDoc._id.toString(),
          name: branchDoc.name,
          code: branchDoc.code,
          isMainBranch: branchDoc.isMainBranch,
          pharmacyRegistrationNumber: branchDoc.pharmacyRegistrationNumber || "",
          gstin: branchDoc.gstin || "",
          dlNumber: branchDoc.drugLicense21B || branchDoc.drugLicense20B || "",
          drugLicense20B: branchDoc.drugLicense20B || "",
          drugLicense21B: branchDoc.drugLicense21B || "",
          address: branchDoc.address || "",
          phone: branchDoc.phone || "",
        }
      : null,
    tenant: tenantDoc
      ? {
          id: tenantDoc._id.toString(),
          name: tenantDoc.name,
          slug: tenantDoc.slug,
          plan: tenantDoc.plan,
          branding: tenantDoc.branding,
        }
      : null,
    recentBills: recentBills.map((b) => ({
      id: b._id.toString(),
      billNo: b.billNo,
      patientName: b.patientName,
      patientPhone: b.patientPhone,
      doctorName: b.doctorName,
      prescriptionRef: b.prescriptionRef,
      items: b.items,
      discountPercent: b.discountPercent,
      discountAmount: b.discountAmount,
      subtotal: b.subtotal,
      taxableAmount: b.taxableAmount,
      cgstAmount: b.cgstAmount,
      sgstAmount: b.sgstAmount,
      grandTotal: b.grandTotal,
      paymentMode: b.paymentMode,
      branchSnapshot: b.branchSnapshot,
      createdByName: b.createdByName,
      createdAt: b.createdAt,
    })),
  });
}

const billingSettingsSchema = z.object({
  pharmacyRegistrationNumber: z.string().trim().max(80).optional(),
  gstin: z
    .string()
    .trim()
    .max(20)
    .optional()
    .refine((v) => !v || GSTIN_RE.test(v.toUpperCase()), {
      message: "Invalid 15-character Indian GSTIN format.",
    }),
  drugLicense20B: z.string().trim().max(80).optional(),
  drugLicense21B: z.string().trim().max(80).optional(),
  dlNumber: z.string().trim().max(80).optional(),
  address: z.string().trim().max(300).optional(),
  phone: z.string().trim().max(25).optional(),
});

export async function updateBillingSettings(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  const parsed = billingSettingsSchema.parse(req.body);
  await connectDB();

  const branch = await Branch.findOne({
    _id: new Types.ObjectId(branchId),
    tenantId: new Types.ObjectId(tenantId),
  });
  if (!branch) {
    throw new HttpError(404, "Branch not found.");
  }

  if (parsed.pharmacyRegistrationNumber !== undefined) {
    branch.pharmacyRegistrationNumber = parsed.pharmacyRegistrationNumber;
  }
  if (parsed.gstin !== undefined) {
    branch.gstin = parsed.gstin.toUpperCase();
    if (branch.gstin.length >= 2) {
      branch.stateCode = branch.gstin.slice(0, 2);
    }
  }
  if (parsed.drugLicense20B !== undefined) {
    branch.drugLicense20B = parsed.drugLicense20B.toUpperCase();
  }
  if (parsed.drugLicense21B !== undefined) {
    branch.drugLicense21B = parsed.drugLicense21B.toUpperCase();
  } else if (parsed.dlNumber !== undefined) {
    branch.drugLicense21B = parsed.dlNumber.toUpperCase();
  }
  if (parsed.address !== undefined) {
    branch.address = parsed.address;
  }
  if (parsed.phone !== undefined) {
    branch.phone = parsed.phone;
  }

  await branch.save();

  await writeBranchAuditLog({
    req,
    action: "BILLING_SETTINGS_UPDATED",
    entityType: "Branch",
    entityId: branch._id.toString(),
    metadata: {
      pharmacyRegistrationNumber: branch.pharmacyRegistrationNumber,
      gstin: branch.gstin,
      drugLicense20B: branch.drugLicense20B,
      drugLicense21B: branch.drugLicense21B,
    },
  });

  res.json({
    ok: true,
    branch: {
      id: branch._id.toString(),
      name: branch.name,
      code: branch.code,
      pharmacyRegistrationNumber: branch.pharmacyRegistrationNumber || "",
      gstin: branch.gstin,
      dlNumber: branch.drugLicense21B || branch.drugLicense20B || "",
      drugLicense20B: branch.drugLicense20B || "",
      drugLicense21B: branch.drugLicense21B || "",
      address: branch.address,
      phone: branch.phone,
    },
  });
}

// 2. WALK-IN PRESCRIPTION BILLING

export async function listPharmacyBills(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  await connectDB();

  const scope: Record<string, unknown> = {
    tenantId: new Types.ObjectId(tenantId),
    branchId: new Types.ObjectId(branchId),
  };

  const search =
    typeof req.query.search === "string" ? req.query.search.trim() : "";
  const paymentMode =
    typeof req.query.paymentMode === "string"
      ? req.query.paymentMode.trim().toUpperCase()
      : "";
  const startDate =
    typeof req.query.startDate === "string" ? req.query.startDate : "";
  const endDate =
    typeof req.query.endDate === "string" ? req.query.endDate : "";
  const limit = Math.min(
    200,
    Math.max(1, Number.parseInt(String(req.query.limit ?? "50"), 10) || 50)
  );

  if (search) {
    const rx = new RegExp(escapeRegExp(search), "i");
    scope.$or = [
      { billNo: rx },
      { patientName: rx },
      { patientPhone: rx },
      { doctorName: rx },
    ];
  }
  if (
    paymentMode === "CASH" ||
    paymentMode === "UPI" ||
    paymentMode === "CARD" ||
    paymentMode === "ONLINE"
  ) {
    scope.paymentMode = paymentMode;
  }
  if (startDate || endDate) {
    const dateRange: Record<string, Date> = {};
    if (startDate) {
      const s = new Date(startDate);
      if (!Number.isNaN(s.getTime())) {
        s.setHours(0, 0, 0, 0);
        dateRange.$gte = s;
      }
    }
    if (endDate) {
      const e = new Date(endDate);
      if (!Number.isNaN(e.getTime())) {
        e.setHours(23, 59, 59, 999);
        dateRange.$lte = e;
      }
    }
    if (Object.keys(dateRange).length > 0) {
      scope.createdAt = dateRange;
    }
  }

  const bills = await PharmacyBill.find(scope)
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  res.json({
    ok: true,
    bills: bills.map((b) => ({
      id: b._id.toString(),
      billNo: b.billNo,
      patientName: b.patientName,
      patientPhone: b.patientPhone,
      doctorName: b.doctorName,
      prescriptionRef: b.prescriptionRef,
      items: b.items,
      discountPercent: b.discountPercent,
      discountAmount: b.discountAmount,
      subtotal: b.subtotal,
      taxableAmount: b.taxableAmount,
      cgstAmount: b.cgstAmount,
      sgstAmount: b.sgstAmount,
      grandTotal: b.grandTotal,
      paymentMode: b.paymentMode,
      branchSnapshot: b.branchSnapshot,
      createdByName: b.createdByName,
      createdAt: b.createdAt,
      notes: b.notes,
    })),
  });
}

const createBillSchema = z.object({
  patientName: z.string().trim().max(120).optional(),
  patientPhone: z.string().trim().max(20).optional(),
  doctorName: z.string().trim().max(120).optional(),
  prescriptionRef: z.string().trim().max(100).optional(),
  paymentMode: z.enum(BILL_PAYMENT_MODES).default("CASH"),
  discountPercent: z.number().min(0).max(100).default(0),
  notes: z.string().trim().max(300).optional(),
  items: z
    .array(
      z.object({
        inventoryId: z.string().trim().min(1),
        qty: z.number().int().min(1),
        billingUnit: z.enum(["PACK", "LOOSE"]).optional(),
      })
    )
    .min(1, "Add at least one medicine to generate a bill."),
});

export async function createWalkInBill(req: Request, res: Response) {
  const { userId, tenantId, branchId, impersonatedBy } =
    requireBranchOperationIds(req);
  const parsed = createBillSchema.parse(req.body);
  await connectDB();

  const tenantObjId = new Types.ObjectId(tenantId);
  const branchObjId = new Types.ObjectId(branchId);
  const userObjId = new Types.ObjectId(userId);
  const now = new Date();

  const session = await mongoose.startSession();
  let createdBillId = "";
  let createdBillPayload: Record<string, unknown> | null = null;

  try {
    await session.withTransaction(async () => {
      const branch = await Branch.findOne(
        { _id: branchObjId, tenantId: tenantObjId },
        null,
        { session }
      ).lean();
      if (!branch) {
        throw new HttpError(404, "Branch not found.");
      }

      const billItems: IPharmacyBillItem[] = [];
      let rawSubtotal = 0;
      let totalCogs = 0;

      for (const reqItem of parsed.items) {
        if (!Types.ObjectId.isValid(reqItem.inventoryId)) {
          throw new HttpError(400, "Invalid medicine inventory identifier.");
        }
        const invObjId = new Types.ObjectId(reqItem.inventoryId);
        const invDoc = await PharmacyInventory.findOne(
          { _id: invObjId, tenantId: tenantObjId, branchId: branchObjId },
          null,
          { session }
        );

        if (!invDoc) {
          throw new HttpError(404, "Selected medicine batch no longer exists.");
        }
        if (invDoc.expiryDate && invDoc.expiryDate <= now) {
          throw new HttpError(
            400,
            `Cannot bill expired medicine: ${invDoc.name} (Batch ${invDoc.batchNumber || "N/A"}).`
          );
        }

        const ups = Math.max(1, Number(invDoc.unitsPerStrip) || 1);
        const billingUnit: "PACK" | "LOOSE" =
          reqItem.billingUnit ?? (ups > 1 ? "PACK" : "LOOSE");
        const isPackMode = billingUnit === "PACK" && ups > 1;
        const deductStockUnits = isPackMode ? reqItem.qty * ups : reqItem.qty;

        // Conditional atomic stock deduction (prevents negative stock under race conditions)
        const updatedInv = await PharmacyInventory.findOneAndUpdate(
          {
            _id: invObjId,
            tenantId: tenantObjId,
            branchId: branchObjId,
            stock: { $gte: deductStockUnits },
          },
          { $inc: { stock: -deductStockUnits } },
          { new: true, session }
        );

        if (!updatedInv) {
          throw new HttpError(
            409,
            `Insufficient stock for ${invDoc.name} (Batch ${invDoc.batchNumber || "N/A"}). Available: ${invDoc.stock} units, requested: ${deductStockUnits} units.`
          );
        }

        const nextStatus = computeInventoryStatus(
          updatedInv.stock,
          updatedInv.minStockAlertLevel
        );
        if (updatedInv.status !== nextStatus) {
          await PharmacyInventory.updateOne(
            { _id: updatedInv._id },
            { $set: { status: nextStatus } },
            { session }
          );
        }

        const unitSelling = Number(invDoc.sellingPrice) || 0;
        const unitBuying = Number(invDoc.buyingPrice) || 0;
        const effectiveRate = isPackMode
          ? round2(unitSelling)
          : round2(unitSelling / ups);
        const effectiveCost = isPackMode
          ? round2(unitBuying)
          : round2(unitBuying / ups);

        const lineGross = round2(reqItem.qty * effectiveRate);
        rawSubtotal = round2(rawSubtotal + lineGross);
        totalCogs = round2(totalCogs + reqItem.qty * effectiveCost);

        const cgstPct = Number(invDoc.cgstPercent) || 0;
        const sgstPct = Number(invDoc.sgstPercent) || 0;
        const gstPct = round2(cgstPct + sgstPct);

        const ptrPerPack =
          invDoc.ptr !== null && invDoc.ptr !== undefined
            ? Number(invDoc.ptr)
            : unitBuying;
        const ptcPerPack =
          invDoc.ptc !== null && invDoc.ptc !== undefined
            ? Number(invDoc.ptc)
            : unitSelling;
        const unitPtr = round2(ptrPerPack / ups);
        const unitPtc = round2(ptcPerPack / ups);
        const unitMrp = round2(unitSelling / ups);

        billItems.push({
          inventoryId: invDoc._id as Types.ObjectId,
          medicineName: invDoc.name,
          salt: invDoc.salt || "",
          genericName: invDoc.genericName || invDoc.salt || "",
          batchNumber: invDoc.batchNumber || "",
          expiryDate: invDoc.expiryDate ?? null,
          hsnCode: invDoc.hsnCode || "",
          unit: invDoc.unit || "Tablets",
          unitsPerStrip: ups,
          billingUnit: isPackMode ? "PACK" : "LOOSE",
          qty: reqItem.qty,
          deductedStockUnits: deductStockUnits,
          unitRate: effectiveRate,
          buyingRate: effectiveCost,
          ptr: unitPtr > 0 ? unitPtr : null,
          ptc: unitPtc > 0 ? unitPtc : null,
          mrp: unitMrp > 0 ? unitMrp : null,
          cgstPercent: cgstPct,
          sgstPercent: sgstPct,
          gstPercent: gstPct,
          taxableAmount: lineGross,
          cgstAmount: 0,
          sgstAmount: 0,
          lineTotal: lineGross,
        });
      }

      const discountPercent = round2(parsed.discountPercent || 0);
      const discountAmount = round2((rawSubtotal * discountPercent) / 100);
      const grandTotal = round2(Math.max(0, rawSubtotal - discountAmount));
      const discountFactor = rawSubtotal > 0 ? grandTotal / rawSubtotal : 1;

      let totalTaxable = 0;
      let totalCgst = 0;
      let totalSgst = 0;

      for (const item of billItems) {
        const lineNet = round2(item.lineTotal * discountFactor);
        const lineTaxable =
          item.gstPercent > 0
            ? round2((lineNet * 100) / (100 + item.gstPercent))
            : lineNet;
        const lineTax = round2(Math.max(0, lineNet - lineTaxable));
        const lineCgst = round2(lineTax / 2);
        const lineSgst = round2(lineTax - lineCgst);

        item.taxableAmount = lineTaxable;
        item.cgstAmount = lineCgst;
        item.sgstAmount = lineSgst;
        item.lineTotal = lineNet;

        totalTaxable = round2(totalTaxable + lineTaxable);
        totalCgst = round2(totalCgst + lineCgst);
        totalSgst = round2(totalSgst + lineSgst);
      }

      const billNo = await generateNextDocNumber({
        tenantId: tenantObjId,
        branchId: branchObjId,
        branchCode: branch.code || "BR",
        docType: "BILL",
        prefix: "BILL",
        session,
      });

      const [billDoc] = await PharmacyBill.create(
        [
          {
            tenantId: tenantObjId,
            branchId: branchObjId,
            billNo,
            patientName: parsed.patientName?.trim() || "Walk-in Customer",
            patientPhone: parsed.patientPhone?.trim() || "",
            doctorName: parsed.doctorName?.trim() || "",
            prescriptionRef: parsed.prescriptionRef?.trim() || "",
            items: billItems,
            discountPercent,
            discountAmount,
            subtotal: rawSubtotal,
            taxableAmount: totalTaxable,
            cgstAmount: totalCgst,
            sgstAmount: totalSgst,
            grandTotal,
            cogsTotal: totalCogs,
            paymentMode: parsed.paymentMode,
            paymentStatus: "PAID",
            branchSnapshot: {
              name: branch.name,
              code: branch.code,
              pharmacyRegistrationNumber: branch.pharmacyRegistrationNumber || "",
              gstin: branch.gstin || "",
              dlNumber: branch.drugLicense21B || branch.drugLicense20B || "",
              drugLicense20B: branch.drugLicense20B || "",
              drugLicense21B: branch.drugLicense21B || "",
              address: branch.address || "",
              phone: branch.phone || "",
            },
            notes: parsed.notes?.trim() || "",
            createdBy: userObjId,
            createdByName: req.access?.user.name || "Pharmacist",
            impersonatedBy: impersonatedBy
              ? new Types.ObjectId(impersonatedBy)
              : null,
          },
        ],
        { session }
      );

      await writeBranchAuditLog({
        req,
        action: "WALKIN_BILL_CREATED",
        entityType: "PharmacyBill",
        entityId: billDoc._id.toString(),
        metadata: {
          billNo,
          patientName: billDoc.patientName,
          grandTotal,
          paymentMode: parsed.paymentMode,
          itemCount: billItems.length,
        },
        session,
      });

      createdBillId = billDoc._id.toString();
      createdBillPayload = {
        id: createdBillId,
        billNo: billDoc.billNo,
        patientName: billDoc.patientName,
        patientPhone: billDoc.patientPhone,
        doctorName: billDoc.doctorName,
        prescriptionRef: billDoc.prescriptionRef,
        items: billDoc.items,
        discountPercent: billDoc.discountPercent,
        discountAmount: billDoc.discountAmount,
        subtotal: billDoc.subtotal,
        taxableAmount: billDoc.taxableAmount,
        cgstAmount: billDoc.cgstAmount,
        sgstAmount: billDoc.sgstAmount,
        grandTotal: billDoc.grandTotal,
        paymentMode: billDoc.paymentMode,
        branchSnapshot: billDoc.branchSnapshot,
        createdByName: billDoc.createdByName,
        createdAt: billDoc.createdAt,
      };
    });
  } finally {
    await session.endSession();
  }

  res.status(201).json({
    ok: true,
    bill: createdBillPayload,
  });
}

// 3. INVENTORY CRUD & CONSUMPTION

export async function listInventory(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  await connectDB();

  res.setHeader(
    "Cache-Control",
    "no-store, no-cache, must-revalidate, proxy-revalidate"
  );

  const items = await PharmacyInventory.find({
    tenantId: new Types.ObjectId(tenantId),
    branchId: new Types.ObjectId(branchId),
  })
    .sort({ createdAt: -1 })
    .lean();

  res.json({
    ok: true,
    items: items.map((item) => ({
      ...item,
      id: item._id.toString(),
    })),
  });
}

const inventoryBodySchema = z.object({
  name: z.string().trim().min(1, "Medicine name is required.").max(180),
  salt: z.string().trim().max(200).optional(),
  genericName: z.string().trim().max(200).optional(),
  category: z.string().trim().max(80).optional(),
  scheduleCategory: z.string().trim().max(80).optional(),
  manufacturer: z.string().trim().max(120).optional(),
  packSize: z.string().trim().max(60).optional(),
  stock: z.coerce.number().min(0).default(0),
  unit: z.string().trim().max(40).default("Tablets"),
  unitsPerStrip: z.coerce.number().int().min(1).max(1000).default(1),
  buyingPrice: z.coerce.number().min(0).default(0),
  sellingPrice: z.coerce.number().min(0).default(0),
  ptr: z.coerce.number().min(0).optional().nullable(),
  ptc: z.coerce.number().min(0).optional().nullable(),
  cgstPercent: z.coerce.number().min(0).max(28).default(0),
  sgstPercent: z.coerce.number().min(0).max(28).default(0),
  hsnCode: z.string().trim().max(20).optional(),
  minStockAlertLevel: z.coerce.number().min(0).default(50),
  rackLocation: z.string().trim().max(60).optional(),
  batchNumber: z.string().trim().max(60).optional(),
  expiryDate: z.string().trim().optional().nullable(),
  mfgDate: z.string().trim().optional().nullable(),
  vendorId: z.string().trim().optional().nullable(),
  vendorName: z.string().trim().max(120).optional(),
  purchaseQty: z.coerce.number().min(0).default(0),
  freeQty: z.coerce.number().min(0).default(0),
  discountType: z.enum(["Percentage", "Flat Amount"]).default("Percentage"),
  discountValue: z.coerce.number().min(0).default(0),
  isMultiDose: z.boolean().default(false),
  packVolume: z.coerce.number().min(1).default(1),
  billingType: z.enum(["PROPORTIONAL", "FULL_UNIT"]).default("FULL_UNIT"),
});

export async function createInventoryItem(req: Request, res: Response) {
  const { userId, tenantId, branchId } = requireBranchOperationIds(req);
  const parsed = inventoryBodySchema.parse(req.body);
  await connectDB();

  let vendorObjId: Types.ObjectId | null = null;
  let resolvedVendorName = parsed.vendorName || "";
  if (parsed.vendorId && Types.ObjectId.isValid(parsed.vendorId)) {
    const v = await Vendor.findOne({
      _id: new Types.ObjectId(parsed.vendorId),
      tenantId: new Types.ObjectId(tenantId),
      branchId: new Types.ObjectId(branchId),
    }).lean();
    if (v) {
      vendorObjId = v._id as Types.ObjectId;
      resolvedVendorName = v.vendorName;
    }
  }

  let parsedExpiry: Date | null = null;
  if (parsed.expiryDate) {
    const d = new Date(parsed.expiryDate);
    if (!Number.isNaN(d.getTime())) parsedExpiry = d;
  }

  let parsedMfg: Date | null = null;
  if (parsed.mfgDate) {
    const d = new Date(parsed.mfgDate);
    if (!Number.isNaN(d.getTime())) parsedMfg = d;
  }

  const ups = Math.max(1, parsed.unitsPerStrip || 1);
  const packTotal = (parsed.purchaseQty || 0) + (parsed.freeQty || 0);
  const computedStock =
    parsed.stock > 0
      ? Math.round(parsed.stock)
      : ["Strip", "Capsules", "Tablets"].includes(parsed.unit) && ups > 1
        ? Math.round(packTotal * ups)
        : Math.round(packTotal);

  const resolvedSalt = parsed.salt || parsed.genericName || "";
  const resolvedGeneric = parsed.genericName || parsed.salt || "";
  const resolvedPtr =
    parsed.ptr !== undefined && parsed.ptr !== null
      ? parsed.ptr
      : parsed.buyingPrice > 0
        ? parsed.buyingPrice
        : null;
  const resolvedPtc =
    parsed.ptc !== undefined && parsed.ptc !== null
      ? parsed.ptc
      : parsed.sellingPrice > 0
        ? parsed.sellingPrice
        : null;

  const created = await PharmacyInventory.create({
    tenantId: new Types.ObjectId(tenantId),
    branchId: new Types.ObjectId(branchId),
    name: parsed.name,
    salt: resolvedSalt,
    genericName: resolvedGeneric,
    category: parsed.category || "General",
    scheduleCategory: parsed.scheduleCategory || "General",
    manufacturer: parsed.manufacturer || "",
    packSize: parsed.packSize || "",
    stock: computedStock,
    unit: parsed.unit,
    unitsPerStrip: ups,
    buyingPrice: parsed.buyingPrice,
    sellingPrice: parsed.sellingPrice,
    ptr: resolvedPtr,
    ptc: resolvedPtc,
    cgstPercent: parsed.cgstPercent,
    sgstPercent: parsed.sgstPercent,
    hsnCode: parsed.hsnCode || "",
    minStockAlertLevel: parsed.minStockAlertLevel,
    rackLocation: parsed.rackLocation || "",
    batchNumber: parsed.batchNumber || "",
    expiryDate: parsedExpiry,
    mfgDate: parsedMfg,
    vendorId: vendorObjId,
    vendorName: resolvedVendorName,
    purchaseQty: parsed.purchaseQty,
    freeQty: parsed.freeQty,
    discountType: parsed.discountType,
    discountValue: parsed.discountValue,
    isMultiDose: parsed.isMultiDose,
    packVolume: parsed.packVolume,
    billingType: parsed.billingType,
    createdBy: new Types.ObjectId(userId),
  });

  await writeBranchAuditLog({
    req,
    action: "INVENTORY_ITEM_CREATED",
    entityType: "PharmacyInventory",
    entityId: created._id.toString(),
    metadata: {
      name: created.name,
      batchNumber: created.batchNumber,
      stock: created.stock,
    },
  });

  res.status(201).json({
    ok: true,
    item: { ...created.toObject(), id: created._id.toString() },
  });
}

export async function updateInventoryItem(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  const { id } = req.params;
  if (!Types.ObjectId.isValid(id)) {
    throw new HttpError(400, "Invalid inventory ID.");
  }

  const parsed = inventoryBodySchema.partial().parse(req.body);
  await connectDB();

  const existing = await PharmacyInventory.findOne({
    _id: new Types.ObjectId(id),
    tenantId: new Types.ObjectId(tenantId),
    branchId: new Types.ObjectId(branchId),
  });
  if (!existing) {
    throw new HttpError(404, "Inventory item not found.");
  }

  if (parsed.name !== undefined) existing.name = parsed.name;
  if (parsed.salt !== undefined) existing.salt = parsed.salt;
  if (parsed.genericName !== undefined) {
    existing.genericName = parsed.genericName;
    if (parsed.salt === undefined && parsed.genericName) {
      existing.salt = parsed.genericName;
    }
  } else if (parsed.salt !== undefined && !existing.genericName) {
    existing.genericName = parsed.salt;
  }
  if (parsed.category !== undefined) existing.category = parsed.category;
  if (parsed.scheduleCategory !== undefined) {
    existing.scheduleCategory = parsed.scheduleCategory;
  }
  if (parsed.manufacturer !== undefined) existing.manufacturer = parsed.manufacturer;
  if (parsed.packSize !== undefined) existing.packSize = parsed.packSize;
  if (parsed.stock !== undefined) existing.stock = Math.max(0, Math.round(parsed.stock));
  if (parsed.unit !== undefined) existing.unit = parsed.unit;
  if (parsed.unitsPerStrip !== undefined) existing.unitsPerStrip = parsed.unitsPerStrip;
  if (parsed.buyingPrice !== undefined) existing.buyingPrice = parsed.buyingPrice;
  if (parsed.sellingPrice !== undefined) existing.sellingPrice = parsed.sellingPrice;
  if (parsed.ptr !== undefined) existing.ptr = parsed.ptr;
  if (parsed.ptc !== undefined) existing.ptc = parsed.ptc;
  if (parsed.cgstPercent !== undefined) existing.cgstPercent = parsed.cgstPercent;
  if (parsed.sgstPercent !== undefined) existing.sgstPercent = parsed.sgstPercent;
  if (parsed.hsnCode !== undefined) existing.hsnCode = parsed.hsnCode;
  if (parsed.minStockAlertLevel !== undefined) {
    existing.minStockAlertLevel = parsed.minStockAlertLevel;
  }
  if (parsed.rackLocation !== undefined) existing.rackLocation = parsed.rackLocation;
  if (parsed.batchNumber !== undefined) existing.batchNumber = parsed.batchNumber;
  if (parsed.expiryDate !== undefined) {
    if (!parsed.expiryDate) {
      existing.expiryDate = null;
    } else {
      const d = new Date(parsed.expiryDate);
      if (!Number.isNaN(d.getTime())) existing.expiryDate = d;
    }
  }
  if (parsed.vendorId !== undefined) {
    if (parsed.vendorId && Types.ObjectId.isValid(parsed.vendorId)) {
      const v = await Vendor.findOne({
        _id: new Types.ObjectId(parsed.vendorId),
        tenantId: new Types.ObjectId(tenantId),
        branchId: new Types.ObjectId(branchId),
      }).lean();
      if (v) {
        existing.vendorId = v._id as Types.ObjectId;
        existing.vendorName = v.vendorName;
      }
    } else {
      existing.vendorId = null;
      existing.vendorName = parsed.vendorName ?? "";
    }
  } else if (parsed.vendorName !== undefined) {
    existing.vendorName = parsed.vendorName;
  }
  if (parsed.isMultiDose !== undefined) existing.isMultiDose = parsed.isMultiDose;
  if (parsed.packVolume !== undefined) existing.packVolume = parsed.packVolume;
  if (parsed.billingType !== undefined) existing.billingType = parsed.billingType;

  await existing.save();

  await writeBranchAuditLog({
    req,
    action: "INVENTORY_ITEM_UPDATED",
    entityType: "PharmacyInventory",
    entityId: existing._id.toString(),
    metadata: { name: existing.name, stock: existing.stock },
  });

  res.json({
    ok: true,
    item: { ...existing.toObject(), id: existing._id.toString() },
  });
}

export async function deleteInventoryItem(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  const { id } = req.params;
  if (!Types.ObjectId.isValid(id)) {
    throw new HttpError(400, "Invalid inventory ID.");
  }

  await connectDB();
  const deleted = await PharmacyInventory.findOneAndDelete({
    _id: new Types.ObjectId(id),
    tenantId: new Types.ObjectId(tenantId),
    branchId: new Types.ObjectId(branchId),
  });

  if (!deleted) {
    throw new HttpError(404, "Inventory item not found.");
  }

  await writeBranchAuditLog({
    req,
    action: "INVENTORY_ITEM_DELETED",
    entityType: "PharmacyInventory",
    entityId: deleted._id.toString(),
    metadata: { name: deleted.name, batchNumber: deleted.batchNumber },
  });

  res.json({ ok: true, message: "Inventory item removed." });
}

const consumeStockSchema = z.object({
  inventoryId: z.string().trim().min(1),
  quantity: z.coerce.number().int().min(1, "Quantity must be at least 1 unit."),
  reason: z.enum(CONSUMPTION_REASONS),
  givenTo: z.string().trim().max(120).optional(),
});

export async function consumeInventoryStock(req: Request, res: Response) {
  const { userId, tenantId, branchId, impersonatedBy } =
    requireBranchOperationIds(req);
  const parsed = consumeStockSchema.parse(req.body);
  if (!Types.ObjectId.isValid(parsed.inventoryId)) {
    throw new HttpError(400, "Invalid inventory item ID.");
  }

  await connectDB();
  const tenantObjId = new Types.ObjectId(tenantId);
  const branchObjId = new Types.ObjectId(branchId);
  const invObjId = new Types.ObjectId(parsed.inventoryId);

  const session = await mongoose.startSession();
  let updatedStock = 0;

  try {
    await session.withTransaction(async () => {
      const updated = await PharmacyInventory.findOneAndUpdate(
        {
          _id: invObjId,
          tenantId: tenantObjId,
          branchId: branchObjId,
          stock: { $gte: parsed.quantity },
        },
        { $inc: { stock: -parsed.quantity } },
        { new: true, session }
      );

      if (!updated) {
        throw new HttpError(
          409,
          "Insufficient available stock for this consumption deduction."
        );
      }

      const nextStatus = computeInventoryStatus(
        updated.stock,
        updated.minStockAlertLevel
      );
      if (updated.status !== nextStatus) {
        await PharmacyInventory.updateOne(
          { _id: updated._id },
          { $set: { status: nextStatus } },
          { session }
        );
      }

      updatedStock = updated.stock;

      const ups = Math.max(1, Number(updated.unitsPerStrip) || 1);
      const unitCost = round2((Number(updated.buyingPrice) || 0) / ups);

      const [log] = await ConsumptionLog.create(
        [
          {
            tenantId: tenantObjId,
            branchId: branchObjId,
            inventoryId: invObjId,
            medicineName: updated.name,
            batchNumber: updated.batchNumber || "",
            quantity: parsed.quantity,
            reason: parsed.reason,
            givenTo: parsed.givenTo || "",
            unitCost,
            recordedBy: new Types.ObjectId(userId),
            impersonatedBy: impersonatedBy
              ? new Types.ObjectId(impersonatedBy)
              : null,
          },
        ],
        { session }
      );

      await writeBranchAuditLog({
        req,
        action: "INVENTORY_CONSUMPTION_LOGGED",
        entityType: "ConsumptionLog",
        entityId: log._id.toString(),
        metadata: {
          medicineName: updated.name,
          quantity: parsed.quantity,
          reason: parsed.reason,
        },
        session,
      });
    });
  } finally {
    await session.endSession();
  }

  res.status(201).json({
    ok: true,
    remainingStock: updatedStock,
  });
}

export async function listConsumptionLogs(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  await connectDB();

  const logs = await ConsumptionLog.find({
    tenantId: new Types.ObjectId(tenantId),
    branchId: new Types.ObjectId(branchId),
  })
    .populate("recordedBy", "name email")
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  res.json({
    ok: true,
    logs: logs.map((l) => ({
      id: l._id.toString(),
      medicineName: l.medicineName,
      batchNumber: l.batchNumber,
      quantity: l.quantity,
      reason: l.reason,
      givenTo: l.givenTo,
      unitCost: l.unitCost,
      date: l.date,
      recordedBy: l.recordedBy,
    })),
  });
}

// 4. VENDOR MANAGEMENT

const vendorSchema = z.object({
  vendorName: z.string().trim().min(2, "Vendor name is required.").max(140),
  contactPerson: z.string().trim().max(100).optional(),
  phone: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^\d{10}$/.test(v), {
      message: "Phone number must be exactly 10 digits.",
    }),
  gstin: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || GSTIN_RE.test(v.toUpperCase()), {
      message: "Invalid 15-character GSTIN format.",
    }),
  dlNumber: z.string().trim().max(80).optional(),
  address: z.string().trim().max(260).optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
});

export async function listVendors(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  await connectDB();

  const vendors = await Vendor.find({
    tenantId: new Types.ObjectId(tenantId),
    branchId: new Types.ObjectId(branchId),
  })
    .sort({ createdAt: -1 })
    .lean();

  res.json({
    ok: true,
    vendors: vendors.map((v) => ({ ...v, id: v._id.toString() })),
  });
}

export async function createVendor(req: Request, res: Response) {
  const { userId, tenantId, branchId } = requireBranchOperationIds(req);
  const parsed = vendorSchema.parse(req.body);
  await connectDB();

  try {
    const vendor = await Vendor.create({
      tenantId: new Types.ObjectId(tenantId),
      branchId: new Types.ObjectId(branchId),
      vendorName: parsed.vendorName,
      contactPerson: parsed.contactPerson || "",
      phone: parsed.phone || "",
      gstin: (parsed.gstin || "").toUpperCase(),
      dlNumber: (parsed.dlNumber || "").toUpperCase(),
      address: parsed.address || "",
      status: parsed.status || "ACTIVE",
      createdBy: new Types.ObjectId(userId),
    });

    await writeBranchAuditLog({
      req,
      action: "VENDOR_CREATED",
      entityType: "Vendor",
      entityId: vendor._id.toString(),
      metadata: { vendorName: vendor.vendorName, gstin: vendor.gstin },
    });

    res.status(201).json({
      ok: true,
      vendor: { ...vendor.toObject(), id: vendor._id.toString() },
    });
  } catch (err) {
    const dup = extractDuplicateField(err);
    if (dup) {
      throw new HttpError(409, `Duplicate ${dup} for vendor.`);
    }
    throw err;
  }
}

export async function updateVendor(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  const { id } = req.params;
  if (!Types.ObjectId.isValid(id)) {
    throw new HttpError(400, "Invalid vendor ID.");
  }

  const parsed = vendorSchema.partial().parse(req.body);
  await connectDB();

  const vendor = await Vendor.findOne({
    _id: new Types.ObjectId(id),
    tenantId: new Types.ObjectId(tenantId),
    branchId: new Types.ObjectId(branchId),
  });
  if (!vendor) {
    throw new HttpError(404, "Vendor not found.");
  }

  if (parsed.vendorName !== undefined) vendor.vendorName = parsed.vendorName;
  if (parsed.contactPerson !== undefined) {
    vendor.contactPerson = parsed.contactPerson;
  }
  if (parsed.phone !== undefined) vendor.phone = parsed.phone;
  if (parsed.gstin !== undefined) vendor.gstin = parsed.gstin.toUpperCase();
  if (parsed.dlNumber !== undefined) {
    vendor.dlNumber = parsed.dlNumber.toUpperCase();
  }
  if (parsed.address !== undefined) vendor.address = parsed.address;
  if (parsed.status !== undefined) vendor.status = parsed.status;

  await vendor.save();

  await writeBranchAuditLog({
    req,
    action: "VENDOR_UPDATED",
    entityType: "Vendor",
    entityId: vendor._id.toString(),
    metadata: { vendorName: vendor.vendorName, status: vendor.status },
  });

  res.json({
    ok: true,
    vendor: { ...vendor.toObject(), id: vendor._id.toString() },
  });
}

export async function deleteVendor(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  const { id } = req.params;
  if (!Types.ObjectId.isValid(id)) {
    throw new HttpError(400, "Invalid vendor ID.");
  }

  await connectDB();
  const deleted = await Vendor.findOneAndDelete({
    _id: new Types.ObjectId(id),
    tenantId: new Types.ObjectId(tenantId),
    branchId: new Types.ObjectId(branchId),
  });
  if (!deleted) {
    throw new HttpError(404, "Vendor not found.");
  }

  await writeBranchAuditLog({
    req,
    action: "VENDOR_DELETED",
    entityType: "Vendor",
    entityId: deleted._id.toString(),
    metadata: { vendorName: deleted.vendorName },
  });

  res.json({ ok: true, message: "Vendor deleted." });
}

// 5. SMART PDF PURCHASE INVOICE UPLOAD, FILE PREVIEW, BULK IMPORT & HISTORY

export async function uploadPurchaseInvoicePdf(req: Request, res: Response) {
  const { userId, tenantId, branchId } = requireBranchOperationIds(req);
  if (!req.file) {
    res.status(400).json({
      ok: false,
      code: "NO_FILE",
      message: "No PDF file was uploaded. Please choose a vendor invoice PDF.",
    });
    return;
  }

  await connectDB();
  const tenantObjId = new Types.ObjectId(tenantId);
  const branchObjId = new Types.ObjectId(branchId);
  const scope = { tenantId: tenantObjId, branchId: branchObjId };

  const tenantFolder = String(tenantId).replace(/[^a-zA-Z0-9_-]/g, "");
  const originalName = req.file.originalname;
  const generatedName = req.file.filename || `${Date.now()}-invoice.pdf`;
  const storagePath = `${tenantFolder}/${generatedName}`;
  const size = req.file.size;

  const uploadDate = new Date();
  const uploadTime = uploadDate.toTimeString().split(" ")[0] || "";

  let fileBuffer: Buffer;
  try {
    fileBuffer = fs.readFileSync(req.file.path);
    validateInvoicePdfUpload({
      buffer: fileBuffer,
      mimeType: req.file.mimetype,
      maxBytes: MAX_INVOICE_BYTES,
    });
  } catch (valErr) {
    cleanupUploadedFile(req.file.path);
    const code =
      valErr instanceof InvoiceParseError ? valErr.code : "INVALID_PDF";
    const msg =
      valErr instanceof Error ? valErr.message : "Invalid PDF file.";
    res.status(400).json({ ok: false, code, message: msg });
    return;
  }

  const fileHash = crypto
    .createHash("sha256")
    .update(fileBuffer)
    .digest("hex");

  const [vendorsList, existingInventory] = await Promise.all([
    Vendor.find(scope).lean(),
    PharmacyInventory.find(scope)
      .select(
        "_id name salt category unit unitsPerStrip batchNumber stock buyingPrice sellingPrice expiryDate"
      )
      .lean(),
  ]);

  let processed: Awaited<ReturnType<typeof processInvoiceDocument>>;
  try {
    const allowOcrFallback = req.body?.useOcr !== "false";
    processed = await processInvoiceDocument({
      buffer: fileBuffer,
      mimeType: req.file.mimetype,
      vendors: vendorsList,
      existingInventory,
      allowOcrFallback,
    });
  } catch (parseErr) {
    cleanupUploadedFile(req.file.path);
    const code =
      parseErr instanceof InvoiceParseError
        ? parseErr.code
        : "PDF_PARSE_ERROR";
    const msg =
      parseErr instanceof InvoiceParseError
        ? parseErr.message
        : "Unable to process this PDF invoice. Please check the file or enter medicines manually.";
    res.status(400).json({ ok: false, code, message: msg });
    return;
  }

  const invMeta = processed.invoice;
  const medicinesList = processed.medicines || [];
  const allowRevised =
    req.body?.allowRevised === "true" || req.body?.allowRevised === true;

  let existingDuplicate = null;
  if (invMeta.invoiceNumber && invMeta.vendorName) {
    existingDuplicate = await PurchaseInvoice.findOne({
      ...scope,
      status: { $ne: "Cancelled" },
      invoiceNumber: new RegExp(`^${escapeRegExp(invMeta.invoiceNumber)}$`, "i"),
      vendorName: new RegExp(`^${escapeRegExp(invMeta.vendorName)}$`, "i"),
    }).lean();
  }
  if (!existingDuplicate) {
    existingDuplicate = await PurchaseInvoice.findOne({
      ...scope,
      status: { $ne: "Cancelled" },
      "uploadedPDF.fileHash": fileHash,
    }).lean();
  }

  if (existingDuplicate && !allowRevised) {
    cleanupUploadedFile(req.file.path);
    res.status(409).json({
      ok: false,
      code: "DUPLICATE_INVOICE",
      message: `Duplicate invoice detected: Invoice ${existingDuplicate.invoiceNumber || invMeta.invoiceNumber || "(Same PDF)"} from ${existingDuplicate.vendorName || invMeta.vendorName || "this vendor"} already exists (${existingDuplicate.status}).`,
      existingInvoice: {
        id: existingDuplicate._id.toString(),
        invoiceNumber: existingDuplicate.invoiceNumber,
        vendorName: existingDuplicate.vendorName,
        status: existingDuplicate.status,
        uploadDate: existingDuplicate.uploadDate,
        importedMedicines: existingDuplicate.importedMedicines,
        totalMedicines: existingDuplicate.totalMedicines,
      },
    });
    return;
  }

  const newInvoice = await PurchaseInvoice.create({
    tenantId: tenantObjId,
    branchId: branchObjId,
    vendorId:
      invMeta.vendorId && Types.ObjectId.isValid(invMeta.vendorId)
        ? new Types.ObjectId(invMeta.vendorId)
        : null,
    vendorName:
      sanitizeVendorName(invMeta.vendorName) ||
      sanitizeVendorName(processed.matchedVendor?.vendorName),
    vendorGST: invMeta.vendorGST || "",
    vendorAddress: invMeta.vendorAddress || "",
    vendorDL: invMeta.vendorDL || "",
    vendorPhone: invMeta.vendorPhone || "",
    orderRef: invMeta.orderRef || "",
    invoiceNumber: invMeta.invoiceNumber || "",
    invoiceDate: invMeta.invoiceDate ? new Date(invMeta.invoiceDate) : null,
    grandTotal: invMeta.grandTotal || 0,
    taxableAmount: invMeta.taxableAmount || 0,
    discountAmount: 0,
    cgst: invMeta.cgst || 0,
    sgst: invMeta.sgst || 0,
    igst: invMeta.igst || 0,
    totalMedicines: medicinesList.length,
    purchaseQty: invMeta.purchaseQty || 0,
    freeQty: invMeta.freeQty || 0,
    isRevisedDuplicate: Boolean(existingDuplicate && allowRevised),
    extractionMeta: processed.extractionMeta || {},
    uploadedBy: {
      userId: new Types.ObjectId(userId),
      name: req.access?.user.name || "Unknown",
      email: req.access?.user.email || "",
    },
    uploadedPDF: {
      originalName,
      generatedName,
      storagePath,
      size,
      fileHash,
    },
    uploadDate,
    uploadTime,
    status: "Pending",
    importedMedicines: 0,
    skippedMedicines: 0,
    failedMedicines: 0,
    remainingMedicines: medicinesList.length,
  });

  if (medicinesList.length > 0) {
    const lineDocs = medicinesList.map((m, idx) => ({
      tenantId: tenantObjId,
      branchId: branchObjId,
      invoiceId: newInvoice._id,
      rowNumber: m.rowNumber || idx + 1,
      medicineName: m.medicineName,
      rawMedicineName: m.rawMedicineName || m.medicineName,
      salt: m.salt || "",
      genericName: m.salt || "",
      category: m.category || "General",
      scheduleCategory: "General",
      manufacturer: m.manufacturer || "",
      packSize: m.packSize || "",
      unit: m.unit || "Tablets",
      unitsPerStrip: Number(m.unitsPerStrip) || 1,
      hsnCode: m.hsnCode || "",
      batch: m.batch || "",
      expiryRaw: m.expiryRaw || "",
      expiry:
        m.expiry && !Number.isNaN(new Date(m.expiry).getTime())
          ? new Date(m.expiry)
          : null,
      mfgDate:
        m.mfgDate && !Number.isNaN(new Date(m.mfgDate).getTime())
          ? new Date(m.mfgDate)
          : null,
      purchaseQty: m.purchaseQty ?? null,
      freeQty: Number(m.freeQty) || 0,
      totalQty: (Number(m.purchaseQty) || 0) + (Number(m.freeQty) || 0),
      purchaseRate: m.purchaseRate ?? null,
      ptr: m.purchaseRate ?? null,
      ptc: m.mrp ?? null,
      mrp: m.mrp ?? null,
      gst: m.gst ?? null,
      cgst: m.cgst ?? null,
      sgst: m.sgst ?? null,
      igst: null,
      discount: m.discount ?? null,
      discountType: m.discountType || "Percentage",
      amount: m.amount ?? null,
      confidence: Number(m.confidence) || 0,
      fieldConfidence: m.fieldConfidence || {},
      warnings: Array.isArray(m.warnings) ? m.warnings : [],
      originalExtracted: m.originalExtracted || null,
      matchedInventoryId:
        m.matchedInventoryId && Types.ObjectId.isValid(m.matchedInventoryId)
          ? new Types.ObjectId(m.matchedInventoryId)
          : null,
      importAction: m.importAction || "create_new",
      status: "Pending",
    }));
    await PurchaseInvoiceMedicine.insertMany(lineDocs);
  }

  await writeBranchAuditLog({
    req,
    action: "PURCHASE_INVOICE_UPLOADED",
    entityType: "PurchaseInvoice",
    entityId: newInvoice._id.toString(),
    metadata: {
      invoiceNumber: newInvoice.invoiceNumber,
      vendorName: newInvoice.vendorName,
      totalMedicines: newInvoice.totalMedicines,
    },
  });

  res.status(201).json({
    ok: true,
    invoice: { ...newInvoice.toObject(), id: newInvoice._id.toString() },
    medicines: medicinesList,
    matchedVendor: processed.matchedVendor,
    extractionMeta: processed.extractionMeta,
    cloudStorageConfigured: isImageKitConfigured(),
  });
}

export async function getPurchaseInvoiceFile(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  const { id } = req.params;
  if (!Types.ObjectId.isValid(id)) {
    throw new HttpError(400, "Invalid purchase invoice ID.");
  }

  await connectDB();
  const isMaster =
    req.access?.user.role === "HQ_ADMIN" ||
    req.access?.user.role === "SUPER_ADMIN";

  const query = isMaster
    ? { _id: new Types.ObjectId(id), tenantId: new Types.ObjectId(tenantId) }
    : {
        _id: new Types.ObjectId(id),
        tenantId: new Types.ObjectId(tenantId),
        branchId: new Types.ObjectId(branchId),
      };

  const invoice = await PurchaseInvoice.findOne(query).lean();
  if (!invoice) {
    throw new HttpError(404, "Invoice PDF record not found.");
  }

  const safeName = (
    invoice.pdfFileName ||
    invoice.uploadedPDF?.originalName ||
    "invoice.pdf"
  ).replace(/["\r\n]/g, "");

  if (invoice.uploadedPDF?.storagePath) {
    const rootDir = getUploadsRootDir();
    const resolved = path.resolve(rootDir, invoice.uploadedPDF.storagePath);
    if (resolved.startsWith(rootDir) && fs.existsSync(resolved)) {
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${safeName}"`);
      res.setHeader("Cache-Control", "no-store, private");
      fs.createReadStream(resolved).pipe(res);
      return;
    }
  }

  if (invoice.pdfFilePath && isImageKitConfigured()) {
    const signedUrl = buildSignedPdfUrl(invoice.pdfFilePath, 60);
    const upstream = await fetch(signedUrl, {
      headers: { Accept: "application/pdf" },
      signal: AbortSignal.timeout(20000),
    });
    if (!upstream.ok) {
      throw new HttpError(
        upstream.status === 403 || upstream.status === 401 ? 502 : upstream.status,
        `Failed to retrieve PDF from cloud storage (${upstream.status}).`
      );
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${safeName}"`);
    res.setHeader("Cache-Control", "no-store, private");
    res.send(buf);
    return;
  }

  throw new HttpError(404, "Invoice PDF file missing on server storage.");
}

export async function getPurchaseInvoiceSignedPdf(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  const { invoiceId } = req.params;
  if (!Types.ObjectId.isValid(invoiceId)) {
    throw new HttpError(400, "Invalid purchase invoice ID.");
  }

  res.setHeader("Cache-Control", "no-store, private");
  await connectDB();

  const isMaster =
    req.access?.user.role === "HQ_ADMIN" ||
    req.access?.user.role === "SUPER_ADMIN";

  const query = isMaster
    ? {
        _id: new Types.ObjectId(invoiceId),
        tenantId: new Types.ObjectId(tenantId),
      }
    : {
        _id: new Types.ObjectId(invoiceId),
        tenantId: new Types.ObjectId(tenantId),
        branchId: new Types.ObjectId(branchId),
      };

  const invoice = await PurchaseInvoice.findOne(query).lean();
  if (!invoice) {
    throw new HttpError(404, "Purchase invoice not found.");
  }

  if (invoice.pdfFilePath) {
    if (!isImageKitConfigured()) {
      throw new HttpError(
        503,
        "ImageKit cloud storage is not configured on the backend to sign this PDF URL."
      );
    }
    const signedUrl = buildSignedPdfUrl(invoice.pdfFilePath, 300);
    res.json({
      ok: true,
      source: "imagekit",
      signedUrl,
      url: signedUrl,
      expiresInSeconds: 300,
      fileName:
        invoice.pdfFileName || invoice.uploadedPDF?.originalName || "invoice.pdf",
    });
    return;
  }

  if (invoice.uploadedPDF?.storagePath) {
    const rootDir = getUploadsRootDir();
    const resolved = path.resolve(rootDir, invoice.uploadedPDF.storagePath);
    if (resolved.startsWith(rootDir) && fs.existsSync(resolved)) {
      const localUrl = `/api/v1/pharmacy/purchase-invoice/${invoice._id.toString()}/file`;
      res.json({
        ok: true,
        source: "local",
        signedUrl: localUrl,
        url: localUrl,
        expiresInSeconds: 300,
        fileName: invoice.uploadedPDF.originalName || "invoice.pdf",
      });
      return;
    }
  }

  throw new HttpError(404, "No PDF file is attached to this purchase invoice.");
}

interface BulkImportRowPayload {
  rowNumber?: number;
  medicineName?: string;
  rawMedicineName?: string;
  salt?: string;
  genericName?: string;
  category?: string;
  scheduleCategory?: string;
  manufacturer?: string;
  packSize?: string;
  unit?: string;
  unitsPerStrip?: number | string;
  hsnCode?: string;
  batch?: string;
  expiry?: string;
  expiryRaw?: string;
  mfgDate?: string;
  purchaseQty?: number | string | null;
  freeQty?: number | string;
  purchaseRate?: number | string | null;
  ptr?: number | string | null;
  ptc?: number | string | null;
  mrp?: number | string | null;
  discount?: number | string | null;
  discountType?: string;
  gst?: number | string | null;
  cgst?: number | string | null;
  sgst?: number | string | null;
  amount?: number | string | null;
  confidence?: number;
  fieldConfidence?: Record<string, number>;
  warnings?: string[];
  originalExtracted?: Record<string, unknown> | null;
  matchedInventoryId?: string | null;
  importAction?: "create_new" | "link_existing" | "skip";
  included?: boolean;
}

export async function bulkImportPurchaseInvoice(req: Request, res: Response) {
  const { userId, tenantId, branchId } = requireBranchOperationIds(req);
  const { id } = req.params;
  if (!Types.ObjectId.isValid(id)) {
    throw new HttpError(400, "Invalid purchase invoice ID.");
  }

  await connectDB();
  const tenantObjId = new Types.ObjectId(tenantId);
  const branchObjId = new Types.ObjectId(branchId);
  const scope = { tenantId: tenantObjId, branchId: branchObjId };

  const body = req.body as {
    vendorId?: string;
    vendorName?: string;
    vendorGST?: string;
    vendorDL?: string;
    invoiceNumber?: string;
    invoiceDate?: string;
    remarks?: string;
    rows?: BulkImportRowPayload[];
  };

  const rowsInput = Array.isArray(body.rows) ? body.rows : [];
  if (rowsInput.length === 0) {
    throw new HttpError(400, "No medicine rows supplied for import.");
  }

  const existingInv = await PurchaseInvoice.findOne({
    _id: new Types.ObjectId(id),
    ...scope,
  }).lean();
  if (!existingInv) {
    throw new HttpError(404, "Purchase invoice not found.");
  }

  let cloudStorage: {
    status:
      | "uploaded"
      | "already_uploaded"
      | "skipped_unconfigured"
      | "failed";
    uploaded: boolean;
    statusCode?: number;
    message?: string;
    fileId?: string;
    filePath?: string;
    fileName?: string;
    sizeBytes?: number;
  };
  let uploadedImageKit: ImageKitUploadResult | null = null;
  let uploadedLocalPathToCleanup: string | null = null;

  if (existingInv.pdfFileId && existingInv.pdfFilePath) {
    cloudStorage = {
      status: "already_uploaded",
      uploaded: true,
      fileId: existingInv.pdfFileId,
      filePath: existingInv.pdfFilePath,
      fileName:
        existingInv.pdfFileName || existingInv.uploadedPDF?.originalName || "",
      sizeBytes:
        existingInv.pdfSizeBytes || existingInv.uploadedPDF?.size || 0,
    };
  } else if (!isImageKitConfigured()) {
    cloudStorage = {
      status: "skipped_unconfigured",
      uploaded: false,
      message:
        "ImageKit cloud storage is not configured (missing environment variables); stock was imported and PDF remains on local storage.",
    };
  } else if (existingInv.uploadedPDF?.storagePath) {
    const rootDir = getUploadsRootDir();
    const resolvedLocal = path.resolve(
      rootDir,
      existingInv.uploadedPDF.storagePath
    );
    if (resolvedLocal.startsWith(rootDir) && fs.existsSync(resolvedLocal)) {
      try {
        const pdfBuffer = fs.readFileSync(resolvedLocal);
        validatePdfBuffer(pdfBuffer, { maxBytes: MAX_INVOICE_BYTES });
        uploadedImageKit = await uploadPdfToImageKit({
          buffer: pdfBuffer,
          fileName:
            existingInv.uploadedPDF.originalName ||
            `${body.invoiceNumber || existingInv.invoiceNumber || "invoice"}.pdf`,
          tenantId,
          branchId,
        });
        uploadedLocalPathToCleanup = resolvedLocal;
        cloudStorage = {
          status: "uploaded",
          uploaded: true,
          fileId: uploadedImageKit.fileId,
          filePath: uploadedImageKit.filePath,
          fileName: uploadedImageKit.name,
          sizeBytes: uploadedImageKit.size,
        };
      } catch (uploadErr) {
        const statusCode =
          uploadErr instanceof ImageKitServiceError
            ? uploadErr.statusCode
            : 502;
        const message =
          uploadErr instanceof Error
            ? uploadErr.message
            : "Failed to upload invoice PDF to ImageKit.";
        cloudStorage = {
          status: "failed",
          uploaded: false,
          statusCode,
          message,
        };
      }
    } else {
      cloudStorage = {
        status: "failed",
        uploaded: false,
        statusCode: 404,
        message: "Source PDF file is unavailable on server disk for cloud sync.",
      };
    }
  } else {
    cloudStorage = {
      status: "failed",
      uploaded: false,
      statusCode: 404,
      message: "No local PDF file found on invoice record for cloud upload.",
    };
  }

  const importedItems: Array<Record<string, unknown>> = [];
  const skippedRows: Array<Record<string, unknown>> = [];
  const failedRows: Array<Record<string, unknown>> = [];
  let updatedInvoiceData: Record<string, unknown> | null = null;

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const invoice = await PurchaseInvoice.findOne(
        { _id: new Types.ObjectId(id), ...scope },
        null,
        { session }
      );
      if (!invoice) {
        throw new HttpError(404, "Purchase invoice not found.");
      }

      if (body.vendorName !== undefined) {
        invoice.vendorName = sanitizeVendorName(body.vendorName);
      }
      if (body.vendorGST !== undefined) {
        invoice.vendorGST = String(body.vendorGST).trim().toUpperCase();
      }
      if (body.vendorDL !== undefined) {
        invoice.vendorDL = String(body.vendorDL).trim().toUpperCase();
      }
      if (body.invoiceNumber !== undefined) {
        invoice.invoiceNumber = String(body.invoiceNumber).trim();
      }
      if (body.invoiceDate !== undefined && body.invoiceDate) {
        const d = new Date(body.invoiceDate);
        if (!Number.isNaN(d.getTime())) invoice.invoiceDate = d;
      }
      if (body.remarks !== undefined) {
        invoice.remarks = String(body.remarks).trim();
      }

      let vendorDoc = null;
      if (body.vendorId && Types.ObjectId.isValid(body.vendorId)) {
        vendorDoc = await Vendor.findOne(
          { _id: new Types.ObjectId(body.vendorId), ...scope },
          null,
          { session }
        );
      } else if (invoice.vendorId) {
        vendorDoc = await Vendor.findOne(
          { _id: invoice.vendorId, ...scope },
          null,
          { session }
        );
      } else if (invoice.vendorName) {
        vendorDoc = await Vendor.findOne(
          {
            ...scope,
            vendorName: new RegExp(`^${escapeRegExp(invoice.vendorName)}$`, "i"),
          },
          null,
          { session }
        );
      }
      if (vendorDoc) {
        invoice.vendorId = vendorDoc._id as Types.ObjectId;
        invoice.vendorName = vendorDoc.vendorName;
      }

      let totalImportedPurchaseQty = 0;
      let totalImportedFreeQty = 0;
      let totalTaxable = 0;
      let totalDiscount = 0;
      let totalCgstAmt = 0;
      let totalSgstAmt = 0;
      let totalNetAmt = 0;

      const persistedLineDocs: Array<Record<string, unknown>> = [];

      for (let idx = 0; idx < rowsInput.length; idx += 1) {
        const r = rowsInput[idx];
        const rowNo = Number(r.rowNumber) || idx + 1;
        const medName = String(r.medicineName || "").trim();

        if (r.importAction === "skip" || r.included === false) {
          skippedRows.push({
            rowNumber: rowNo,
            medicineName: medName || "(Blank row)",
            batch: r.batch || "",
            reason: "Marked to skip during review",
          });
          persistedLineDocs.push({
            ...scope,
            invoiceId: invoice._id,
            rowNumber: rowNo,
            medicineName: medName || "Skipped Item",
            rawMedicineName: r.rawMedicineName || medName,
            batch: String(r.batch || "").trim(),
            purchaseQty:
              r.purchaseQty !== undefined && r.purchaseQty !== null
                ? Number(r.purchaseQty) || 0
                : null,
            freeQty: Number(r.freeQty) || 0,
            purchaseRate:
              r.purchaseRate !== undefined && r.purchaseRate !== null
                ? Number(r.purchaseRate) || 0
                : null,
            mrp:
              r.mrp !== undefined && r.mrp !== null
                ? Number(r.mrp) || 0
                : null,
            status: "Skipped",
          });
          continue;
        }

        const pQty = Number(r.purchaseQty);
        const fQty = Number(r.freeQty) || 0;
        const rate = Number(r.purchaseRate);
        const mrpVal =
          r.mrp !== "" && r.mrp !== null && r.mrp !== undefined
            ? Number(r.mrp)
            : null;

        const rowErrors: string[] = [];
        if (!medName) rowErrors.push("Medicine name required");
        if (!Number.isFinite(pQty) || pQty <= 0) {
          rowErrors.push("Purchase quantity must be > 0");
        }
        if (!Number.isFinite(rate) || rate < 0) {
          rowErrors.push("Purchase rate must be >= 0");
        }
        if (mrpVal !== null && (!Number.isFinite(mrpVal) || mrpVal < 0)) {
          rowErrors.push("MRP must be >= 0");
        }

        let parsedExpiry: Date | null = null;
        if (r.expiry && String(r.expiry).trim()) {
          const d = new Date(String(r.expiry));
          if (Number.isNaN(d.getTime())) {
            rowErrors.push("Invalid expiry date");
          } else {
            parsedExpiry = d;
          }
        }

        let parsedMfg: Date | null = null;
        if (r.mfgDate && String(r.mfgDate).trim()) {
          const d = new Date(String(r.mfgDate));
          if (!Number.isNaN(d.getTime())) parsedMfg = d;
        }

        if (rowErrors.length > 0) {
          failedRows.push({
            rowNumber: rowNo,
            medicineName: medName || "(Unnamed)",
            batch: r.batch || "",
            errors: rowErrors,
          });
          persistedLineDocs.push({
            ...scope,
            invoiceId: invoice._id,
            rowNumber: rowNo,
            medicineName: medName || "Invalid Item",
            rawMedicineName: r.rawMedicineName || medName,
            batch: String(r.batch || "").trim(),
            expiry: parsedExpiry,
            purchaseQty: Number.isFinite(pQty) ? pQty : null,
            freeQty: fQty,
            purchaseRate: Number.isFinite(rate) ? rate : null,
            mrp: mrpVal,
            status: "Failed",
            errorMessage: rowErrors.join("; "),
          });
          continue;
        }

        const unit = String(r.unit || "Tablets").trim() || "Tablets";
        const unitsPerStrip = Math.max(1, Number(r.unitsPerStrip) || 1);
        const packTotal = pQty + fQty;
        const stockToAdd =
          ["Strip", "Capsules", "Tablets"].includes(unit) && unitsPerStrip > 1
            ? Math.round(packTotal * unitsPerStrip)
            : Math.round(packTotal);

        const discType =
          r.discountType === "Flat Amount" ? "Flat Amount" : "Percentage";
        const discVal = Number(r.discount) || 0;
        const gstPct =
          r.gst !== "" && r.gst !== null && r.gst !== undefined
            ? Number(r.gst) || 0
            : (Number(r.cgst) || 0) + (Number(r.sgst) || 0);
        const cgstPct =
          r.cgst !== "" && r.cgst !== null && r.cgst !== undefined
            ? Number(r.cgst) || 0
            : round2(gstPct / 2);
        const sgstPct =
          r.sgst !== "" && r.sgst !== null && r.sgst !== undefined
            ? Number(r.sgst) || 0
            : round2(gstPct / 2);

        const gross = pQty * rate;
        const discAmt =
          discType === "Flat Amount" ? discVal : gross * (discVal / 100);
        const taxable = Math.max(0, gross - discAmt);
        const cgstAmt = taxable * (cgstPct / 100);
        const sgstAmt = taxable * (sgstPct / 100);
        const lineFinalAmount = round2(taxable + cgstAmt + sgstAmt);

        totalImportedPurchaseQty += pQty;
        totalImportedFreeQty += fQty;
        totalTaxable += taxable;
        totalDiscount += discAmt;
        totalCgstAmt += cgstAmt;
        totalSgstAmt += sgstAmt;
        totalNetAmt += lineFinalAmount;

        const batchStr = String(r.batch || "").trim();
        const targetVendorName =
          vendorDoc?.vendorName || invoice.vendorName || "Vendor";

        const alreadyInThisInv = await PharmacyInventory.findOne(
          {
            ...scope,
            purchaseInvoiceId: invoice._id,
            name: medName,
            batchNumber: batchStr,
          },
          null,
          { session }
        );

        if (alreadyInThisInv) {
          skippedRows.push({
            rowNumber: rowNo,
            medicineName: medName,
            batch: batchStr,
            reason: "Already imported in this invoice",
          });
          continue;
        }

        let invDoc = null;
        if (
          r.importAction === "link_existing" &&
          r.matchedInventoryId &&
          Types.ObjectId.isValid(r.matchedInventoryId)
        ) {
          const candidate = await PharmacyInventory.findOne(
            { _id: new Types.ObjectId(r.matchedInventoryId), ...scope },
            null,
            { session }
          );
          if (
            candidate &&
            (!candidate.batchNumber ||
              !batchStr ||
              candidate.batchNumber === batchStr)
          ) {
            invDoc = candidate;
          }
        }
        if (!invDoc && batchStr) {
          invDoc = await PharmacyInventory.findOne(
            { ...scope, name: medName, batchNumber: batchStr },
            null,
            { session }
          );
        }

        const ptrVal =
          r.ptr !== "" && r.ptr !== null && r.ptr !== undefined
            ? Number(r.ptr)
            : rate > 0
              ? rate
              : null;
        const ptcVal =
          r.ptc !== "" && r.ptc !== null && r.ptc !== undefined
            ? Number(r.ptc)
            : mrpVal !== null && mrpVal > 0
              ? mrpVal
              : null;
        const resolvedGenericName = String(
          r.genericName || r.salt || ""
        ).trim();
        const resolvedSchedule =
          String(r.scheduleCategory || "General").trim() || "General";

        if (invDoc) {
          invDoc.stock = (Number(invDoc.stock) || 0) + stockToAdd;
          invDoc.buyingPrice = rate || invDoc.buyingPrice;
          if (mrpVal !== null && mrpVal > 0) invDoc.sellingPrice = mrpVal;
          if (ptrVal !== null) invDoc.ptr = ptrVal;
          if (ptcVal !== null) invDoc.ptc = ptcVal;
          if (parsedExpiry && !invDoc.expiryDate) {
            invDoc.expiryDate = parsedExpiry;
          }
          if (r.salt && !invDoc.salt) invDoc.salt = String(r.salt).trim();
          if (resolvedGenericName && !invDoc.genericName) {
            invDoc.genericName = resolvedGenericName;
          }
          if (r.scheduleCategory) {
            invDoc.scheduleCategory = resolvedSchedule;
          }
          if (r.hsnCode && !invDoc.hsnCode) {
            invDoc.hsnCode = String(r.hsnCode).trim();
          }
          if (r.manufacturer && !invDoc.manufacturer) {
            invDoc.manufacturer = String(r.manufacturer).trim();
          }
          if (r.packSize && !invDoc.packSize) {
            invDoc.packSize = String(r.packSize).trim();
          }
          invDoc.cgstPercent = cgstPct;
          invDoc.sgstPercent = sgstPct;
          invDoc.purchaseQty = (Number(invDoc.purchaseQty) || 0) + pQty;
          invDoc.freeQty = (Number(invDoc.freeQty) || 0) + fQty;
          invDoc.purchaseInvoiceId = invoice._id as Types.ObjectId;
          invDoc.vendorName = targetVendorName;
          if (vendorDoc) invDoc.vendorId = vendorDoc._id as Types.ObjectId;
          await invDoc.save({ session });
        } else {
          const [createdInv] = await PharmacyInventory.create(
            [
              {
                ...scope,
                name: medName,
                salt: String(r.salt || resolvedGenericName).trim(),
                genericName: resolvedGenericName,
                category: String(r.category || "General").trim() || "General",
                scheduleCategory: resolvedSchedule,
                manufacturer: String(r.manufacturer || "").trim(),
                packSize: String(r.packSize || "").trim(),
                hsnCode: String(r.hsnCode || "").trim(),
                unit,
                unitsPerStrip,
                stock: stockToAdd,
                buyingPrice: rate,
                sellingPrice: mrpVal !== null && mrpVal > 0 ? mrpVal : rate,
                ptr: ptrVal,
                ptc: ptcVal,
                cgstPercent: cgstPct,
                sgstPercent: sgstPct,
                batchNumber: batchStr,
                expiryDate: parsedExpiry,
                mfgDate: parsedMfg,
                purchaseDate: invoice.invoiceDate || new Date(),
                purchaseQty: pQty,
                freeQty: fQty,
                discountType: discType,
                discountValue: discVal,
                purchaseInvoiceId: invoice._id as Types.ObjectId,
                vendorId: vendorDoc ? (vendorDoc._id as Types.ObjectId) : null,
                vendorName: targetVendorName,
                createdBy: new Types.ObjectId(userId),
              },
            ],
            { session }
          );
          invDoc = createdInv;
        }

        importedItems.push({
          rowNumber: rowNo,
          medicineName: medName,
          batch: batchStr,
          stockAdded: stockToAdd,
          unit,
          inventoryId: invDoc._id.toString(),
          amount: lineFinalAmount,
        });

        persistedLineDocs.push({
          ...scope,
          invoiceId: invoice._id,
          rowNumber: rowNo,
          medicineName: medName,
          rawMedicineName: r.rawMedicineName || medName,
          salt: String(r.salt || resolvedGenericName).trim(),
          genericName: resolvedGenericName,
          category: String(r.category || "General").trim(),
          scheduleCategory: resolvedSchedule,
          manufacturer: String(r.manufacturer || "").trim(),
          packSize: String(r.packSize || "").trim(),
          unit,
          unitsPerStrip,
          hsnCode: String(r.hsnCode || "").trim(),
          batch: batchStr,
          expiryRaw: String(r.expiryRaw || ""),
          expiry: parsedExpiry,
          mfgDate: parsedMfg,
          purchaseQty: pQty,
          freeQty: fQty,
          totalQty: packTotal,
          purchaseRate: rate,
          ptr: ptrVal,
          ptc: ptcVal,
          mrp: mrpVal,
          gst: gstPct,
          cgst: cgstPct,
          sgst: sgstPct,
          discount: discVal,
          discountType: discType,
          amount: lineFinalAmount,
          confidence: Number(r.confidence) || 0,
          fieldConfidence: r.fieldConfidence || {},
          warnings: Array.isArray(r.warnings) ? r.warnings : [],
          originalExtracted: r.originalExtracted || null,
          matchedInventoryId:
            r.matchedInventoryId && Types.ObjectId.isValid(r.matchedInventoryId)
              ? new Types.ObjectId(r.matchedInventoryId)
              : null,
          importAction: r.importAction || "create_new",
          inventoryId: invDoc._id,
          status: "Imported",
        });
      }

      if (persistedLineDocs.length > 0) {
        await PurchaseInvoiceMedicine.deleteMany(
          { invoiceId: invoice._id, ...scope },
          { session }
        );
        await PurchaseInvoiceMedicine.insertMany(persistedLineDocs, {
          session,
        });
      }

      invoice.totalMedicines = rowsInput.length;
      invoice.importedMedicines = importedItems.length;
      invoice.skippedMedicines = skippedRows.length;
      invoice.failedMedicines = failedRows.length;
      invoice.remainingMedicines = Math.max(
        0,
        rowsInput.length - importedItems.length - skippedRows.length
      );
      invoice.purchaseQty = totalImportedPurchaseQty;
      invoice.freeQty = totalImportedFreeQty;
      if (!invoice.taxableAmount && totalTaxable > 0) {
        invoice.taxableAmount = round2(totalTaxable);
      }
      if (!invoice.discountAmount && totalDiscount > 0) {
        invoice.discountAmount = round2(totalDiscount);
      }
      if (!invoice.cgst && totalCgstAmt > 0) {
        invoice.cgst = round2(totalCgstAmt);
      }
      if (!invoice.sgst && totalSgstAmt > 0) {
        invoice.sgst = round2(totalSgstAmt);
      }
      if (!invoice.grandTotal && totalNetAmt > 0) {
        invoice.grandTotal = round2(totalNetAmt);
      }

      if (importedItems.length === 0 && failedRows.length > 0) {
        invoice.status = "Pending";
      } else if (
        failedRows.length > 0 ||
        (skippedRows.length > 0 && importedItems.length > 0)
      ) {
        invoice.status =
          importedItems.length > 0 ? "Partially Imported" : "Pending";
      } else {
        invoice.status = "Completed";
      }

      if (uploadedImageKit) {
        invoice.pdfFileId = uploadedImageKit.fileId;
        invoice.pdfFilePath = uploadedImageKit.filePath;
        invoice.pdfUrl = uploadedImageKit.url;
        invoice.pdfFileName =
          uploadedImageKit.name || invoice.uploadedPDF?.originalName || "";
        invoice.pdfSizeBytes =
          uploadedImageKit.size || invoice.uploadedPDF?.size || 0;
      }

      await invoice.save({ session });

      if (
        vendorDoc &&
        invoice.extractionMeta?.columnMappings &&
        Object.keys(invoice.extractionMeta.columnMappings).length > 0
      ) {
        vendorDoc.invoiceFormatProfile = {
          columnMappings: {
            ...(vendorDoc.invoiceFormatProfile?.columnMappings || {}),
            ...invoice.extractionMeta.columnMappings,
          },
          confirmedCount:
            (vendorDoc.invoiceFormatProfile?.confirmedCount || 0) + 1,
          lastHeaders: invoice.extractionMeta.detectedHeaders || [],
          lastInvoiceNumber: invoice.invoiceNumber || "",
          updatedAt: new Date(),
        };
        await vendorDoc.save({ session });
      }

      await writeBranchAuditLog({
        req,
        action: "PURCHASE_INVOICE_IMPORTED",
        entityType: "PurchaseInvoice",
        entityId: invoice._id.toString(),
        metadata: {
          invoiceNumber: invoice.invoiceNumber,
          importedCount: importedItems.length,
          skippedCount: skippedRows.length,
          failedCount: failedRows.length,
          status: invoice.status,
          cloudStorageStatus: cloudStorage.status,
        },
        session,
      });

      updatedInvoiceData = {
        ...invoice.toObject(),
        id: invoice._id.toString(),
      };
    });

    if (uploadedLocalPathToCleanup) {
      cleanupUploadedFile(uploadedLocalPathToCleanup);
    }
  } catch (txErr) {
    if (uploadedImageKit?.fileId) {
      await deleteImageKitFile(uploadedImageKit.fileId);
    }
    throw txErr;
  } finally {
    await session.endSession();
  }

  res.json({
    ok: true,
    summary: {
      importedCount: importedItems.length,
      skippedCount: skippedRows.length,
      failedCount: failedRows.length,
      importedItems,
      skippedRows,
      failedRows,
    },
    invoice: updatedInvoiceData,
    cloudStorage,
  });
}

export async function listPurchaseInvoices(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  await connectDB();

  const invoices = await PurchaseInvoice.find({
    tenantId: new Types.ObjectId(tenantId),
    branchId: new Types.ObjectId(branchId),
  })
    .sort({ createdAt: -1 })
    .lean();

  res.json({
    ok: true,
    invoices: invoices.map((inv) => ({
      ...inv,
      id: inv._id.toString(),
    })),
  });
}

export async function getPurchaseInvoiceDetail(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  const { id } = req.params;
  if (!Types.ObjectId.isValid(id)) {
    throw new HttpError(400, "Invalid purchase invoice ID.");
  }

  await connectDB();
  const isMaster =
    req.access?.user.role === "HQ_ADMIN" ||
    req.access?.user.role === "SUPER_ADMIN";

  const invoiceScope = isMaster
    ? { _id: new Types.ObjectId(id), tenantId: new Types.ObjectId(tenantId) }
    : {
        _id: new Types.ObjectId(id),
        tenantId: new Types.ObjectId(tenantId),
        branchId: new Types.ObjectId(branchId),
      };

  const invoice = await PurchaseInvoice.findOne(invoiceScope).lean();
  if (!invoice) {
    throw new HttpError(404, "Purchase invoice not found.");
  }

  const medicines = await PurchaseInvoiceMedicine.find({
    invoiceId: invoice._id,
    tenantId: new Types.ObjectId(tenantId),
  })
    .sort({ rowNumber: 1 })
    .lean();

  res.json({
    ok: true,
    invoice: { ...invoice, id: invoice._id.toString() },
    medicines: medicines.map((m) => ({ ...m, id: m._id.toString() })),
  });
}

export async function deletePurchaseInvoice(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  const { id } = req.params;
  if (!Types.ObjectId.isValid(id)) {
    throw new HttpError(400, "Invalid purchase invoice ID.");
  }

  await connectDB();
  const scope = {
    tenantId: new Types.ObjectId(tenantId),
    branchId: new Types.ObjectId(branchId),
  };

  const invoice = await PurchaseInvoice.findOne({
    _id: new Types.ObjectId(id),
    ...scope,
  });
  if (!invoice) {
    throw new HttpError(404, "Purchase invoice not found.");
  }
  if (
    invoice.status === "Completed" ||
    invoice.status === "Partially Imported"
  ) {
    throw new HttpError(
      400,
      "Cannot delete an invoice whose items have already been imported into inventory."
    );
  }

  await PurchaseInvoiceMedicine.deleteMany({
    invoiceId: invoice._id,
    ...scope,
  });
  await invoice.deleteOne();

  if (invoice.uploadedPDF?.storagePath) {
    const filePath = path.resolve(
      getUploadsRootDir(),
      invoice.uploadedPDF.storagePath
    );
    if (filePath.startsWith(getUploadsRootDir())) {
      cleanupUploadedFile(filePath);
    }
  }
  if (invoice.pdfFileId) {
    await deleteImageKitFile(invoice.pdfFileId);
  }

  await writeBranchAuditLog({
    req,
    action: "PURCHASE_INVOICE_DELETED",
    entityType: "PurchaseInvoice",
    entityId: id,
    metadata: { invoiceNumber: invoice.invoiceNumber },
  });

  res.json({ ok: true, message: "Pending invoice deleted." });
}

// 6. VENDOR RETURNS (RTV - RETURN TO VENDOR)

export async function listVendorReturns(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  await connectDB();

  const returns = await VendorReturn.find({
    tenantId: new Types.ObjectId(tenantId),
    branchId: new Types.ObjectId(branchId),
  })
    .sort({ createdAt: -1 })
    .lean();

  res.json({
    ok: true,
    returns: returns.map((r) => ({ ...r, id: r._id.toString() })),
  });
}

const createVendorReturnSchema = z.object({
  vendorId: z.string().trim().min(1, "Select a vendor."),
  invoiceNo: z.string().trim().max(80).optional(),
  reason: z.string().trim().max(240).optional(),
  items: z
    .array(
      z.object({
        inventoryId: z.string().trim().min(1),
        qty: z.coerce.number().int().min(1),
      })
    )
    .min(1, "Add at least one medicine item to return."),
});

export async function createVendorReturn(req: Request, res: Response) {
  const { userId, tenantId, branchId, impersonatedBy } =
    requireBranchOperationIds(req);
  const parsed = createVendorReturnSchema.parse(req.body);
  if (!Types.ObjectId.isValid(parsed.vendorId)) {
    throw new HttpError(400, "Invalid vendor ID.");
  }

  await connectDB();
  const tenantObjId = new Types.ObjectId(tenantId);
  const branchObjId = new Types.ObjectId(branchId);

  let createdReturnPayload: Record<string, unknown> | null = null;
  const session = await mongoose.startSession();

  try {
    await session.withTransaction(async () => {
      const [branch, vendor] = await Promise.all([
        Branch.findOne(
          { _id: branchObjId, tenantId: tenantObjId },
          null,
          { session }
        ).lean(),
        Vendor.findOne(
          {
            _id: new Types.ObjectId(parsed.vendorId),
            tenantId: tenantObjId,
            branchId: branchObjId,
          },
          null,
          { session }
        ).lean(),
      ]);

      if (!branch) throw new HttpError(404, "Branch not found.");
      if (!vendor) throw new HttpError(404, "Vendor not found.");

      const returnItems = [];
      let totalReturnAmount = 0;

      for (const line of parsed.items) {
        if (!Types.ObjectId.isValid(line.inventoryId)) {
          throw new HttpError(400, "Invalid inventory item ID.");
        }
        const invObjId = new Types.ObjectId(line.inventoryId);
        const invDoc = await PharmacyInventory.findOne(
          { _id: invObjId, tenantId: tenantObjId, branchId: branchObjId },
          null,
          { session }
        );
        if (!invDoc) {
          throw new HttpError(404, "Selected inventory batch not found.");
        }

        const updatedInv = await PharmacyInventory.findOneAndUpdate(
          {
            _id: invObjId,
            tenantId: tenantObjId,
            branchId: branchObjId,
            stock: { $gte: line.qty },
          },
          { $inc: { stock: -line.qty } },
          { new: true, session }
        );

        if (!updatedInv) {
          throw new HttpError(
            409,
            `Insufficient stock to return ${invDoc.name}. Available: ${invDoc.stock} units, requested: ${line.qty} units.`
          );
        }

        const nextStatus = computeInventoryStatus(
          updatedInv.stock,
          updatedInv.minStockAlertLevel
        );
        if (updatedInv.status !== nextStatus) {
          await PharmacyInventory.updateOne(
            { _id: updatedInv._id },
            { $set: { status: nextStatus } },
            { session }
          );
        }

        const ups = Math.max(1, Number(invDoc.unitsPerStrip) || 1);
        const unitCost = round2((Number(invDoc.buyingPrice) || 0) / ups);
        const gstPct = round2(
          (Number(invDoc.cgstPercent) || 0) + (Number(invDoc.sgstPercent) || 0)
        );
        const lineAmt = round2(line.qty * unitCost * (1 + gstPct / 100));
        totalReturnAmount = round2(totalReturnAmount + lineAmt);

        returnItems.push({
          inventoryId: invObjId,
          medicineName: invDoc.name,
          batchNumber: invDoc.batchNumber || "",
          qty: line.qty,
          deductedStockUnits: line.qty,
          unitRate: unitCost,
          gstPercent: gstPct,
          returnAmount: lineAmt,
        });
      }

      const returnNo = await generateNextDocNumber({
        tenantId: tenantObjId,
        branchId: branchObjId,
        branchCode: branch.code || "BR",
        docType: "RTV",
        prefix: "RTV",
        session,
      });

      const [created] = await VendorReturn.create(
        [
          {
            tenantId: tenantObjId,
            branchId: branchObjId,
            returnNo,
            vendorId: vendor._id,
            vendorName: vendor.vendorName,
            invoiceNo: parsed.invoiceNo || "",
            items: returnItems,
            totalReturnAmount,
            reason: parsed.reason || "Near Expiry / Damaged Stock",
            status: "COMPLETED",
            createdBy: new Types.ObjectId(userId),
            impersonatedBy: impersonatedBy
              ? new Types.ObjectId(impersonatedBy)
              : null,
          },
        ],
        { session }
      );

      await writeBranchAuditLog({
        req,
        action: "VENDOR_RETURN_CREATED",
        entityType: "VendorReturn",
        entityId: created._id.toString(),
        metadata: {
          returnNo,
          vendorName: vendor.vendorName,
          totalReturnAmount,
          itemCount: returnItems.length,
        },
        session,
      });

      createdReturnPayload = {
        ...created.toObject(),
        id: created._id.toString(),
      };
    });
  } finally {
    await session.endSession();
  }

  res.status(201).json({ ok: true, vendorReturn: createdReturnPayload });
}

// 7. COLLECTIONS & PROFITABILITY ANALYTICS

export async function getPharmacyCollections(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  await connectDB();

  let start = getIstStartOfDay();
  let end = new Date();
  end.setHours(23, 59, 59, 999);

  if (typeof req.query.startDate === "string" && req.query.startDate) {
    const parsedStart = new Date(req.query.startDate);
    if (!Number.isNaN(parsedStart.getTime())) {
      parsedStart.setHours(0, 0, 0, 0);
      start = parsedStart;
    }
  }
  if (typeof req.query.endDate === "string" && req.query.endDate) {
    const parsedEnd = new Date(req.query.endDate);
    if (!Number.isNaN(parsedEnd.getTime())) {
      parsedEnd.setHours(23, 59, 59, 999);
      end = parsedEnd;
    }
  }

  const scope = {
    tenantId: new Types.ObjectId(tenantId),
    branchId: new Types.ObjectId(branchId),
    createdAt: { $gte: start, $lte: end },
  };

  const [bills, vendorReturns] = await Promise.all([
    PharmacyBill.find(scope).sort({ createdAt: -1 }).lean(),
    VendorReturn.find(scope).sort({ createdAt: -1 }).lean(),
  ]);

  let totalGrossSales = 0;
  let cashAmount = 0;
  let upiAmount = 0;
  let cardAmount = 0;
  let onlineAmount = 0;
  let cogs = 0;

  const itemStats = new Map<
    string,
    { medicineName: string; quantity: number; totalRevenue: number }
  >();

  for (const bill of bills) {
    const amt = Number(bill.grandTotal) || 0;
    totalGrossSales = round2(totalGrossSales + amt);
    cogs = round2(cogs + (Number(bill.cogsTotal) || 0));

    if (bill.paymentMode === "CASH") cashAmount = round2(cashAmount + amt);
    else if (bill.paymentMode === "UPI") upiAmount = round2(upiAmount + amt);
    else if (bill.paymentMode === "CARD") cardAmount = round2(cardAmount + amt);
    else onlineAmount = round2(onlineAmount + amt);

    for (const item of bill.items || []) {
      const key = item.medicineName;
      const prev = itemStats.get(key) ?? {
        medicineName: key,
        quantity: 0,
        totalRevenue: 0,
      };
      prev.quantity += Number(item.qty) || 0;
      prev.totalRevenue = round2(
        prev.totalRevenue + (Number(item.lineTotal) || 0)
      );
      itemStats.set(key, prev);
    }
  }

  const totalVendorReturnsValue = round2(
    vendorReturns.reduce(
      (sum, r) => sum + (Number(r.totalReturnAmount) || 0),
      0
    )
  );
  const netCollection = round2(totalGrossSales);
  const grossProfit = round2(netCollection - cogs);

  const topSellingItems = Array.from(itemStats.values())
    .sort((a, b) => b.quantity - a.quantity || b.totalRevenue - a.totalRevenue)
    .slice(0, 8);

  const recentTransactions = bills.slice(0, 15).map((b) => ({
    id: b._id.toString(),
    billNo: b.billNo,
    patientName: b.patientName,
    paymentMode: b.paymentMode,
    amount: b.grandTotal,
    createdAt: b.createdAt,
  }));

  res.json({
    ok: true,
    summary: {
      totalGrossSales,
      totalReturnsRefunded: 0,
      totalVendorReturnsValue,
      netCollection,
      cashAmount,
      upiAmount,
      cardAmount,
      onlineAmount,
      cogs,
      grossProfit,
      billCount: bills.length,
    },
    topSellingItems,
    recentTransactions,
    bills: bills.map((b) => ({
      id: b._id.toString(),
      billNo: b.billNo,
      patientName: b.patientName,
      doctorName: b.doctorName,
      paymentMode: b.paymentMode,
      grandTotal: b.grandTotal,
      cogsTotal: b.cogsTotal,
      createdAt: b.createdAt,
    })),
    vendorReturns: vendorReturns.map((r) => ({
      id: r._id.toString(),
      returnNo: r.returnNo,
      vendorName: r.vendorName,
      totalReturnAmount: r.totalReturnAmount,
      createdAt: r.createdAt,
    })),
  });
}

// 8. WEEKLY CSV EXPORTS (OUTLET SCOPED)

export async function exportWeeklyInventoryCsv(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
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

export async function exportWeeklyBillingCsv(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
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
