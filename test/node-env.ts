// Stands in for "cloudflare:test" and "cloudflare:workers" so api.test.ts also runs on the VM's database.
import { asD1 } from "../server/d1";
import { migrate, openDatabase } from "../server/database";

const db = openDatabase(":memory:");
export const env = { DB: asD1(db), ADMIN_KEY: "test-admin-key-that-is-32-chars-long" };
export const applyD1Migrations = async (): Promise<void> => void migrate(db, "migrations", "unused");
