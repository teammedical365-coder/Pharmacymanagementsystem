import mongoose, { type Document, type Model, Schema } from "mongoose";

export type TenantStatus = "ACTIVE" | "SUSPENDED" | "LOCKED";
export type TenantPlan = "STARTER" | "GROWTH" | "ENTERPRISE";

export interface TenantModules {
  white_label: boolean;
  pos_billing: boolean;
  multi_branch: boolean;
  stock_transfer: boolean;
  gst_reports: boolean;
  whatsapp_alerts: boolean;
  schedule_h1_register: boolean;
}

export type TenantModuleKey = keyof TenantModules;

export interface TenantBranding {
  displayName: string;
  logoUrl: string;
  primaryColor: string;
  accentColor: string;
  invoiceFooter: string;
  supportPhone: string;
}

export interface ITenant extends Document {
  name: string;
  slug: string;
  subdomain: string;
  customDomain?: string;
  status: TenantStatus;
  lockReason: string | null;
  plan: TenantPlan;
  maxSubBranches: number;
  modules: TenantModules;
  branding: TenantBranding;
  createdAt: Date;
  updatedAt: Date;
}

const TenantModulesSchema = new Schema<TenantModules>(
  {
    white_label: { type: Boolean, default: false },
    pos_billing: { type: Boolean, default: true },
    multi_branch: { type: Boolean, default: false },
    stock_transfer: { type: Boolean, default: false },
    gst_reports: { type: Boolean, default: false },
    whatsapp_alerts: { type: Boolean, default: false },
    schedule_h1_register: { type: Boolean, default: false },
  },
  { _id: false }
);

const TenantBrandingSchema = new Schema<TenantBranding>(
  {
    displayName: { type: String, required: true, trim: true },
    logoUrl: { type: String, default: "", trim: true },
    primaryColor: { type: String, default: "#0F766E", trim: true },
    accentColor: { type: String, default: "#0284C7", trim: true },
    invoiceFooter: {
      type: String,
      default: "Thank you for choosing us. Get well soon.",
      trim: true,
    },
    supportPhone: { type: String, default: "", trim: true },
  },
  { _id: false }
);

const TenantSchema = new Schema<ITenant>(
  {
    name: { type: String, required: true, trim: true },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    subdomain: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    customDomain: {
      type: String,
      unique: true,
      sparse: true,
      lowercase: true,
      trim: true,
      set: (value?: string | null) => {
        const cleaned = value?.trim().toLowerCase();
        return cleaned ? cleaned : undefined;
      },
    },
    status: {
      type: String,
      enum: ["ACTIVE", "SUSPENDED", "LOCKED"],
      default: "ACTIVE",
      required: true,
    },
    lockReason: {
      type: String,
      default: null,
      trim: true,
    },
    plan: {
      type: String,
      enum: ["STARTER", "GROWTH", "ENTERPRISE"],
      default: "STARTER",
      required: true,
    },
    maxSubBranches: {
      type: Number,
      default: 1,
      min: 0,
      required: true,
    },
    modules: {
      type: TenantModulesSchema,
      default: () => ({
        white_label: false,
        pos_billing: true,
        multi_branch: false,
        stock_transfer: false,
        gst_reports: false,
        whatsapp_alerts: false,
        schedule_h1_register: false,
      }),
    },
    branding: {
      type: TenantBrandingSchema,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

export const Tenant: Model<ITenant> =
  (mongoose.models.Tenant as Model<ITenant>) ||
  mongoose.model<ITenant>("Tenant", TenantSchema);
