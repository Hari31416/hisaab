import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { createServer } from "./app";
import { readConfig } from "./config";
import type { Config } from "./config";
import { asD1 } from "./d1";
import { dailyBackup, migrate, openDatabase } from "./database";

const HOUR = 3_600_000;

function log(level: "info" | "error", message: string, fields: Record<string, unknown> = {}): void {
  console[level](JSON.stringify({ time: new Date().toISOString(), level, message, ...fields }));
}

function loadConfig(): Config {
  try {
    return readConfig(process.env);
  } catch (e) {
    console.error(`Fix the configuration:\n${(e as Error).message}`);
    process.exit(1);
  }
}

const config = loadConfig();
// The database and its copies are readable only by the user running the server.
process.umask(0o077);
mkdirSync(config.DATA_DIR, { recursive: true });
const backupsDir = join(config.DATA_DIR, "backups");
const db = openDatabase(join(config.DATA_DIR, "hisaab.db"));
const applied = migrate(db, "migrations", backupsDir);
if (applied.length > 0) log("info", "migrations applied", { applied });

// Checking every hour means a backup missed while the machine was off is made at the next start.
function backUp(): void {
  try {
    const file = dailyBackup(db, backupsDir, config.BACKUP_DAYS);
    if (file) log("info", "backup written", { file });
  } catch (e) {
    log("error", "backup failed", { error: String(e) });
  }
}
backUp();
setInterval(backUp, HOUR).unref();

const env = { DB: asD1(db), ADMIN_KEY: config.ADMIN_KEY } as Env;
const server = serve(
  { fetch: createServer(env, config.PUBLIC_URL, "dist").fetch, hostname: config.HOST, port: config.PORT },
  () => log("info", "listening", { host: config.HOST, port: config.PORT, publicUrl: config.PUBLIC_URL }),
);

for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
    if ("closeIdleConnections" in server) server.closeIdleConnections();
  });
