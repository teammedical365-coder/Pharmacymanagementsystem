import mongoose, { type Document, type Model, Schema, type Types } from "mongoose";

export interface IInvoiceFormatProfile {
  columnMappings: Record<string, string>;
  confirmedCount: number;
  lastHeaders: string[];
  lastInvoiceNumber: string;
  updatedAt: Date | null;
}

export interface IVendor extends Document {
  tenantId: Types.ObjectId;
  branchId: Types.ObjectId;
  vendorName: string;
  contactPerson: string;
  phone: string;
  gstin: string;
  dlNumber: string;
  address: string;
  status: "ACTIVE" | "INACTIVE";
  invoiceFormatProfile: IInvoiceFormatProfile;
  createdBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const VendorSchema = new Schema<IVendor>(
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
    vendorName: {
      type: String,
      required: true,
      trim: true,
    },
    contactPerson: {
      type: String,
      default: "",
      trim: true,
    },
    phone: {
      type: String,
      default: "",
      trim: true,
    },
    gstin: {
      type: String,
      default: "",
      uppercase: true,
      trim: true,
    },
    dlNumber: {
      type: String,
      default: "",
      uppercase: true,
      trim: true,
    },
    address: {
      type: String,
      default: "",
      trim: true,
    },
    status: {
      type: String,
      enum: ["ACTIVE", "INACTIVE"],
      default: "ACTIVE",
      required: true,
    },
    invoiceFormatProfile: {
      columnMappings: { type: Schema.Types.Mixed, default: {} },
      confirmedCount: { type: Number, default: 0 },
      lastHeaders: { type: [String], default: [] },
      lastInvoiceNumber: { type: String, default: "" },
      updatedAt: { type: Date, default: null },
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

VendorSchema.index({ tenantId: 1, branchId: 1, vendorName: 1 });
VendorSchema.index({ tenantId: 1, branchId: 1, createdAt: -1 });

export const Vendor: Model<IVendor> =
  (mongoose.models.Vendor as Model<IVendor>) ||
  mongoose.model<IVendor>("Vendor", VendorSchema);
