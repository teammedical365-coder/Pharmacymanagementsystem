import mongoose, { type Document, type Model, Schema, type Types } from "mongoose";

export const STOCK_TRANSFER_STATUSES = [
  "IN_TRANSIT",
  "RECEIVED",
  "REJECTED",
  "CANCELLED",
] as const;

export type StockTransferStatus = (typeof STOCK_TRANSFER_STATUSES)[number];

export interface ITransferBranchSnapshot {
  name: string;
  code: string;
  address: string;
  phone: string;
  gstin: string;
  pharmacyRegistrationNumber: string;
  drugLicense20B: string;
  drugLicense21B: string;
}

export interface IStockTransferItem {
  sourceInventoryId: Types.ObjectId;
  medicineName: string;
  salt: string;
  genericName: string;
  category: string;
  manufacturer: string;
  packSize: string;
  unit: string;
  hsnCode: string;
  scheduleCategory: string;
  batchNo: string;
  expiryDate: Date | null;
  mfgDate: Date | null;
  unitsPerStrip: number;
  quantityUnits: number;
  ptr: number | null;
  ptc: number | null;
  mrp: number;
  buyingPrice: number;
  sellingPrice: number;
  gstPercent: number;
  cgstPercent: number;
  sgstPercent: number;
  minStockAlertLevel: number;
  isMultiDose: boolean;
  packVolume: number;
  volumeUnit: string;
  billingType: "PROPORTIONAL" | "FULL_UNIT";
  lineValuePtr: number;
  lineValueMrp: number;
}

export interface ITransferActor {
  userId: Types.ObjectId | null;
  name: string;
  email: string;
}

export interface IStockTransfer extends Document {
  tenantId: Types.ObjectId;
  transferNo: string;
  fromBranchId: Types.ObjectId;
  toBranchId: Types.ObjectId;
  fromBranchSnapshot: ITransferBranchSnapshot;
  toBranchSnapshot: ITransferBranchSnapshot;
  items: IStockTransferItem[];
  totalUnits: number;
  totalValuePtr: number;
  totalValueMrp: number;
  status: StockTransferStatus;
  notes: string;
  resolutionNote: string;
  dispatchedBy: ITransferActor;
  dispatchedAt: Date;
  resolvedBy: ITransferActor;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const TransferBranchSnapshotSchema = new Schema<ITransferBranchSnapshot>(
  {
    name: { type: String, default: "", trim: true },
    code: { type: String, default: "", trim: true },
    address: { type: String, default: "", trim: true },
    phone: { type: String, default: "", trim: true },
    gstin: { type: String, default: "", trim: true },
    pharmacyRegistrationNumber: { type: String, default: "", trim: true },
    drugLicense20B: { type: String, default: "", trim: true },
    drugLicense21B: { type: String, default: "", trim: true },
  },
  { _id: false }
);

const StockTransferItemSchema = new Schema<IStockTransferItem>(
  {
    sourceInventoryId: {
      type: Schema.Types.ObjectId,
      ref: "PharmacyInventory",
      required: true,
    },
    medicineName: { type: String, required: true, trim: true },
    salt: { type: String, default: "", trim: true },
    genericName: { type: String, default: "", trim: true },
    category: { type: String, default: "General", trim: true },
    manufacturer: { type: String, default: "", trim: true },
    packSize: { type: String, default: "", trim: true },
    unit: { type: String, default: "Tablets", trim: true },
    hsnCode: { type: String, default: "", trim: true },
    scheduleCategory: { type: String, default: "General", trim: true },
    batchNo: { type: String, default: "", trim: true },
    expiryDate: { type: Date, default: null },
    mfgDate: { type: Date, default: null },
    unitsPerStrip: { type: Number, default: 10, min: 1 },
    quantityUnits: { type: Number, required: true, min: 1 },
    ptr: { type: Number, default: null, min: 0 },
    ptc: { type: Number, default: null, min: 0 },
    mrp: { type: Number, default: 0, min: 0 },
    buyingPrice: { type: Number, default: 0, min: 0 },
    sellingPrice: { type: Number, default: 0, min: 0 },
    gstPercent: { type: Number, default: 0, min: 0 },
    cgstPercent: { type: Number, default: 0, min: 0 },
    sgstPercent: { type: Number, default: 0, min: 0 },
    minStockAlertLevel: { type: Number, default: 50, min: 0 },
    isMultiDose: { type: Boolean, default: false },
    packVolume: { type: Number, default: 1, min: 1 },
    volumeUnit: { type: String, default: "ml", trim: true },
    billingType: {
      type: String,
      enum: ["PROPORTIONAL", "FULL_UNIT"],
      default: "FULL_UNIT",
    },
    lineValuePtr: { type: Number, default: 0, min: 0 },
    lineValueMrp: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const TransferActorSchema = new Schema<ITransferActor>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    name: { type: String, default: "", trim: true },
    email: { type: String, default: "", trim: true },
  },
  { _id: false }
);

const StockTransferSchema = new Schema<IStockTransfer>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
      index: true,
    },
    transferNo: {
      type: String,
      required: true,
      trim: true,
    },
    fromBranchId: {
      type: Schema.Types.ObjectId,
      ref: "Branch",
      required: true,
    },
    toBranchId: {
      type: Schema.Types.ObjectId,
      ref: "Branch",
      required: true,
    },
    fromBranchSnapshot: {
      type: TransferBranchSnapshotSchema,
      required: true,
    },
    toBranchSnapshot: {
      type: TransferBranchSnapshotSchema,
      required: true,
    },
    items: {
      type: [StockTransferItemSchema],
      required: true,
      validate: {
        validator: (arr: IStockTransferItem[]) =>
          Array.isArray(arr) && arr.length > 0,
        message: "At least one medicine batch is required for stock transfer.",
      },
    },
    totalUnits: { type: Number, default: 0, min: 0 },
    totalValuePtr: { type: Number, default: 0, min: 0 },
    totalValueMrp: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: STOCK_TRANSFER_STATUSES,
      default: "IN_TRANSIT",
      index: true,
    },
    notes: { type: String, default: "", trim: true },
    resolutionNote: { type: String, default: "", trim: true },
    dispatchedBy: {
      type: TransferActorSchema,
      required: true,
    },
    dispatchedAt: { type: Date, default: Date.now },
    resolvedBy: {
      type: TransferActorSchema,
      default: () => ({ userId: null, name: "", email: "" }),
    },
    resolvedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
  }
);

StockTransferSchema.index({ tenantId: 1, fromBranchId: 1, createdAt: -1 });
StockTransferSchema.index({
  tenantId: 1,
  toBranchId: 1,
  status: 1,
  createdAt: -1,
});
StockTransferSchema.index({ tenantId: 1, transferNo: 1 }, { unique: true });

export const StockTransfer: Model<IStockTransfer> =
  (mongoose.models.StockTransfer as Model<IStockTransfer>) ||
  mongoose.model<IStockTransfer>("StockTransfer", StockTransferSchema);
