import mongoose, { type Document, type Model, Schema, type Types } from "mongoose";

export const INVENTORY_CATEGORIES = [
  "General",
  "Antibiotics",
  "Analgesics",
  "Antipyretics",
  "Antacids",
  "Cardiac",
  "Diabetic",
  "Vitamins",
  "Respiratory",
  "Dermatology",
  "Surgical",
  "Syrup / Liquid",
  "Injection",
  "Other",
] as const;

export const INVENTORY_STATUSES = [
  "In Stock",
  "Low Stock",
  "Out of Stock",
] as const;

export type InventoryStatus = (typeof INVENTORY_STATUSES)[number];

export interface IPharmacyInventory extends Document {
  tenantId: Types.ObjectId;
  branchId: Types.ObjectId;
  name: string;
  salt: string;
  genericName: string;
  category: string;
  scheduleCategory: string;
  manufacturer: string;
  packSize: string;
  stock: number;
  unit: string;
  unitsPerStrip: number;
  buyingPrice: number;
  sellingPrice: number;
  ptr: number | null;
  ptc: number | null;
  cgstPercent: number;
  sgstPercent: number;
  hsnCode: string;
  minStockAlertLevel: number;
  rackLocation: string;
  batchNumber: string;
  expiryDate: Date | null;
  mfgDate: Date | null;
  purchaseDate: Date;
  vendorId: Types.ObjectId | null;
  vendorName: string;
  purchaseInvoiceId: Types.ObjectId | null;
  purchaseQty: number;
  freeQty: number;
  discountType: "Percentage" | "Flat Amount";
  discountValue: number;
  isMultiDose: boolean;
  packVolume: number;
  volumeUnit: string;
  openUnitVolume: number;
  billingType: "PROPORTIONAL" | "FULL_UNIT";
  status: InventoryStatus;
  createdBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const PharmacyInventorySchema = new Schema<IPharmacyInventory>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
      index: true,
    },
    branchId: {
      type: Schema.Types.ObjectId,
      ref: "Branch",
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    salt: {
      type: String,
      default: "",
      trim: true,
    },
    genericName: {
      type: String,
      default: "",
      trim: true,
    },
    category: {
      type: String,
      default: "General",
      trim: true,
    },
    scheduleCategory: {
      type: String,
      default: "General",
      trim: true,
    },
    manufacturer: {
      type: String,
      default: "",
      trim: true,
    },
    packSize: {
      type: String,
      default: "",
      trim: true,
    },
    stock: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    unit: {
      type: String,
      default: "Tablets",
      trim: true,
    },
    unitsPerStrip: {
      type: Number,
      default: 10,
      min: 1,
    },
    buyingPrice: {
      type: Number,
      default: 0,
      min: 0,
    },
    sellingPrice: {
      type: Number,
      default: 0,
      min: 0,
    },
    ptr: {
      type: Number,
      default: null,
      min: 0,
    },
    ptc: {
      type: Number,
      default: null,
      min: 0,
    },
    cgstPercent: {
      type: Number,
      default: 0,
      min: 0,
    },
    sgstPercent: {
      type: Number,
      default: 0,
      min: 0,
    },
    hsnCode: {
      type: String,
      default: "",
      trim: true,
    },
    minStockAlertLevel: {
      type: Number,
      default: 50,
      min: 0,
    },
    rackLocation: {
      type: String,
      default: "",
      trim: true,
    },
    batchNumber: {
      type: String,
      default: "",
      trim: true,
    },
    expiryDate: {
      type: Date,
      default: null,
    },
    mfgDate: {
      type: Date,
      default: null,
    },
    purchaseDate: {
      type: Date,
      default: Date.now,
    },
    vendorId: {
      type: Schema.Types.ObjectId,
      ref: "Vendor",
      default: null,
    },
    vendorName: {
      type: String,
      default: "",
      trim: true,
    },
    purchaseInvoiceId: {
      type: Schema.Types.ObjectId,
      ref: "PurchaseInvoice",
      default: null,
    },
    purchaseQty: {
      type: Number,
      default: 0,
      min: 0,
    },
    freeQty: {
      type: Number,
      default: 0,
      min: 0,
    },
    discountType: {
      type: String,
      enum: ["Percentage", "Flat Amount"],
      default: "Percentage",
    },
    discountValue: {
      type: Number,
      default: 0,
      min: 0,
    },
    isMultiDose: {
      type: Boolean,
      default: false,
    },
    packVolume: {
      type: Number,
      default: 1,
      min: 1,
    },
    volumeUnit: {
      type: String,
      default: "ml",
      trim: true,
    },
    openUnitVolume: {
      type: Number,
      default: 0,
      min: 0,
    },
    billingType: {
      type: String,
      enum: ["PROPORTIONAL", "FULL_UNIT"],
      default: "FULL_UNIT",
    },
    status: {
      type: String,
      enum: INVENTORY_STATUSES,
      default: "In Stock",
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

export function computeInventoryStatus(
  stock: number,
  minStockAlertLevel = 50
): InventoryStatus {
  if (stock <= 0) return "Out of Stock";
  if (stock <= minStockAlertLevel) return "Low Stock";
  return "In Stock";
}

PharmacyInventorySchema.pre("save", function () {
  this.status = computeInventoryStatus(
    Number(this.stock) || 0,
    this.minStockAlertLevel !== undefined ? Number(this.minStockAlertLevel) : 50
  );
});

PharmacyInventorySchema.index({ tenantId: 1, branchId: 1, name: 1 });
PharmacyInventorySchema.index({ tenantId: 1, branchId: 1, expiryDate: 1 });
PharmacyInventorySchema.index({ tenantId: 1, branchId: 1, status: 1 });
PharmacyInventorySchema.index({ tenantId: 1, branchId: 1, createdAt: -1 });

export const PharmacyInventory: Model<IPharmacyInventory> =
  (mongoose.models.PharmacyInventory as Model<IPharmacyInventory>) ||
  mongoose.model<IPharmacyInventory>(
    "PharmacyInventory",
    PharmacyInventorySchema
  );
