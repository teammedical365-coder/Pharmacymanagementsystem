import mongoose, { type Document, type Model, Schema, type Types } from "mongoose";

export interface IPurchaseInvoiceMedicine extends Document {
  tenantId: Types.ObjectId;
  branchId: Types.ObjectId;
  invoiceId: Types.ObjectId;
  rowNumber: number;
  medicineName: string;
  rawMedicineName: string;
  salt: string;
  genericName: string;
  category: string;
  scheduleCategory: string;
  manufacturer: string;
  packSize: string;
  unit: string;
  unitsPerStrip: number;
  hsnCode: string;
  batch: string;
  expiryRaw: string;
  expiry: Date | null;
  mfgDate: Date | null;
  purchaseQty: number | null;
  freeQty: number;
  totalQty: number;
  purchaseRate: number | null;
  ptr: number | null;
  ptc: number | null;
  mrp: number | null;
  gst: number | null;
  cgst: number | null;
  sgst: number | null;
  igst: number | null;
  discount: number | null;
  discountType: "Percentage" | "Flat Amount";
  amount: number | null;
  confidence: number;
  fieldConfidence: Record<string, number>;
  warnings: string[];
  originalExtracted: Record<string, unknown> | null;
  matchedInventoryId: Types.ObjectId | null;
  importAction: "create_new" | "link_existing" | "skip";
  inventoryId: Types.ObjectId | null;
  status: "Pending" | "Imported" | "Skipped" | "Failed";
  errorMessage: string;
  createdAt: Date;
  updatedAt: Date;
}

const PurchaseInvoiceMedicineSchema = new Schema<IPurchaseInvoiceMedicine>(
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
    invoiceId: {
      type: Schema.Types.ObjectId,
      ref: "PurchaseInvoice",
      required: true,
      index: true,
    },
    rowNumber: { type: Number, default: 1 },
    medicineName: { type: String, required: true, trim: true },
    rawMedicineName: { type: String, default: "", trim: true },
    salt: { type: String, default: "", trim: true },
    genericName: { type: String, default: "", trim: true },
    category: { type: String, default: "General", trim: true },
    scheduleCategory: { type: String, default: "General", trim: true },
    manufacturer: { type: String, default: "", trim: true },
    packSize: { type: String, default: "", trim: true },
    unit: { type: String, default: "Tablets", trim: true },
    unitsPerStrip: { type: Number, default: 1 },
    hsnCode: { type: String, default: "", trim: true },
    batch: { type: String, default: "", trim: true },
    expiryRaw: { type: String, default: "" },
    expiry: { type: Date, default: null },
    mfgDate: { type: Date, default: null },
    purchaseQty: { type: Number, default: null },
    freeQty: { type: Number, default: 0 },
    totalQty: { type: Number, default: 0 },
    purchaseRate: { type: Number, default: null },
    ptr: { type: Number, default: null },
    ptc: { type: Number, default: null },
    mrp: { type: Number, default: null },
    gst: { type: Number, default: null },
    cgst: { type: Number, default: null },
    sgst: { type: Number, default: null },
    igst: { type: Number, default: null },
    discount: { type: Number, default: null },
    discountType: {
      type: String,
      enum: ["Percentage", "Flat Amount"],
      default: "Percentage",
    },
    amount: { type: Number, default: null },
    confidence: { type: Number, default: 0 },
    fieldConfidence: { type: Schema.Types.Mixed, default: {} },
    warnings: { type: [String], default: [] },
    originalExtracted: { type: Schema.Types.Mixed, default: null },
    matchedInventoryId: {
      type: Schema.Types.ObjectId,
      ref: "PharmacyInventory",
      default: null,
    },
    importAction: {
      type: String,
      enum: ["create_new", "link_existing", "skip"],
      default: "create_new",
    },
    inventoryId: {
      type: Schema.Types.ObjectId,
      ref: "PharmacyInventory",
      default: null,
    },
    status: {
      type: String,
      enum: ["Pending", "Imported", "Skipped", "Failed"],
      default: "Pending",
    },
    errorMessage: { type: String, default: "" },
  },
  {
    timestamps: true,
  }
);

PurchaseInvoiceMedicineSchema.index({
  tenantId: 1,
  branchId: 1,
  invoiceId: 1,
  rowNumber: 1,
});

export const PurchaseInvoiceMedicine: Model<IPurchaseInvoiceMedicine> =
  (mongoose.models
    .PurchaseInvoiceMedicine as Model<IPurchaseInvoiceMedicine>) ||
  mongoose.model<IPurchaseInvoiceMedicine>(
    "PurchaseInvoiceMedicine",
    PurchaseInvoiceMedicineSchema
  );
