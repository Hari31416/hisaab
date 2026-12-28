import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { transaction } from "./d1";

const DAILY = /^hisaab-(\d{4}-\d{2}-\d{2})\.db$/;

export function openDatabase(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  return db;
}

/** Writes a complete copy of the database. The rename means a crash never leaves half a file under the real name. */
function copyTo(db: DatabaseSync, file: string): void {
  const partial = `${file}.partial`;
  rmSync(partial, { force: true });
  db.prepare("VACUUM INTO ?").run(partial);
  renameSync(partial, file);
}

/**
 * Applies new files from migrations/ in order and returns their names.
 * The table matches the one Wrangler keeps in D1, so a D1 export can be used here.
 */
export function migrate(db: DatabaseSync, migrationsDir: string, backupsDir: string): string[] {
  db.exec(`CREATE TABLE IF NOT EXISTS d1_migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE,
    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)`);
  const applied = new Set(db.prepare("SELECT name FROM d1_migrations").all().map((row) => row.name));
  const pending = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql") && !applied.has(f)).sort();
  if (pending.length > 0 && applied.size > 0) {
    mkdirSync(backupsDir, { recursive: true });
    copyTo(db, join(backupsDir, `before-${pending[0]!.replace(/\.sql$/, "")}.db`));
  }
  for (const name of pending)
    transaction(db, () => {
      db.exec("PRAGMA defer_foreign_keys = ON");
      db.exec(readFileSync(join(migrationsDir, name), "utf8"));
      db.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(name);
    });
  return pending;
}

/** Makes today's backup unless it exists, and deletes daily backups older than keepDays. */
export function dailyBackup(db: DatabaseSync, backupsDir: string, keepDays: number, now = Date.now()): string | null {
  const day = (time: number): string => new Date(time).toISOString().slice(0, 10);
  const file = join(backupsDir, `hisaab-${day(now)}.db`);
  if (existsSync(file)) return null;
  mkdirSync(backupsDir, { recursive: true });
  copyTo(db, file);
  const oldest = day(now - keepDays * 86_400_000);
  for (const name of readdirSync(backupsDir)) {
    const date = DAILY.exec(name)?.[1];
    if (date && date < oldest) rmSync(join(backupsDir, name));
  }
  return file;
}
