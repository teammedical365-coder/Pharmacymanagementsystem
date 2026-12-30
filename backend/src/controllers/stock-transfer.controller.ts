import type { Request, Response } from "express";
import mongoose, { type ClientSession, Types } from "mongoose";
import { z } from "zod";
import { connectDB } from "../config/db.js";
import { HttpError } from "../middleware/error.middleware.js";
import { Branch, type IBranch } from "../models/Branch.js";
import {
  PharmacyInventory,
  computeInventoryStatus,
} from "../models/PharmacyInventory.js";
import {
  STOCK_TRANSFER_STATUSES,
  StockTransfer,
  type IStockTransfer,
  type IStockTransferItem,
  type ITransferBranchSnapshot,
  type StockTransferStatus,
} from "../models/StockTransfer.js";
import { generateNextDocNumber } from "../utils/counter.js";
import {
  requireBranchOperationIds,
  writeBranchAuditLog,
} from "../utils/hq-helpers.js";

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function escapeRegExp(val: string): string {
  return val.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function serializeBranchSnapshot(
  b: Pick<
    IBranch,
    | "name"
    | "code"
    | "address"
    | "phone"
    | "gstin"
    | "pharmacyRegistrationNumber"
    | "drugLicense20B"
    | "drugLicense21B"
  >
): ITransferBranchSnapshot {
  return {
    name: b.name || "",
    code: b.code || "",
    address: b.address || "",
    phone: b.phone || "",
    gstin: b.gstin || "",
    pharmacyRegistrationNumber: b.pharmacyRegistrationNumber || "",
    drugLicense20B: b.drugLicense20B || "",
    drugLicense21B: b.drugLicense21B || "",
  };
}

function serializeTransfer(
  doc: Omit<IStockTransfer, "_id"> & { _id: Types.ObjectId }
) {
  return {
    id: doc._id.toString(),
    tenantId: doc.tenantId.toString(),
    transferNo: doc.transferNo,
    fromBranchId: doc.fromBranchId.toString(),
    toBranchId: doc.toBranchId.toString(),
    fromBranchSnapshot: doc.fromBranchSnapshot,
    toBranchSnapshot: doc.toBranchSnapshot,
    items: (doc.items || []).map((item) => ({
      ...item,
      sourceInventoryId: item.sourceInventoryId?.toString() ?? "",
    })),
    totalUnits: doc.totalUnits,
    totalValuePtr: doc.totalValuePtr,
    totalValueMrp: doc.totalValueMrp,
    status: doc.status,
    notes: doc.notes || "",
    resolutionNote: doc.resolutionNote || "",
    dispatchedBy: {
      userId: doc.dispatchedBy?.userId?.toString() ?? null,
      name: doc.dispatchedBy?.name || "",
      email: doc.dispatchedBy?.email || "",
    },
    dispatchedAt: doc.dispatchedAt,
    resolvedBy: doc.resolvedBy
      ? {
          userId: doc.resolvedBy.userId?.toString() ?? null,
          name: doc.resolvedBy.name || "",
          email: doc.resolvedBy.email || "",
        }
      : { userId: null, name: "", email: "" },
    resolvedAt: doc.resolvedAt ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function assertHqOrSuperAdmin(req: Request): void {
  const effectiveRole = req.access?.session.role ?? req.access?.user.role;
  if (effectiveRole !== "HQ_ADMIN" && effectiveRole !== "SUPER_ADMIN") {
    throw new HttpError(
      403,
      "Only Main Branch HQ administrators can manage outgoing stock dispatches."
    );
  }
}

function assertDestinationBranchReceiver(
  req: Request,
  activeBranchId: string,
  targetBranchId: string
): void {
  const userRole = req.access?.user.role;
  const sessionRole = req.access?.session.role ?? userRole;
  const isDestBranchRole =
    userRole === "BRANCH_MANAGER" || userRole === "PHARMACIST";
  const isImpersonatedDestBranch =
    Boolean(req.access?.session.impersonatedBy) &&
    sessionRole === "BRANCH_MANAGER" &&
    activeBranchId === targetBranchId;
  const isSuperAdminAtDest =
    userRole === "SUPER_ADMIN" && activeBranchId === targetBranchId;

  if (
    !(
      (isDestBranchRole && activeBranchId === targetBranchId) ||
      isImpersonatedDestBranch ||
      isSuperAdminAtDest
    )
  ) {
    throw new HttpError(
      403,
      "Only authenticated staff assigned to the destination sub-branch (or Super Admin impersonating it) can accept or reject this transfer."
    );
  }
}

async function restoreTransferStockToSource(
  transfer: IStockTransfer,
  session: ClientSession,
  actorUserId: Types.ObjectId
): Promise<void> {
  const tenantObjId = transfer.tenantId;
  const fromBranchObjId = transfer.fromBranchId;

  for (const item of transfer.items) {
    const qty = Math.max(0, Math.round(Number(item.quantityUnits) || 0));
    if (qty <= 0) continue;

    const restored = await PharmacyInventory.findOneAndUpdate(
      {
        _id: item.sourceInventoryId,
        tenantId: tenantObjId,
        branchId: fromBranchObjId,
      },
      { $inc: { stock: qty } },
      { new: true, session }
    );

    if (restored) {
      const nextStatus = computeInventoryStatus(
        restored.stock,
        restored.minStockAlertLevel
      );
      if (restored.status !== nextStatus) {
        await PharmacyInventory.updateOne(
          { _id: restored._id },
          { $set: { status: nextStatus } },
          { session }
        );
      }
    } else {
      // Recreate batch cleanly from frozen snapshot if original source batch row was removed
      await PharmacyInventory.create(
        [
          {
            tenantId: tenantObjId,
            branchId: fromBranchObjId,
            name: item.medicineName,
            salt: item.salt || item.genericName || "",
            genericName: item.genericName || item.salt || "",
            category: item.category || "General",
            scheduleCategory: item.scheduleCategory || "General",
            manufacturer: item.manufacturer || "",
            packSize: item.packSize || "",
            stock: qty,
            unit: item.unit || "Tablets",
            unitsPerStrip: Math.max(1, Number(item.unitsPerStrip) || 1),
            buyingPrice: Number(item.buyingPrice) || 0,
            sellingPrice: Number(item.sellingPrice) || Number(item.mrp) || 0,
            ptr: item.ptr ?? null,
            ptc: item.ptc ?? null,
            cgstPercent: Number(item.cgstPercent) || 0,
            sgstPercent: Number(item.sgstPercent) || 0,
            hsnCode: item.hsnCode || "",
            minStockAlertLevel: Number(item.minStockAlertLevel) || 50,
            batchNumber: item.batchNo || "",
            expiryDate: item.expiryDate ?? null,
            mfgDate: item.mfgDate ?? null,
            purchaseDate: transfer.dispatchedAt || new Date(),
            isMultiDose: Boolean(item.isMultiDose),
            packVolume: Math.max(1, Number(item.packVolume) || 1),
            volumeUnit: item.volumeUnit || "ml",
            billingType: item.billingType || "FULL_UNIT",
            createdBy: actorUserId,
          },
        ],
        { session }
      );
    }
  }
}

const createStockTransferSchema = z.object({
  toBranchId: z.string().trim().min(1, "Select a destination sub-branch."),
  notes: z.string().trim().max(500).optional(),
  items: z
    .array(
      z.object({
        sourceInventoryId: z.string().trim().min(1),
        quantityUnits: z
          .number()
          .int("Transfer quantity must be a whole number of units.")
          .min(1, "Transfer quantity must be at least 1 unit."),
      })
    )
    .min(1, "Add at least one medicine batch to transfer.")
    .max(100, "Maximum 100 batch lines allowed per challan."),
});

const resolveNoteSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

// 1. GET /api/v1/stock-transfers/options (HQ_ADMIN | SUPER_ADMIN)
export async function getStockTransferOptions(req: Request, res: Response) {
  assertHqOrSuperAdmin(req);
  const { tenantId } = requireBranchOperationIds(req);
  await connectDB();

  const tenantObjId = new Types.ObjectId(tenantId);
  const now = new Date();
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

  const mainBranch = await Branch.findOne({
    tenantId: tenantObjId,
    isMainBranch: true,
    status: "ACTIVE",
  }).lean();

  if (!mainBranch) {
    throw new HttpError(
      404,
      "No active Main HQ branch found for this organization."
    );
  }

  const invQuery: Record<string, unknown> = {
    tenantId: tenantObjId,
    branchId: mainBranch._id,
    stock: { $gt: 0 },
    $or: [{ expiryDate: null }, { expiryDate: { $gt: now } }],
  };

  if (q) {
    const rx = new RegExp(escapeRegExp(q), "i");
    invQuery.$and = [
      {
        $or: [
          { name: rx },
          { salt: rx },
          { genericName: rx },
          { batchNumber: rx },
          { manufacturer: rx },
          { hsnCode: rx },
        ],
      },
    ];
  }

  const [subBranches, batches] = await Promise.all([
    Branch.find({
      tenantId: tenantObjId,
      status: "ACTIVE",
      _id: { $ne: mainBranch._id },
    })
      .sort({ name: 1 })
      .lean(),
    PharmacyInventory.find(invQuery)
      .sort({ name: 1, expiryDate: 1 })
      .limit(250)
      .lean(),
  ]);

  res.json({
    ok: true,
    fromBranch: {
      id: mainBranch._id.toString(),
      name: mainBranch.name,
      code: mainBranch.code,
    },
    subBranches: subBranches.map((b) => ({
      id: b._id.toString(),
      name: b.name,
      code: b.code,
      address: b.address || "",
      phone: b.phone || "",
      gstin: b.gstin || "",
    })),
    batches: batches.map((item) => {
      const ups = Math.max(1, Number(item.unitsPerStrip) || 1);
      const packBuying = Number(item.buyingPrice) || 0;
      const packSelling = Number(item.sellingPrice) || 0;
      const packPtr =
        item.ptr !== null && item.ptr !== undefined
          ? Number(item.ptr)
          : packBuying;
      return {
        id: item._id.toString(),
        name: item.name,
        salt: item.salt || "",
        genericName: item.genericName || item.salt || "",
        category: item.category || "General",
        scheduleCategory: item.scheduleCategory || "General",
        manufacturer: item.manufacturer || "",
        packSize: item.packSize || "",
        hsnCode: item.hsnCode || "",
        unit: item.unit || "Tablets",
        unitsPerStrip: ups,
        stock: item.stock,
        batchNumber: item.batchNumber || "",
        expiryDate: item.expiryDate ?? null,
        ptr: packPtr,
        ptc: item.ptc ?? packSelling,
        mrp: packSelling,
        buyingPrice: packBuying,
        sellingPrice: packSelling,
        cgstPercent: Number(item.cgstPercent) || 0,
        sgstPercent: Number(item.sgstPercent) || 0,
        unitPtr: round2(packPtr / ups),
        unitMrp: round2(packSelling / ups),
      };
    }),
  });
}

// 2. POST /api/v1/stock-transfers (HQ_ADMIN | SUPER_ADMIN)
export async function createStockTransfer(req: Request, res: Response) {
  assertHqOrSuperAdmin(req);
  const { userId, tenantId } = requireBranchOperationIds(req);
  const parsed = createStockTransferSchema.parse(req.body);

  if (!Types.ObjectId.isValid(parsed.toBranchId)) {
    throw new HttpError(400, "Invalid destination branch ID.");
  }

  // Reject duplicate batch selections in same payload
  const seenIds = new Set<string>();
  for (const row of parsed.items) {
    if (!Types.ObjectId.isValid(row.sourceInventoryId)) {
      throw new HttpError(400, "Invalid source inventory batch identifier.");
    }
    if (seenIds.has(row.sourceInventoryId)) {
      throw new HttpError(
        400,
        "Duplicate medicine batch selected in transfer. Combine quantities into a single row."
      );
    }
    seenIds.add(row.sourceInventoryId);
  }

  await connectDB();
  const tenantObjId = new Types.ObjectId(tenantId);
  const toBranchObjId = new Types.ObjectId(parsed.toBranchId);
  const actorObjId = new Types.ObjectId(userId);
  const now = new Date();

  const [fromBranch, toBranch] = await Promise.all([
    Branch.findOne({
      tenantId: tenantObjId,
      isMainBranch: true,
      status: "ACTIVE",
    }).lean(),
    Branch.findOne({
      _id: toBranchObjId,
      tenantId: tenantObjId,
    }).lean(),
  ]);

  if (!fromBranch) {
    throw new HttpError(
      404,
      "Active Main HQ sender branch not found for this organization."
    );
  }
  if (!toBranch) {
    throw new HttpError(404, "Destination sub-branch not found.");
  }
  if (toBranch.status !== "ACTIVE") {
    throw new HttpError(
      400,
      `Destination sub-branch ${toBranch.code} is currently ${toBranch.status.toLowerCase()}.`
    );
  }
  if (toBranch._id.equals(fromBranch._id)) {
    throw new HttpError(
      400,
      "Destination sub-branch must be different from the sender Main HQ branch."
    );
  }

  const session = await mongoose.startSession();
  let createdTransfer: ReturnType<typeof serializeTransfer> | null = null;

  try {
    await session.withTransaction(async () => {
      const transferNo = await generateNextDocNumber({
        tenantId: tenantObjId,
        branchId: fromBranch._id,
        branchCode: fromBranch.code,
        docType: "TRF_CHALLAN",
        prefix: "TRF",
        session,
        date: now,
      });

      const transferItems: IStockTransferItem[] = [];
      let totalUnits = 0;
      let totalValuePtr = 0;
      let totalValueMrp = 0;

      for (const line of parsed.items) {
        const invObjId = new Types.ObjectId(line.sourceInventoryId);
        const srcDoc = await PharmacyInventory.findOne(
          {
            _id: invObjId,
            tenantId: tenantObjId,
            branchId: fromBranch._id,
          },
          null,
          { session }
        );

        if (!srcDoc) {
          throw new HttpError(
            404,
            "Selected source medicine batch no longer exists in Main Branch inventory."
          );
        }

        if (srcDoc.expiryDate && srcDoc.expiryDate <= now) {
          throw new HttpError(
            400,
            `Cannot transfer expired batch: ${srcDoc.name} (Batch ${srcDoc.batchNumber || "N/A"}).`
          );
        }

        const updatedSrc = await PharmacyInventory.findOneAndUpdate(
          {
            _id: invObjId,
            tenantId: tenantObjId,
            branchId: fromBranch._id,
            stock: { $gte: line.quantityUnits },
          },
          { $inc: { stock: -line.quantityUnits } },
          { new: true, session }
        );

        if (!updatedSrc) {
          throw new HttpError(
            409,
            `Insufficient Main Branch stock for ${srcDoc.name} (Batch ${srcDoc.batchNumber || "N/A"}). Available: ${srcDoc.stock} units, requested: ${line.quantityUnits} units.`
          );
        }

        const nextStatus = computeInventoryStatus(
          updatedSrc.stock,
          updatedSrc.minStockAlertLevel
        );
        if (updatedSrc.status !== nextStatus) {
          await PharmacyInventory.updateOne(
            { _id: updatedSrc._id },
            { $set: { status: nextStatus } },
            { session }
          );
        }

        const ups = Math.max(1, Number(srcDoc.unitsPerStrip) || 1);
        const packBuying = Number(srcDoc.buyingPrice) || 0;
        const packSelling = Number(srcDoc.sellingPrice) || 0;
        const packPtr =
          srcDoc.ptr !== null && srcDoc.ptr !== undefined
            ? Number(srcDoc.ptr)
            : packBuying;
        const packPtc =
          srcDoc.ptc !== null && srcDoc.ptc !== undefined
            ? Number(srcDoc.ptc)
            : packSelling;
        const cgstPct = Number(srcDoc.cgstPercent) || 0;
        const sgstPct = Number(srcDoc.sgstPercent) || 0;
        const gstPct = round2(cgstPct + sgstPct);

        const lineValuePtr = round2((line.quantityUnits * packPtr) / ups);
        const lineValueMrp = round2((line.quantityUnits * packSelling) / ups);

        totalUnits += line.quantityUnits;
        totalValuePtr = round2(totalValuePtr + lineValuePtr);
        totalValueMrp = round2(totalValueMrp + lineValueMrp);

        transferItems.push({
          sourceInventoryId: srcDoc._id as Types.ObjectId,
          medicineName: srcDoc.name,
          salt: srcDoc.salt || "",
          genericName: srcDoc.genericName || srcDoc.salt || "",
          category: srcDoc.category || "General",
          manufacturer: srcDoc.manufacturer || "",
          packSize: srcDoc.packSize || "",
          unit: srcDoc.unit || "Tablets",
          hsnCode: srcDoc.hsnCode || "",
          scheduleCategory: srcDoc.scheduleCategory || "General",
          batchNo: srcDoc.batchNumber || "",
          expiryDate: srcDoc.expiryDate ?? null,
          mfgDate: srcDoc.mfgDate ?? null,
          unitsPerStrip: ups,
          quantityUnits: line.quantityUnits,
          ptr: packPtr,
          ptc: packPtc,
          mrp: packSelling,
          buyingPrice: packBuying,
          sellingPrice: packSelling,
          gstPercent: gstPct,
          cgstPercent: cgstPct,
          sgstPercent: sgstPct,
          minStockAlertLevel: Number(srcDoc.minStockAlertLevel) || 50,
          isMultiDose: Boolean(srcDoc.isMultiDose),
          packVolume: Math.max(1, Number(srcDoc.packVolume) || 1),
          volumeUnit: srcDoc.volumeUnit || "ml",
          billingType: srcDoc.billingType || "FULL_UNIT",
          lineValuePtr,
          lineValueMrp,
        });
      }

      const [created] = await StockTransfer.create(
        [
          {
            tenantId: tenantObjId,
            transferNo,
            fromBranchId: fromBranch._id,
            toBranchId: toBranch._id,
            fromBranchSnapshot: serializeBranchSnapshot(fromBranch),
            toBranchSnapshot: serializeBranchSnapshot(toBranch),
            items: transferItems,
            totalUnits,
            totalValuePtr,
            totalValueMrp,
            status: "IN_TRANSIT",
            notes: parsed.notes || "",
            resolutionNote: "",
            dispatchedBy: {
              userId: actorObjId,
              name: req.access?.user.name || "Unknown",
              email: req.access?.user.email || "",
            },
            dispatchedAt: now,
            resolvedBy: { userId: null, name: "", email: "" },
            resolvedAt: null,
          },
        ],
        { session }
      );

      await writeBranchAuditLog({
        req,
        action: "STOCK_TRANSFER_DISPATCHED",
        entityType: "StockTransfer",
        entityId: created._id.toString(),
        metadata: {
          transferNo: created.transferNo,
          fromBranchId: fromBranch._id.toString(),
          toBranchId: toBranch._id.toString(),
          toBranchCode: toBranch.code,
          itemCount: transferItems.length,
          totalUnits,
          totalValuePtr,
        },
        session,
      });

      createdTransfer = serializeTransfer(created.toObject());
    });
  } finally {
    await session.endSession();
  }

  res.status(201).json({
    ok: true,
    transfer: createdTransfer,
  });
}

// 3. GET /api/v1/stock-transfers (HQ_ADMIN | BRANCH_MANAGER | PHARMACIST | SUPER_ADMIN)
export async function listStockTransfers(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  await connectDB();

  const role = req.access?.session.role ?? req.access?.user.role;
  const isHqOrSuper = role === "HQ_ADMIN" || role === "SUPER_ADMIN";

  const tenantObjId = new Types.ObjectId(tenantId);
  const branchObjId = new Types.ObjectId(branchId);

  const baseScope: Record<string, unknown> = isHqOrSuper
    ? { tenantId: tenantObjId }
    : { tenantId: tenantObjId, toBranchId: branchObjId };

  const queryFilter: Record<string, unknown> = { ...baseScope };

  const statusParam =
    typeof req.query.status === "string" ? req.query.status.trim().toUpperCase() : "";
  if (
    STOCK_TRANSFER_STATUSES.includes(statusParam as StockTransferStatus)
  ) {
    queryFilter.status = statusParam;
  }

  if (
    isHqOrSuper &&
    typeof req.query.toBranchId === "string" &&
    Types.ObjectId.isValid(req.query.toBranchId.trim())
  ) {
    queryFilter.toBranchId = new Types.ObjectId(req.query.toBranchId.trim());
  }

  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (q) {
    const rx = new RegExp(escapeRegExp(q), "i");
    queryFilter.$or = [
      { transferNo: rx },
      { "items.medicineName": rx },
      { "items.batchNo": rx },
      { "toBranchSnapshot.name": rx },
      { "toBranchSnapshot.code": rx },
    ];
  }

  const [transfers, summaryRows] = await Promise.all([
    StockTransfer.find(queryFilter)
      .sort({ createdAt: -1 })
      .limit(200)
      .lean(),
    StockTransfer.aggregate<{
      _id: StockTransferStatus;
      count: number;
      totalUnits: number;
      totalValuePtr: number;
    }>([
      { $match: baseScope },
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
          totalUnits: { $sum: "$totalUnits" },
          totalValuePtr: { $sum: "$totalValuePtr" },
        },
      },
    ]),
  ]);

  let inTransitCount = 0;
  let receivedCount = 0;
  let rejectedCount = 0;
  let cancelledCount = 0;
  let activeUnitsTransferred = 0;
  let activeValuePtr = 0;

  for (const row of summaryRows) {
    if (row._id === "IN_TRANSIT") {
      inTransitCount = row.count;
      activeUnitsTransferred += row.totalUnits;
      activeValuePtr = round2(activeValuePtr + row.totalValuePtr);
    } else if (row._id === "RECEIVED") {
      receivedCount = row.count;
      activeUnitsTransferred += row.totalUnits;
      activeValuePtr = round2(activeValuePtr + row.totalValuePtr);
    } else if (row._id === "REJECTED") {
      rejectedCount = row.count;
    } else if (row._id === "CANCELLED") {
      cancelledCount = row.count;
    }
  }

  res.json({
    ok: true,
    transfers: transfers.map((t) => serializeTransfer(t)),
    summary: {
      inTransitCount,
      receivedCount,
      rejectedCount,
      cancelledCount,
      totalUnitsTransferred: activeUnitsTransferred,
      totalValuePtr: activeValuePtr,
    },
    viewerRole: role,
    activeBranchId: branchId,
  });
}

// 4. GET /api/v1/stock-transfers/:transferId
export async function getStockTransferDetail(req: Request, res: Response) {
  const { tenantId, branchId } = requireBranchOperationIds(req);
  const { transferId } = req.params;
  if (!Types.ObjectId.isValid(transferId)) {
    throw new HttpError(400, "Invalid stock transfer ID.");
  }

  await connectDB();
  const role = req.access?.session.role ?? req.access?.user.role;
  const isHqOrSuper = role === "HQ_ADMIN" || role === "SUPER_ADMIN";

  const query = isHqOrSuper
    ? {
        _id: new Types.ObjectId(transferId),
        tenantId: new Types.ObjectId(tenantId),
      }
    : {
        _id: new Types.ObjectId(transferId),
        tenantId: new Types.ObjectId(tenantId),
        toBranchId: new Types.ObjectId(branchId),
      };

  const doc = await StockTransfer.findOne(query).lean();
  if (!doc) {
    throw new HttpError(404, "Stock transfer challan not found.");
  }

  res.json({
    ok: true,
    transfer: serializeTransfer(doc),
  });
}

// 5. POST /api/v1/stock-transfers/:transferId/receive
export async function receiveStockTransfer(req: Request, res: Response) {
  const { userId, tenantId, branchId } = requireBranchOperationIds(req);
  const { transferId } = req.params;
  if (!Types.ObjectId.isValid(transferId)) {
    throw new HttpError(400, "Invalid stock transfer ID.");
  }

  const parsedBody = resolveNoteSchema.parse(req.body ?? {});
  await connectDB();

  const tenantObjId = new Types.ObjectId(tenantId);
  const branchObjId = new Types.ObjectId(branchId);
  const actorObjId = new Types.ObjectId(userId);
  const transferObjId = new Types.ObjectId(transferId);

  const preCheck = await StockTransfer.findOne({
    _id: transferObjId,
    tenantId: tenantObjId,
  }).lean();
  if (!preCheck) {
    throw new HttpError(404, "Stock transfer challan not found.");
  }

  assertDestinationBranchReceiver(req, branchId, preCheck.toBranchId.toString());

  if (preCheck.status !== "IN_TRANSIT") {
    throw new HttpError(
      409,
      `Transfer ${preCheck.transferNo} has already been ${preCheck.status.toLowerCase()}.`
    );
  }

  const now = new Date();
  const session = await mongoose.startSession();
  let updatedPayload: ReturnType<typeof serializeTransfer> | null = null;

  try {
    await session.withTransaction(async () => {
      const claimed = await StockTransfer.findOneAndUpdate(
        {
          _id: transferObjId,
          tenantId: tenantObjId,
          toBranchId: branchObjId,
          status: "IN_TRANSIT",
        },
        {
          $set: {
            status: "RECEIVED",
            resolutionNote: parsedBody.reason || "",
            resolvedBy: {
              userId: actorObjId,
              name: req.access?.user.name || "Unknown",
              email: req.access?.user.email || "",
            },
            resolvedAt: now,
          },
        },
        { new: true, session }
      );

      if (!claimed) {
        throw new HttpError(
          409,
          "Transfer could not be received because it is no longer IN_TRANSIT."
        );
      }

      for (const item of claimed.items) {
        const qtyUnits = Math.max(1, Math.round(Number(item.quantityUnits) || 0));
        const nameRx = new RegExp(`^${escapeRegExp(item.medicineName.trim())}$`, "i");
        const batchTrim = String(item.batchNo || "").trim();

        const matchQuery: Record<string, unknown> = {
          tenantId: tenantObjId,
          branchId: branchObjId,
          name: nameRx,
          batchNumber: batchTrim
            ? new RegExp(`^${escapeRegExp(batchTrim)}$`, "i")
            : "",
        };

        if (item.expiryDate) {
          const d = new Date(item.expiryDate);
          const dayStart = new Date(
            Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0)
          );
          const dayEnd = new Date(
            Date.UTC(
              d.getUTCFullYear(),
              d.getUTCMonth(),
              d.getUTCDate(),
              23,
              59,
              59,
              999
            )
          );
          matchQuery.expiryDate = { $gte: dayStart, $lte: dayEnd };
        } else {
          matchQuery.expiryDate = null;
        }

        const existingDestInv = await PharmacyInventory.findOne(
          matchQuery,
          null,
          { session }
        );

        if (existingDestInv) {
          existingDestInv.stock = (Number(existingDestInv.stock) || 0) + qtyUnits;
          if (!existingDestInv.salt && item.salt) {
            existingDestInv.salt = item.salt;
          }
          if (!existingDestInv.genericName && (item.genericName || item.salt)) {
            existingDestInv.genericName = item.genericName || item.salt;
          }
          if (!existingDestInv.hsnCode && item.hsnCode) {
            existingDestInv.hsnCode = item.hsnCode;
          }
          if (!existingDestInv.manufacturer && item.manufacturer) {
            existingDestInv.manufacturer = item.manufacturer;
          }
          if (!existingDestInv.packSize && item.packSize) {
            existingDestInv.packSize = item.packSize;
          }
          if (existingDestInv.scheduleCategory === "General" && item.scheduleCategory) {
            existingDestInv.scheduleCategory = item.scheduleCategory;
          }
          if (existingDestInv.ptr === null && item.ptr !== null) {
            existingDestInv.ptr = item.ptr;
          }
          if (existingDestInv.ptc === null && item.ptc !== null) {
            existingDestInv.ptc = item.ptc;
          }
          if (!existingDestInv.cgstPercent && item.cgstPercent) {
            existingDestInv.cgstPercent = item.cgstPercent;
          }
          if (!existingDestInv.sgstPercent && item.sgstPercent) {
            existingDestInv.sgstPercent = item.sgstPercent;
          }
          await existingDestInv.save({ session });
        } else {
          await PharmacyInventory.create(
            [
              {
                tenantId: tenantObjId,
                branchId: branchObjId,
                name: item.medicineName,
                salt: item.salt || item.genericName || "",
                genericName: item.genericName || item.salt || "",
                category: item.category || "General",
                scheduleCategory: item.scheduleCategory || "General",
                manufacturer: item.manufacturer || "",
                packSize: item.packSize || "",
                stock: qtyUnits,
                unit: item.unit || "Tablets",
                unitsPerStrip: Math.max(1, Number(item.unitsPerStrip) || 1),
                buyingPrice: Number(item.buyingPrice) || Number(item.ptr) || 0,
                sellingPrice: Number(item.sellingPrice) || Number(item.mrp) || 0,
                ptr: item.ptr ?? null,
                ptc: item.ptc ?? null,
                cgstPercent: Number(item.cgstPercent) || 0,
                sgstPercent: Number(item.sgstPercent) || 0,
                hsnCode: item.hsnCode || "",
                minStockAlertLevel: Number(item.minStockAlertLevel) || 50,
                batchNumber: batchTrim,
                expiryDate: item.expiryDate ?? null,
                mfgDate: item.mfgDate ?? null,
                purchaseDate: claimed.dispatchedAt || now,
                purchaseQty: 0,
                freeQty: 0,
                isMultiDose: Boolean(item.isMultiDose),
                packVolume: Math.max(1, Number(item.packVolume) || 1),
                volumeUnit: item.volumeUnit || "ml",
                billingType: item.billingType || "FULL_UNIT",
                vendorName: `HQ Transfer (${claimed.fromBranchSnapshot.code})`,
                createdBy: actorObjId,
              },
            ],
            { session }
          );
        }
      }

      await writeBranchAuditLog({
        req,
        action: "STOCK_TRANSFER_RECEIVED",
        entityType: "StockTransfer",
        entityId: claimed._id.toString(),
        metadata: {
          transferNo: claimed.transferNo,
          fromBranchId: claimed.fromBranchId.toString(),
          toBranchId: claimed.toBranchId.toString(),
          totalUnits: claimed.totalUnits,
        },
        session,
      });

      updatedPayload = serializeTransfer(claimed.toObject());
    });
  } finally {
    await session.endSession();
  }

  res.json({
    ok: true,
    transfer: updatedPayload,
  });
}

