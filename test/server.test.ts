import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createServer } from "../server/app";
import { readConfig } from "../server/config";
import { asD1 } from "../server/d1";
import { dailyBackup, migrate, openDatabase } from "../server/database";

const KEY = "test-admin-key-that-is-32-chars-long";
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "hisaab-")); });
afterEach(() => rmSync(dir, { recursive: true }));

describe("configuration", () => {
  const read = (env: Record<string, string>) => readConfig({ PUBLIC_URL: "https://h.test", ADMIN_KEY: KEY, ...env });
  it("fills defaults, also for empty values", () => {
    expect(read({ PORT: "", PUBLIC_URL: "https://h.test/" })).toMatchObject({ PORT: 8787, PUBLIC_URL: "https://h.test" });
  });
  it("names the variable that is wrong", () => {
    expect(() => read({ ADMIN_KEY: "short" })).toThrow(/ADMIN_KEY must be 32/);
    expect(() => read({ PUBLIC_URL: "http://h.test" })).toThrow(/PUBLIC_URL must start with https/);
    expect(() => read({ PUBLIC_URL: "https://h.test/app" })).toThrow(/PUBLIC_URL must not have a path/);
    expect(() => readConfig({})).toThrow(/PUBLIC_URL must be the full address[^]*ADMIN_KEY is missing/);
  });
});

describe("database file", () => {
  it("keeps data when upgrading, and copies the database first", () => {
    const old = join(dir, "old");
    const backups = join(dir, "backups");
    mkdirSync(old);
    copyFileSync("migrations/0001_init.sql", join(old, "0001_init.sql"));
    const db = openDatabase(join(dir, "h.db"));
    expect(migrate(db, old, backups)).toEqual(["0001_init.sql"]);
    db.exec(`INSERT INTO users (id, name, created_at) VALUES ('u', 'Asha', '');
      INSERT INTO groups (id, name, created_by, created_at) VALUES ('g', 'Trip', 'u', '');
      INSERT INTO expenses VALUES ('e', 'g', 'Tea', 500, 'u', 'equal', '2026-01-01', 'u', '');
      INSERT INTO expense_shares VALUES ('e', 'u', 500, 0);`);
    expect(migrate(db, "migrations", backups).length).toBeGreaterThan(0);
    expect(migrate(db, "migrations", backups)).toEqual([]);
    expect(db.prepare("SELECT amount FROM expense_shares").all()).toMatchObject([{ amount: 500 }]);
    expect(readdirSync(backups)).toEqual([expect.stringMatching(/^before-0002_.*\.db$/)]);
    db.close();
  });

  it("undoes a migration that fails", () => {
    writeFileSync(join(dir, "0001_bad.sql"), "CREATE TABLE a (id); SELECT * FROM missing;");
    const db = openDatabase(":memory:");
    expect(() => migrate(db, dir, dir)).toThrow(/missing/);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'a'").all()).toEqual([]);
  });

  it("undoes a whole batch when one statement fails", async () => {
    const d1 = asD1(openDatabase(":memory:"));
    await d1.prepare("CREATE TABLE a (id INTEGER PRIMARY KEY)").run();
    const insert = d1.prepare("INSERT INTO a VALUES (?)");
    await expect(d1.batch([insert.bind(1), insert.bind(1)])).rejects.toThrow(/UNIQUE constraint failed/);
    expect(await d1.prepare("SELECT * FROM a").first()).toBeNull();
  });

  it("makes one restorable backup a day and deletes old ones", () => {
    const db = openDatabase(join(dir, "h.db"));
    migrate(db, "migrations", dir);
    db.exec("INSERT INTO users (id, name, created_at) VALUES ('u', 'Asha', '')");
    const backups = join(dir, "backups");
    const now = Date.parse("2026-12-28T10:00:00Z");
    expect(dailyBackup(db, backups, 2, now - 5 * 86_400_000)).not.toBeNull();
    writeFileSync(join(backups, "mine.db"), "");
    const file = dailyBackup(db, backups, 2, now)!;
    expect(dailyBackup(db, backups, 2, now)).toBeNull();
    expect(readdirSync(backups).sort()).toEqual(["hisaab-2026-12-28.db", "mine.db"]);
    const copy = openDatabase(file);
    expect(copy.prepare("SELECT name FROM users").all()).toMatchObject([{ name: "Asha" }]);
    copy.close();
    db.close();
  });
});

describe("server behind a proxy", () => {
  // The proxy talks plain http to the server. PUBLIC_URL is what people open.
  async function request(path: string, init: RequestInit = {}, publicUrl = "https://h.test") {
    writeFileSync(join(dir, "index.html"), "<title>Hisaab</title>");
    mkdirSync(join(dir, "assets"), { recursive: true });
    writeFileSync(join(dir, "assets/a-1.js"), "1");
    const db = openDatabase(":memory:");
    migrate(db, "migrations", dir);
    return createServer({ DB: asD1(db), ADMIN_KEY: KEY } as Env, publicUrl, dir).request(`http://127.0.0.1:8787${path}`, init);
  }
  const setup = (origin: string): RequestInit => ({
    method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ key: KEY, name: "Asha" }),
  });

  it("marks the cookie Secure and accepts only the public origin", async () => {
    const res = await request("/api/setup", setup("https://h.test"));
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toMatch(/Secure/);
    expect((await request("/api/setup", setup("http://127.0.0.1:8787"))).status).toBe(403);
  });
  it("leaves Secure off on plain localhost", async () => {
    const res = await request("/api/setup", setup("http://localhost:8787"), "http://localhost:8787");
    expect(res.headers.get("set-cookie")).not.toMatch(/Secure/);
    expect(res.headers.get("strict-transport-security")).toBeNull();
  });
  it("serves pages, files and health", async () => {
    const page = await request("/groups/abc");
    expect(await page.text()).toContain("Hisaab");
    expect(page.headers.get("cache-control")).toBe("no-cache");
    expect(page.headers.get("x-frame-options")).toBe("DENY");
    expect(page.headers.get("strict-transport-security")).toContain("max-age");
    expect((await request("/assets/a-1.js")).headers.get("cache-control")).toContain("immutable");
    expect((await request("/assets/gone.js")).status).toBe(404);
    expect((await request("/healthz")).status).toBe(200);
    expect((await request("/api/home")).status).toBe(401);
  });
  it("refuses a very large body", async () => {
    const res = await request("/api/setup", { ...setup("https://h.test"), body: "x".repeat(200_000) });
    expect(res.status).toBe(413);
  });
});
