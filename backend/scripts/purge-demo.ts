import path from "node:path";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { Tenant } from "../src/models/Tenant.js";
import { Branch } from "../src/models/Branch.js";
import { User } from "../src/models/User.js";
import { AuditLog } from "../src/models/AuditLog.js";
import { Counter } from "../src/models/Counter.js";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config();

const LEGACY_TENANT_SCOPED_COLLECTIONS = [
  "suppliers",
  "mastermedicines",
  "inventorybatches",
  "stockledgers",
  "purchasegrns",
  "stocktransfers",
  "salesinvoices",
  "scheduleh1registers",
  "pharmacyinventories",
  "vendors",
  "purchaseinvoices",
  "purchaseinvoicemedicines",
  "pharmacybills",
  "vendorreturns",
  "consumptionlogs",
];

async function purgeDemo() {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error(
      "MONGODB_URI is missing. Configure backend/.env.local first."
    );
  }

  await mongoose.connect(mongoUri, {
    maxPoolSize: 5,
    bufferCommands: false,
    serverSelectionTimeoutMS: 5000,
  });

  const demoTenants = await Tenant.find({
    $or: [
      { subdomain: "demo" },
      { slug: "medtrust" },
      { slug: "medtrust-pharmacy-group" },
    ],
  })
    .select("_id name subdomain slug")
    .lean();

  const demoTenantIds = demoTenants.map((t) => t._id);

  const summary: Record<string, number> = {
    demoTenants: 0,
    branches: 0,
    tenantUsers: 0,
    defaultSuperAdmins: 0,
    counters: 0,
    auditLogs: 0,
    relatedRecords: 0,
  };

  if (demoTenantIds.length > 0 && mongoose.connection.db) {
    const scope = { tenantId: { $in: demoTenantIds } };

    const [brRes, usrRes, cntRes, audRes, tenRes] = await Promise.all([
      Branch.deleteMany(scope),
      User.deleteMany({ ...scope, role: { $ne: "SUPER_ADMIN" } }),
      Counter.deleteMany(scope),
      AuditLog.collection.deleteMany(scope),
      Tenant.deleteMany({ _id: { $in: demoTenantIds } }),
    ]);

    summary.branches = brRes.deletedCount;
    summary.tenantUsers = usrRes.deletedCount;
    summary.counters = cntRes.deletedCount;
    summary.auditLogs = audRes.deletedCount;
    summary.demoTenants = tenRes.deletedCount;

    for (const collName of LEGACY_TENANT_SCOPED_COLLECTIONS) {
      try {
        const res = await mongoose.connection.db
          .collection(collName)
          .deleteMany(scope);
        summary.relatedRecords += res.deletedCount;
      } catch {
        // Collection may not exist yet
      }
    }
  }

  // Delete default demo Super Admin account only; never touch real user accounts
  const defaultAdminRes = await User.deleteMany({
    email: "superadmin@pharmaos.in",
    role: "SUPER_ADMIN",
  });
  summary.defaultSuperAdmins = defaultAdminRes.deletedCount;

  // Delete SEED_BOOTSTRAP audit log entries
  const bootstrapLogsRes = await AuditLog.collection.deleteMany({
    action: "SEED_BOOTSTRAP",
  });
  summary.auditLogs += bootstrapLogsRes.deletedCount;

  const remainingSuperAdmins = await User.find({ role: "SUPER_ADMIN" })
    .select("name email isActive")
    .lean();
  const remainingTenants = await Tenant.find({})
    .select("name subdomain status")
    .lean();

  console.log("\n=== PharmaOS Demo Purge Summary ===");
  console.table(summary);

  console.log("Remaining Platform Super Admin Accounts (Preserved):");
  if (remainingSuperAdmins.length === 0) {
    console.log("  (None — run `npm run create-superadmin` to create one)");
  } else {
    for (const sa of remainingSuperAdmins) {
      console.log(
        `  - ${sa.name} <${sa.email}> (${sa.isActive ? "ACTIVE" : "INACTIVE"})`
      );
    }
  }

  console.log("\nRemaining Real Tenants (Preserved):");
  if (remainingTenants.length === 0) {
    console.log("  (0 tenants — clean slate ready for real tenant onboarding)");
  } else {
    for (const t of remainingTenants) {
      console.log(`  - ${t.name} [${t.subdomain}] (${t.status})`);
    }
  }
  console.log("");
}

purgeDemo()
  .catch((err) => {
    console.error("Purge failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
