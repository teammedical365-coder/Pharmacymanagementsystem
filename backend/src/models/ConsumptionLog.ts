import mongoose, { type Document, type Model, Schema, type Types } from "mongoose";

export const CONSUMPTION_REASONS = [
  "Staff Use",
  "Emergency / First Aid",
  "Sample / Promotional",
  "Damaged / Expired Write-off",
] as const;

export type ConsumptionReason = (typeof CONSUMPTION_REASONS)[number];

export interface IConsumptionLog extends Document {
  tenantId: Types.ObjectId;
  branchId: Types.ObjectId;
  inventoryId: Types.ObjectId;
  medicineName: string;
  batchNumber: string;
  quantity: number;
  reason: ConsumptionReason;
  givenTo: string;
  unitCost: number;
  recordedBy: Types.ObjectId;
  impersonatedBy: Types.ObjectId | null;
  date: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ConsumptionLogSchema = new Schema<IConsumptionLog>(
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
    inventoryId: {
      type: Schema.Types.ObjectId,
      ref: "PharmacyInventory",
      required: true,
    },
    medicineName: {
      type: String,
      required: true,
      trim: true,
    },
    batchNumber: {
      type: String,
      default: "",
      trim: true,
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
    },
    reason: {
      type: String,
      enum: CONSUMPTION_REASONS,
      required: true,
    },
    givenTo: {
      type: String,
      default: "",
      trim: true,
    },
    unitCost: {
      type: Number,
      default: 0,
      min: 0,
    },
    recordedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    impersonatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    date: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

ConsumptionLogSchema.index({ tenantId: 1, branchId: 1, createdAt: -1 });

export const ConsumptionLog: Model<IConsumptionLog> =
  (mongoose.models.ConsumptionLog as Model<IConsumptionLog>) ||
  mongoose.model<IConsumptionLog>("ConsumptionLog", ConsumptionLogSchema);
