import mongoose, { type Document, type Model, Schema, type Types } from "mongoose";

export const BILL_PAYMENT_MODES = ["CASH", "UPI", "CARD", "ONLINE"] as const;
export type BillPaymentMode = (typeof BILL_PAYMENT_MODES)[number];

export interface IPharmacyBillItem {
  inventoryId: Types.ObjectId;
  medicineName: string;
  salt: string;
  genericName: string;
  batchNumber: string;
  expiryDate: Date | null;
  hsnCode: string;
  unit: string;
  unitsPerStrip: number;
  billingUnit: "PACK" | "LOOSE";
  qty: number;
  deductedStockUnits: number;
  unitRate: number;
  buyingRate: number;
  ptr: number | null;
  ptc: number | null;
  mrp: number | null;
  cgstPercent: number;
  sgstPercent: number;
  gstPercent: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  lineTotal: number;
}

export interface IPharmacyBill extends Document {
  tenantId: Types.ObjectId;
  branchId: Types.ObjectId;
  billNo: string;
  patientName: string;
  patientPhone: string;
  doctorName: string;
  prescriptionRef: string;
  items: IPharmacyBillItem[];
  discountPercent: number;
  discountAmount: number;
  subtotal: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  grandTotal: number;
  cogsTotal: number;
  paymentMode: BillPaymentMode;
  paymentStatus: "PAID";
  branchSnapshot: {
    name: string;
    code: string;
    pharmacyRegistrationNumber: string;
    gstin: string;
    dlNumber: string;
    drugLicense20B: string;
    drugLicense21B: string;
    address: string;
    phone: string;
  };
  notes: string;
  createdBy: Types.ObjectId;
  createdByName: string;
  impersonatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const PharmacyBillItemSchema = new Schema<IPharmacyBillItem>(
  {
    inventoryId: {
      type: Schema.Types.ObjectId,
      ref: "PharmacyInventory",
      required: true,
    },
    medicineName: { type: String, required: true, trim: true },
    salt: { type: String, default: "", trim: true },
    genericName: { type: String, default: "", trim: true },
    batchNumber: { type: String, default: "", trim: true },
    expiryDate: { type: Date, default: null },
    hsnCode: { type: String, default: "", trim: true },
    unit: { type: String, default: "Tablets", trim: true },
    unitsPerStrip: { type: Number, default: 1, min: 1 },
    billingUnit: {
      type: String,
      enum: ["PACK", "LOOSE"],
      default: "PACK",
    },
    qty: { type: Number, required: true, min: 1 },
    deductedStockUnits: { type: Number, required: true, min: 1 },
    unitRate: { type: Number, required: true, min: 0 },
    buyingRate: { type: Number, default: 0, min: 0 },
    ptr: { type: Number, default: null, min: 0 },
    ptc: { type: Number, default: null, min: 0 },
    mrp: { type: Number, default: null, min: 0 },
    cgstPercent: { type: Number, default: 0, min: 0 },
    sgstPercent: { type: Number, default: 0, min: 0 },
    gstPercent: { type: Number, default: 0, min: 0 },
    taxableAmount: { type: Number, default: 0, min: 0 },
    cgstAmount: { type: Number, default: 0, min: 0 },
    sgstAmount: { type: Number, default: 0, min: 0 },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const PharmacyBillSchema = new Schema<IPharmacyBill>(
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
    billNo: {
      type: String,
      required: true,
      trim: true,
    },
    patientName: {
      type: String,
      default: "Walk-in Customer",
      trim: true,
    },
    patientPhone: {
      type: String,
      default: "",
      trim: true,
    },
    doctorName: {
      type: String,
      default: "",
      trim: true,
    },
    prescriptionRef: {
      type: String,
      default: "",
      trim: true,
    },
    items: {
      type: [PharmacyBillItemSchema],
      required: true,
    },
    discountPercent: { type: Number, default: 0, min: 0, max: 100 },
    discountAmount: { type: Number, default: 0, min: 0 },
    subtotal: { type: Number, required: true, min: 0 },
    taxableAmount: { type: Number, default: 0, min: 0 },
    cgstAmount: { type: Number, default: 0, min: 0 },
    sgstAmount: { type: Number, default: 0, min: 0 },
    grandTotal: { type: Number, required: true, min: 0 },
    cogsTotal: { type: Number, default: 0, min: 0 },
    paymentMode: {
      type: String,
      enum: BILL_PAYMENT_MODES,
      default: "CASH",
    },
    paymentStatus: {
      type: String,
      enum: ["PAID"],
      default: "PAID",
    },
    branchSnapshot: {
      name: { type: String, default: "" },
      code: { type: String, default: "" },
      pharmacyRegistrationNumber: { type: String, default: "" },
      gstin: { type: String, default: "" },
      dlNumber: { type: String, default: "" },
      drugLicense20B: { type: String, default: "" },
      drugLicense21B: { type: String, default: "" },
      address: { type: String, default: "" },
      phone: { type: String, default: "" },
    },
    notes: {
      type: String,
      default: "",
      trim: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    createdByName: {
      type: String,
      default: "",
      trim: true,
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

PharmacyBillSchema.index(
  { tenantId: 1, branchId: 1, billNo: 1 },
  { unique: true }
);
PharmacyBillSchema.index({ tenantId: 1, branchId: 1, createdAt: -1 });
PharmacyBillSchema.index({ tenantId: 1, createdAt: -1 });

export const PharmacyBill: Model<IPharmacyBill> =
  (mongoose.models.PharmacyBill as Model<IPharmacyBill>) ||
  mongoose.model<IPharmacyBill>("PharmacyBill", PharmacyBillSchema);