// 6. POST /api/v1/stock-transfers/:transferId/reject
export async function rejectStockTransfer(req: Request, res: Response) {
  const { userId, tenantId, branchId } = requireBranchOperationIds(req);
  const { transferId } = req.params;
  if (!Types.ObjectId.isValid(transferId)) {
    throw new HttpError(400, "Invalid stock transfer ID.");
  }

  const parsedBody = resolveNoteSchema.parse(req.body ?? {});
  await connectDB();

  const tenantObjId = new Types.ObjectId(tenantId);
  const branchObjId = new Types.ObjectId(branchId);
  const actorObjId = new Types.ObjectId(userId);
  const transferObjId = new Types.ObjectId(transferId);

  const preCheck = await StockTransfer.findOne({
    _id: transferObjId,
    tenantId: tenantObjId,
  }).lean();
  if (!preCheck) {
    throw new HttpError(404, "Stock transfer challan not found.");
  }

  assertDestinationBranchReceiver(req, branchId, preCheck.toBranchId.toString());

  if (preCheck.status !== "IN_TRANSIT") {
    throw new HttpError(
      409,
      `Transfer ${preCheck.transferNo} has already been ${preCheck.status.toLowerCase()}.`
    );
  }

  const now = new Date();
  const session = await mongoose.startSession();
  let updatedPayload: ReturnType<typeof serializeTransfer> | null = null;

  try {
    await session.withTransaction(async () => {
      const claimed = await StockTransfer.findOneAndUpdate(
        {
          _id: transferObjId,
          tenantId: tenantObjId,
          toBranchId: branchObjId,
          status: "IN_TRANSIT",
        },
        {
          $set: {
            status: "REJECTED",
            resolutionNote:
              parsedBody.reason || "Rejected by destination sub-branch",
            resolvedBy: {
              userId: actorObjId,
              name: req.access?.user.name || "Unknown",
              email: req.access?.user.email || "",
            },
            resolvedAt: now,
          },
        },
        { new: true, session }
      );

      if (!claimed) {
        throw new HttpError(
          409,
          "Transfer could not be rejected because it is no longer IN_TRANSIT."
        );
      }

      await restoreTransferStockToSource(claimed, session, actorObjId);

      await writeBranchAuditLog({
        req,
        action: "STOCK_TRANSFER_REJECTED",
        entityType: "StockTransfer",
        entityId: claimed._id.toString(),
        metadata: {
          transferNo: claimed.transferNo,
          reason: claimed.resolutionNote,
          totalUnitsRestored: claimed.totalUnits,
        },
        session,
      });

      updatedPayload = serializeTransfer(claimed.toObject());
    });
  } finally {
    await session.endSession();
  }

  res.json({
    ok: true,
    transfer: updatedPayload,
  });
}

