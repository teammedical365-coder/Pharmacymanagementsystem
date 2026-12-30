import { type ClientSession, Types } from "mongoose";
import { Counter, type CounterDocType } from "../models/Counter.js";

export function getIndianFiscalYearCode(date: Date = new Date()): {
  full: string;
  short: string;
} {
  const month = date.getMonth(); // 0 = Jan ... 3 = Apr
  const year = date.getFullYear();
  const startYear = month >= 3 ? year : year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, "0");
  return {
    full: `${startYear}-${endShort}`,
    short: `${String(startYear).slice(-2)}-${endShort}`,
  };
}

export async function generateNextDocNumber(params: {
  tenantId: Types.ObjectId | string;
  branchId: Types.ObjectId | string;
  branchCode: string;
  docType: CounterDocType;
  prefix: string;
  session?: ClientSession;
  date?: Date;
}): Promise<string> {
  const tenantObjId =
    params.tenantId instanceof Types.ObjectId
      ? params.tenantId
      : new Types.ObjectId(params.tenantId);
  const branchObjId =
    params.branchId instanceof Types.ObjectId
      ? params.branchId
      : new Types.ObjectId(params.branchId);

  const fy = getIndianFiscalYearCode(params.date ?? new Date());

  const counter = await Counter.findOneAndUpdate(
    {
      tenantId: tenantObjId,
      branchId: branchObjId,
      fy: fy.full,
      docType: params.docType,
    },
    { $inc: { seq: 1 } },
    {
      upsert: true,
      new: true,
      session: params.session,
    }
  );

  const seqPadded = String(counter.seq).padStart(5, "0");
  const code = params.branchCode.trim().toUpperCase();
  return `${params.prefix}/${code}/${fy.short}/${seqPadded}`;
}
