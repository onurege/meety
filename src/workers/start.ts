/**
 * Worker process entry point.
 *
 * Run with: npm run workers:dev
 */

// Load .env before any other imports — Next.js does this automatically
// but the worker process runs via tsx and does not.
import "dotenv/config";

import { logger } from "@/lib/logger";
import { botWorker } from "./bot-runner";
import { transcriptionWorker } from "./transcription";
import { analysisWorker } from "./analysis";

const log = logger.child({ service: "workers" });

// Log DB connection info (safe — no password)
const dbUrl = process.env.DATABASE_URL;
if (dbUrl) {
  try {
    const parsed = new URL(dbUrl);
    log.info(
      { dbHost: parsed.hostname, dbPort: parsed.port, dbName: parsed.pathname.slice(1), dbUser: parsed.username },
      "Database connection configured",
    );
  } catch {
    log.info("Database URL configured (could not parse for logging)");
  }
} else {
  log.error("DATABASE_URL is not set — database operations will fail");
}

log.info("Worker process starting...");
log.info({ worker: "bot-runner" }, "Bot runner worker registered");
log.info({ worker: "transcription" }, "Transcription worker registered");
log.info({ worker: "analysis" }, "Analysis worker registered");

// Graceful shutdown
async function shutdown(signal: string) {
  log.info({ signal }, "Shutting down workers...");
  await Promise.all([
    botWorker.close(),
    transcriptionWorker.close(),
    analysisWorker.close(),
  ]);
  log.info("Workers shut down cleanly");
  process.exit(0);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
