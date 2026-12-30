import mongoose, { type Document, type Model, Schema, type Types } from "mongoose";

export const COUNTER_DOC_TYPES = [
  "GRN",
  "TRF_CHALLAN",
  "TRF_INV",
  "INV",
  "CN",
  "BILL",
  "RTV",
] as const;

export type CounterDocType = (typeof COUNTER_DOC_TYPES)[number];

export interface ICounter extends Document {
  tenantId: Types.ObjectId;
  branchId: Types.ObjectId;
  fy: string;
  docType: CounterDocType;
  seq: number;
  updatedAt: Date;
}

const CounterSchema = new Schema<ICounter>(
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
    fy: {
      type: String,
      required: true,
      trim: true,
    },
    docType: {
      type: String,
      enum: COUNTER_DOC_TYPES,
      required: true,
    },
    seq: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
  },
  {
    timestamps: { createdAt: false, updatedAt: true },
  }
);

CounterSchema.index(
  { tenantId: 1, branchId: 1, fy: 1, docType: 1 },
  { unique: true }
);

export const Counter: Model<ICounter> =
  (mongoose.models.Counter as Model<ICounter>) ||
  mongoose.model<ICounter>("Counter", CounterSchema);
