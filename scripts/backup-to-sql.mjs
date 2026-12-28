// Turns a backup JSON file into SQL for an empty, migrated database.
// Usage: node scripts/backup-to-sql.mjs backup.json > restore.sql
import { readFileSync } from "node:fs";

const { tables } = JSON.parse(readFileSync(process.argv[2], "utf8"));
const literal = (v) =>
  v === null ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replaceAll("'", "''")}'`;

for (const [table, rows] of Object.entries(tables))
  for (const row of rows)
    console.log(
      `INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).map(literal).join(", ")});`,
    );