// 7. POST /api/v1/stock-transfers/:transferId/cancel (HQ_ADMIN | SUPER_ADMIN)
export async function cancelStockTransfer(req: Request, res: Response) {
  assertHqOrSuperAdmin(req);
  const { userId, tenantId } = requireBranchOperationIds(req);
  const { transferId } = req.params;
  if (!Types.ObjectId.isValid(transferId)) {
    throw new HttpError(400, "Invalid stock transfer ID.");
  }

  const parsedBody = resolveNoteSchema.parse(req.body ?? {});
  await connectDB();

  const tenantObjId = new Types.ObjectId(tenantId);
  const actorObjId = new Types.ObjectId(userId);
  const transferObjId = new Types.ObjectId(transferId);

  const preCheck = await StockTransfer.findOne({
    _id: transferObjId,
    tenantId: tenantObjId,
  }).lean();
  if (!preCheck) {
    throw new HttpError(404, "Stock transfer challan not found.");
  }

  const mainBranch = await Branch.findOne({
    _id: preCheck.fromBranchId,
    tenantId: tenantObjId,
    isMainBranch: true,
  }).lean();
  if (!mainBranch) {
    throw new HttpError(
      403,
      "Only Main Branch HQ senders can cancel outgoing transfers."
    );
  }

  if (preCheck.status !== "IN_TRANSIT") {
    throw new HttpError(
      409,
      `Transfer ${preCheck.transferNo} cannot be cancelled because it is already ${preCheck.status.toLowerCase()}.`
    );
  }

  const now = new Date();
  const session = await mongoose.startSession();
  let updatedPayload: ReturnType<typeof serializeTransfer> | null = null;

  try {
    await session.withTransaction(async () => {
      const claimed = await StockTransfer.findOneAndUpdate(
        {
          _id: transferObjId,
          tenantId: tenantObjId,
          fromBranchId: mainBranch._id,
          status: "IN_TRANSIT",
        },
        {
          $set: {
            status: "CANCELLED",
            resolutionNote: parsedBody.reason || "Cancelled by Main Branch HQ",
            resolvedBy: {
              userId: actorObjId,
              name: req.access?.user.name || "Unknown",
              email: req.access?.user.email || "",
            },
            resolvedAt: now,
          },
        },
        { new: true, session }
      );

      if (!claimed) {
        throw new HttpError(
          409,
          "Transfer could not be cancelled because it is no longer IN_TRANSIT."
        );
      }

      await restoreTransferStockToSource(claimed, session, actorObjId);

      await writeBranchAuditLog({
        req,
        action: "STOCK_TRANSFER_CANCELLED",
        entityType: "StockTransfer",
        entityId: claimed._id.toString(),
        metadata: {
          transferNo: claimed.transferNo,
          reason: claimed.resolutionNote,
          totalUnitsRestored: claimed.totalUnits,
        },
        session,
      });

      updatedPayload = serializeTransfer(claimed.toObject());
    });
  } finally {
    await session.endSession();
  }

  res.json({
    ok: true,
    transfer: updatedPayload,
  });
}
