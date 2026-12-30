import mongoose, { type Document, type Model, Schema, type Types } from "mongoose";

export const PURCHASE_INVOICE_STATUSES = [
  "Pending",
  "Completed",
  "Partially Imported",
  "Cancelled",
] as const;

export type PurchaseInvoiceStatus = (typeof PURCHASE_INVOICE_STATUSES)[number];

export interface IPurchaseInvoice extends Document {
  tenantId: Types.ObjectId;
  branchId: Types.ObjectId;
  vendorId: Types.ObjectId | null;
  vendorName: string;
  vendorGST: string;
  vendorAddress: string;
  vendorDL: string;
  vendorPhone: string;
  orderRef: string;
  invoiceNumber: string;
  invoiceDate: Date | null;
  uploadedBy: {
    userId: Types.ObjectId | null;
    name: string;
    email: string;
  };
  uploadedPDF: {
    originalName: string;
    generatedName: string;
    storagePath: string;
    size: number;
    fileHash: string;
  };
  pdfFileId: string;
  pdfFilePath: string;
  pdfUrl: string;
  pdfFileName: string;
  pdfSizeBytes: number;
  uploadDate: Date;
  uploadTime: string;
  status: PurchaseInvoiceStatus;
  totalMedicines: number;
  importedMedicines: number;
  skippedMedicines: number;
  failedMedicines: number;
  remainingMedicines: number;
  purchaseQty: number;
  freeQty: number;
  taxableAmount: number;
  discountAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  grandTotal: number;
  isRevisedDuplicate: boolean;
  extractionMeta: {
    method: string;
    pageCount: number;
    ocrUsed: boolean;
    ocrNotice: string;
    overallConfidence: number;
    detectedHeaders: string[];
    columnMappings: Record<string, string>;
    lineSumAmount: number;
    mathMismatch: boolean;
    warnings: string[];
  };
  remarks: string;
  createdAt: Date;
  updatedAt: Date;
}

const PurchaseInvoiceSchema = new Schema<IPurchaseInvoice>(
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
    vendorGST: {
      type: String,
      default: "",
      trim: true,
    },
    vendorAddress: {
      type: String,
      default: "",
      trim: true,
    },
    vendorDL: {
      type: String,
      default: "",
      trim: true,
    },
    vendorPhone: {
      type: String,
      default: "",
      trim: true,
    },
    orderRef: {
      type: String,
      default: "",
      trim: true,
    },
    invoiceNumber: {
      type: String,
      default: "",
      trim: true,
    },
    invoiceDate: {
      type: Date,
      default: null,
    },
    uploadedBy: {
      userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
      name: { type: String, default: "Unknown" },
      email: { type: String, default: "" },
    },
    uploadedPDF: {
      originalName: { type: String, required: true },
      generatedName: { type: String, required: true },
      storagePath: { type: String, required: true },
      size: { type: Number, required: true },
      fileHash: { type: String, default: "", index: true },
    },
    pdfFileId: { type: String, default: "", trim: true },
    pdfFilePath: { type: String, default: "", trim: true },
    pdfUrl: { type: String, default: "", trim: true },
    pdfFileName: { type: String, default: "", trim: true },
    pdfSizeBytes: { type: Number, default: 0 },
    uploadDate: {
      type: Date,
      default: Date.now,
    },
    uploadTime: {
      type: String,
      default: "",
    },
    status: {
      type: String,
      enum: PURCHASE_INVOICE_STATUSES,
      default: "Pending",
    },
    totalMedicines: { type: Number, default: 0 },
    importedMedicines: { type: Number, default: 0 },
    skippedMedicines: { type: Number, default: 0 },
    failedMedicines: { type: Number, default: 0 },
    remainingMedicines: { type: Number, default: 0 },
    purchaseQty: { type: Number, default: 0 },
    freeQty: { type: Number, default: 0 },
    taxableAmount: { type: Number, default: 0 },
    discountAmount: { type: Number, default: 0 },
    cgst: { type: Number, default: 0 },
    sgst: { type: Number, default: 0 },
    igst: { type: Number, default: 0 },
    grandTotal: { type: Number, default: 0 },
    isRevisedDuplicate: { type: Boolean, default: false },
    extractionMeta: {
      method: { type: String, default: "native_coordinates" },
      pageCount: { type: Number, default: 1 },
      ocrUsed: { type: Boolean, default: false },
      ocrNotice: { type: String, default: "" },
      overallConfidence: { type: Number, default: 0 },
      detectedHeaders: { type: [String], default: [] },
      columnMappings: { type: Schema.Types.Mixed, default: {} },
      lineSumAmount: { type: Number, default: 0 },
      mathMismatch: { type: Boolean, default: false },
      warnings: { type: [String], default: [] },
    },
    remarks: {
      type: String,
      default: "",
    },
  },
  {
    timestamps: true,
  }
);

PurchaseInvoiceSchema.index({ tenantId: 1, branchId: 1, createdAt: -1 });
PurchaseInvoiceSchema.index({
  tenantId: 1,
  branchId: 1,
  invoiceNumber: 1,
  vendorName: 1,
});
PurchaseInvoiceSchema.index({
  tenantId: 1,
  branchId: 1,
  "uploadedPDF.fileHash": 1,
});

export const PurchaseInvoice: Model<IPurchaseInvoice> =
  (mongoose.models.PurchaseInvoice as Model<IPurchaseInvoice>) ||
  mongoose.model<IPurchaseInvoice>("PurchaseInvoice", PurchaseInvoiceSchema);
