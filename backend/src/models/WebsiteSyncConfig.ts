import mongoose, { type Document, type Model, Schema, type Types } from "mongoose";

export const WEBSITE_SYNC_PLATFORM_TYPES = [
  "html_php",
  "wordpress",
  "nextjs_node",
  "nextjs_serverless",
  "react_static_edge",
  "custom_api",
] as const;

export type WebsiteSyncPlatformType =
  (typeof WEBSITE_SYNC_PLATFORM_TYPES)[number];

export const WEBSITE_SYNC_BILLING_MODES = [
  "anonymized_lines",
  "medicine_summary",
] as const;

export type WebsiteSyncBillingMode =
  (typeof WEBSITE_SYNC_BILLING_MODES)[number];

export const WEBSITE_SYNC_SYNC_SCOPES = ["all_active", "selected"] as const;
export type WebsiteSyncSyncScope = (typeof WEBSITE_SYNC_SYNC_SCOPES)[number];

export const WEBSITE_SYNC_FREQUENCIES = [
  "weekly",
  "daily",
  "monthly",
  "custom_days",
] as const;
export type WebsiteSyncFrequency = (typeof WEBSITE_SYNC_FREQUENCIES)[number];

export const WEBSITE_SYNC_WEEK_RANGE_MODES = [
  "previous_completed_week",
  "current_week_to_date",
] as const;
export type WebsiteSyncWeekRangeMode =
  (typeof WEBSITE_SYNC_WEEK_RANGE_MODES)[number];

export const WEBSITE_SYNC_RUN_STATUSES = [
  "running",
  "success",
  "partial",
  "failed",
  "never",
] as const;
export type WebsiteSyncRunStatus = (typeof WEBSITE_SYNC_RUN_STATUSES)[number];

export interface IWebsiteSyncConfig extends Document {
  tenantId: Types.ObjectId;
  enabled: boolean;
  syncScope: WebsiteSyncSyncScope;
  selectedBranchIds: Types.ObjectId[];
  platformType: WebsiteSyncPlatformType;
  storeDisplayName: string;
  storeCode: string;
  endpointUrl: string;
  publicPageUrl: string;
  secretKeyEncrypted: string;
  billingMode: WebsiteSyncBillingMode;
  includePtrPtc: boolean;
  autoSyncEnabled: boolean;
  frequency: WebsiteSyncFrequency;
  daysOfWeek: number[];
  dayOfMonth: number;
  timeOfDay: string;
  timezone: string;
  weekRangeMode: WebsiteSyncWeekRangeMode;
  nextRunAt: Date | null;
  lockUntil: Date | null;
  activeRunId: string | null;
  retryCount: number;
  pendingRetryBranchIds: Types.ObjectId[];
  lastRunId: string | null;
  lastRunAt: Date | null;
  lastWeekKey: string | null;
  lastRunStatus: WebsiteSyncRunStatus;
  lastSyncedCount: number;
  lastTotalCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const TIME_OF_DAY_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const WebsiteSyncConfigSchema = new Schema<IWebsiteSyncConfig>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
      unique: true,
    },
    enabled: {
      type: Boolean,
      default: false,
      required: true,
    },
    syncScope: {
      type: String,
      enum: WEBSITE_SYNC_SYNC_SCOPES,
      default: "all_active",
      required: true,
    },
    selectedBranchIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "Branch" }],
      default: [],
    },
    platformType: {
      type: String,
      enum: WEBSITE_SYNC_PLATFORM_TYPES,
      default: "html_php",
      required: true,
    },
    storeDisplayName: {
      type: String,
      default: "",
      trim: true,
    },
    storeCode: {
      type: String,
      default: "",
      trim: true,
    },
    endpointUrl: {
      type: String,
      default: "",
      trim: true,
    },
    publicPageUrl: {
      type: String,
      default: "",
      trim: true,
    },
    secretKeyEncrypted: {
      type: String,
      default: "",
      select: false,
    },
    billingMode: {
      type: String,
      enum: WEBSITE_SYNC_BILLING_MODES,
      default: "anonymized_lines",
      required: true,
    },
    includePtrPtc: {
      type: Boolean,
      default: true,
      required: true,
    },
    autoSyncEnabled: {
      type: Boolean,
      default: false,
      required: true,
    },
    frequency: {
      type: String,
      enum: WEBSITE_SYNC_FREQUENCIES,
      default: "weekly",
      required: true,
    },
    daysOfWeek: {
      type: [Number],
      default: () => [1],
      validate: {
        validator: (arr: number[]) =>
          Array.isArray(arr) &&
          arr.every((d) => Number.isInteger(d) && d >= 0 && d <= 6),
        message: "daysOfWeek must contain integers between 0 (Sun) and 6 (Sat).",
      },
    },
    dayOfMonth: {
      type: Number,
      default: 1,
      min: 1,
      max: 31,
      required: true,
    },
    timeOfDay: {
      type: String,
      default: "06:00",
      trim: true,
      validate: {
        validator: (v: string) => TIME_OF_DAY_RE.test(v),
        message: "timeOfDay must use 24-hour HH:mm format.",
      },
    },
    timezone: {
      type: String,
      default: "Asia/Kolkata",
      trim: true,
      required: true,
    },
    weekRangeMode: {
      type: String,
      enum: WEBSITE_SYNC_WEEK_RANGE_MODES,
      default: "previous_completed_week",
      required: true,
    },
    nextRunAt: {
      type: Date,
      default: null,
    },
    lockUntil: {
      type: Date,
      default: null,
    },
    activeRunId: {
      type: String,
      default: null,
      trim: true,
    },
    retryCount: {
      type: Number,
      default: 0,
      min: 0,
      max: 3,
      required: true,
    },
    pendingRetryBranchIds: {
      type: [{ type: Schema.Types.ObjectId, ref: "Branch" }],
      default: [],
    },
    lastRunId: {
      type: String,
      default: null,
      trim: true,
    },
    lastRunAt: {
      type: Date,
      default: null,
    },
    lastWeekKey: {
      type: String,
      default: null,
      trim: true,
    },
    lastRunStatus: {
      type: String,
      enum: WEBSITE_SYNC_RUN_STATUSES,
      default: "never",
      required: true,
    },
    lastSyncedCount: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    lastTotalCount: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

WebsiteSyncConfigSchema.index({
  autoSyncEnabled: 1,
  enabled: 1,
  nextRunAt: 1,
  lockUntil: 1,
});
WebsiteSyncConfigSchema.index({ tenantId: 1, storeCode: 1 });

export const WebsiteSyncConfig: Model<IWebsiteSyncConfig> =
  (mongoose.models.WebsiteSyncConfig as Model<IWebsiteSyncConfig>) ||
  mongoose.model<IWebsiteSyncConfig>(
    "WebsiteSyncConfig",
    WebsiteSyncConfigSchema
  );
