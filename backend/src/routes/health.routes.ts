import { Router } from "express";
import mongoose from "mongoose";
import { connectDB } from "../config/db.js";

const router = Router();

router.get("/", async (_req, res) => {
  try {
    await connectDB();
    await mongoose.connection.db?.admin().ping();

    res.json({
      status: "ok",
      db: "connected",
      service: "pharma-os-backend",
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[health] Database health check failed:", err);
    res.status(503).json({
      status: "error",
      db: "disconnected",
      service: "pharma-os-backend",
    });
  }
});

export default router;
