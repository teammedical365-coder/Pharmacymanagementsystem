import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { User } from "../src/models/User.js";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config();

const SALT_ROUNDS = 12;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function main() {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error(
      "MONGODB_URI is missing. Configure backend/.env.local first."
    );
  }

  const rl = readline.createInterface({ input, output });

  try {
    console.log("\n=== PharmaOS · Create / Update Platform Super Admin ===\n");

    const name = (await rl.question("Full Name: ")).trim();
    if (name.length < 2) {
      throw new Error("Name must be at least 2 characters.");
    }

    const email = (await rl.question("Work Email: ")).trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      throw new Error("Please enter a valid email address.");
    }

    const password = await rl.question("Password (min 8 chars): ");
    if (password.length < 8) {
      throw new Error("Password must be at least 8 characters.");
    }

    await mongoose.connect(mongoUri, {
      maxPoolSize: 5,
      bufferCommands: false,
      serverSelectionTimeoutMS: 5000,
    });

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

    const existing = await User.findOne({ email });
    if (existing) {
      if (existing.role !== "SUPER_ADMIN") {
        throw new Error(
          `User "${email}" already exists with role "${existing.role}" and cannot be converted.`
        );
      }
      existing.name = name;
      existing.passwordHash = passwordHash;
      existing.isActive = true;
      existing.tenantId = null;
      existing.branchId = null;
      await existing.save();
      console.log(`\nUpdated existing SUPER_ADMIN account: ${email}`);
    } else {
      await User.create({
        name,
        email,
        passwordHash,
        role: "SUPER_ADMIN",
        tenantId: null,
        branchId: null,
        isActive: true,
      });
      console.log(`\nCreated new SUPER_ADMIN account: ${email}`);
    }
  } finally {
    rl.close();
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
}

main().catch((err) => {
  console.error(
    "\nFailed:",
    err instanceof Error ? err.message : String(err)
  );
  process.exitCode = 1;
});
