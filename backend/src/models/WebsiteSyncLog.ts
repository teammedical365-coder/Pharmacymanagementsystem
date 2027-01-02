import mongoose, { type Document, type Model, Schema, type Types } from "mongoose";
import { USER_ROLES, type UserRole } from "./User.js";

export const WEBSITE_SYNC_LOG_STATUSES = ["success", "failed"] as const;
export type WebsiteSyncLogStatus = (typeof WEBSITE_SYNC_LOG_STATUSES)[number];

export const WEBSITE_SYNC_TRIGGER_SOURCES = [
  "SUPER_ADMIN",
  "HQ_ADMIN",
  "SCHEDULER",
] as const;
export type WebsiteSyncTriggerSource =
  (typeof WEBSITE_SYNC_TRIGGER_SOURCES)[number];

export interface IWebsiteSyncLog extends Document {
  tenantId: Types.ObjectId;
  branchId: Types.ObjectId;
  runId: string;
  outletCode: string;
  branchName: string;
  weekKey: string;
  fromDate: string;
  toDate: string;
  triggeredByUserId: Types.ObjectId | null;
  triggeredByRole: UserRole | "SCHEDULER";
  triggerSource: WebsiteSyncTriggerSource;
  attempt: number;
  endpointUrl: string;
  inventoryRows: number;
  billingRows: number;
  inventorySha256: string;
  billingSha256: string;
  httpStatus: number | null;
  status: WebsiteSyncLogStatus;
  errorMessage: string;
  createdAt: Date;
}

const WebsiteSyncLogSchema = new Schema<IWebsiteSyncLog>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    branchId: {
      type: Schema.Types.ObjectId,
      ref: "Branch",
      required: true,
    },
    runId: {
      type: String,
      required: true,
      trim: true,
    },
    outletCode: {
      type: String,
      required: true,
      trim: true,
    },
    branchName: {
      type: String,
      default: "",
      trim: true,
    },
    weekKey: {
      type: String,
      required: true,
      trim: true,
    },
    fromDate: {
      type: String,
      required: true,
      trim: true,
    },
    toDate: {
      type: String,
      required: true,
      trim: true,
    },
    triggeredByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    triggeredByRole: {
      type: String,
      enum: [...USER_ROLES, "SCHEDULER"],
      required: true,
    },
    triggerSource: {
      type: String,
      enum: WEBSITE_SYNC_TRIGGER_SOURCES,
      required: true,
    },
    attempt: {
      type: Number,
      default: 1,
      min: 1,
      max: 4,
      required: true,
    },
    endpointUrl: {
      type: String,
      required: true,
      trim: true,
    },
    inventoryRows: {
      type: Number,
      default: 0,
      min: 0,
    },
    billingRows: {
      type: Number,
      default: 0,
      min: 0,
    },
    inventorySha256: {
      type: String,
      default: "",
      trim: true,
    },
    billingSha256: {
      type: String,
      default: "",
      trim: true,
    },
    httpStatus: {
      type: Number,
      default: null,
    },
    status: {
      type: String,
      enum: WEBSITE_SYNC_LOG_STATUSES,
      required: true,
    },
    errorMessage: {
      type: String,
      default: "",
      trim: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

WebsiteSyncLogSchema.index({ tenantId: 1, createdAt: -1 });
WebsiteSyncLogSchema.index({ tenantId: 1, runId: 1, createdAt: -1 });
WebsiteSyncLogSchema.index({ tenantId: 1, branchId: 1, createdAt: -1 });

export const WebsiteSyncLog: Model<IWebsiteSyncLog> =
  (mongoose.models.WebsiteSyncLog as Model<IWebsiteSyncLog>) ||
  mongoose.model<IWebsiteSyncLog>("WebsiteSyncLog", WebsiteSyncLogSchema);
