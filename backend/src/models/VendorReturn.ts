import mongoose, { type Document, type Model, Schema, type Types } from "mongoose";

export interface IVendorReturnItem {
  inventoryId: Types.ObjectId;
  medicineName: string;
  batchNumber: string;
  qty: number;
  deductedStockUnits: number;
  unitRate: number;
  gstPercent: number;
  returnAmount: number;
}

export interface IVendorReturn extends Document {
  tenantId: Types.ObjectId;
  branchId: Types.ObjectId;
  returnNo: string;
  vendorId: Types.ObjectId;
  vendorName: string;
  invoiceNo: string;
  items: IVendorReturnItem[];
  totalReturnAmount: number;
  reason: string;
  returnDate: Date;
  status: "COMPLETED";
  createdBy: Types.ObjectId;
  impersonatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const VendorReturnItemSchema = new Schema<IVendorReturnItem>(
  {
    inventoryId: {
      type: Schema.Types.ObjectId,
      ref: "PharmacyInventory",
      required: true,
    },
    medicineName: { type: String, required: true, trim: true },
    batchNumber: { type: String, default: "", trim: true },
    qty: { type: Number, required: true, min: 1 },
    deductedStockUnits: { type: Number, required: true, min: 1 },
    unitRate: { type: Number, required: true, min: 0 },
    gstPercent: { type: Number, default: 0, min: 0 },
    returnAmount: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const VendorReturnSchema = new Schema<IVendorReturn>(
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
    returnNo: {
      type: String,
      required: true,
      trim: true,
    },
    vendorId: {
      type: Schema.Types.ObjectId,
      ref: "Vendor",
      required: true,
    },
    vendorName: {
      type: String,
      required: true,
      trim: true,
    },
    invoiceNo: {
      type: String,
      default: "",
      trim: true,
    },
    items: {
      type: [VendorReturnItemSchema],
      required: true,
    },
    totalReturnAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    reason: {
      type: String,
      default: "Near Expiry / Damaged Stock",
      trim: true,
    },
    returnDate: {
      type: Date,
      default: Date.now,
    },
    status: {
      type: String,
      enum: ["COMPLETED"],
      default: "COMPLETED",
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    impersonatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

VendorReturnSchema.index(
  { tenantId: 1, branchId: 1, returnNo: 1 },
  { unique: true }
);
VendorReturnSchema.index({ tenantId: 1, branchId: 1, createdAt: -1 });

export const VendorReturn: Model<IVendorReturn> =
  (mongoose.models.VendorReturn as Model<IVendorReturn>) ||
  mongoose.model<IVendorReturn>("VendorReturn", VendorReturnSchema);
