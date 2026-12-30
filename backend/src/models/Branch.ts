import mongoose, { type Document, type Model, Schema, type Types } from "mongoose";

export type BranchStatus = "ACTIVE" | "SUSPENDED" | "LOCKED";

export interface IBranch extends Document {
  tenantId: Types.ObjectId;
  name: string;
  code: string;
  isMainBranch: boolean;
  status: BranchStatus;
  pharmacyRegistrationNumber: string;
  gstin: string;
  stateCode: string;
  drugLicense20B: string;
  drugLicense21B: string;
  address: string;
  phone: string;
  createdAt: Date;
  updatedAt: Date;
}

const BranchSchema = new Schema<IBranch>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    isMainBranch: {
      type: Boolean,
      default: false,
      required: true,
    },
    status: {
      type: String,
      enum: ["ACTIVE", "SUSPENDED", "LOCKED"],
      default: "ACTIVE",
      required: true,
    },
    pharmacyRegistrationNumber: {
      type: String,
      trim: true,
      default: "",
    },
    gstin: {
      type: String,
      uppercase: true,
      trim: true,
      default: "",
    },
    stateCode: {
      type: String,
      trim: true,
      default: "",
    },
    drugLicense20B: {
      type: String,
      uppercase: true,
      trim: true,
      default: "",
    },
    drugLicense21B: {
      type: String,
      uppercase: true,
      trim: true,
      default: "",
    },
    address: {
      type: String,
      trim: true,
      default: "",
    },
    phone: {
      type: String,
      trim: true,
      default: "",
    },
  },
  {
    timestamps: true,
  }
);

BranchSchema.index({ tenantId: 1, code: 1 }, { unique: true });

export const Branch: Model<IBranch> =
  (mongoose.models.Branch as Model<IBranch>) ||
  mongoose.model<IBranch>("Branch", BranchSchema);
