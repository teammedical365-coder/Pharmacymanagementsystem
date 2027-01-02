import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import healthRoutes from "./routes/health.routes.js";
import publicRoutes from "./routes/public.routes.js";
import authRoutes from "./routes/auth.routes.js";
import dashboardRoutes from "./routes/dashboard.routes.js";
import superAdminRoutes from "./routes/super-admin.routes.js";
import pharmacyRoutes from "./routes/pharmacy.routes.js";
import masterRoutes from "./routes/master.routes.js";
import stockTransferRoutes from "./routes/stock-transfer.routes.js";
import websiteSyncRoutes from "./routes/website-sync.routes.js";
import { errorHandler, notFoundHandler } from "./middleware/error.middleware.js";

export function createApp() {
  const app = express();

  app.set("trust proxy", true);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );

  const allowedOrigins = (process.env.CORS_ORIGIN ?? "http://localhost:3000")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (
          allowedOrigins.includes(origin) ||
          /^https?:\/\/([a-z0-9-]+\.)?localhost(:\d+)?$/i.test(origin)
        ) {
          callback(null, true);
          return;
        }
        callback(new Error(`Origin ${origin} is not permitted by CORS`));
      },
      credentials: true,
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true }));

  app.use("/api/v1/health", healthRoutes);
  app.use("/api/v1/public", publicRoutes);
  app.use("/api/v1/auth", authRoutes);
  app.use("/api/v1/dashboard", dashboardRoutes);
  app.use("/api/v1/super-admin", superAdminRoutes);
  app.use("/api/v1/pharmacy", pharmacyRoutes);
  app.use("/api/v1/master", masterRoutes);
  app.use("/api/v1/stock-transfers", stockTransferRoutes);
  app.use("/api/v1/website-sync", websiteSyncRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
