import path from "node:path";
import dotenv from "dotenv";
import { createApp } from "./app.js";
import { connectDB, disconnectDB } from "./config/db.js";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config();

const port = Number(process.env.PORT ?? 5000);
const app = createApp();

async function start() {
  const server = app.listen(port, () => {
    console.log(`[backend] PharmaOS API listening on http://localhost:${port}`);
  });

  connectDB()
    .then(() => {
      console.log("[backend] MongoDB connected");
    })
    .catch((err) => {
      console.warn(
        "[backend] Initial MongoDB connection warning (will retry per request):",
        err instanceof Error ? err.message : err
      );
    });

  const shutdown = async (signal: string) => {
    console.log(`[backend] Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

void start();
