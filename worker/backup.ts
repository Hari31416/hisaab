// Parents before children, so a restore satisfies foreign keys.
// Sessions and sign-in links are left out: they are credentials, and nobody needs them back.
export const BACKUP_TABLES = [
  "users", "groups", "group_members", "expenses", "expense_shares", "settlements",
] as const;
const KEEP_DAYS = 90;

const keyFor = (time: number): string => `backups/${new Date(time).toISOString().slice(0, 10)}.json`;

export async function backup(env: Env, time: number): Promise<string> {
  // A batch is one transaction, so the tables are consistent with each other.
  const results = await env.DB.batch(BACKUP_TABLES.map((t) => env.DB.prepare(`SELECT * FROM ${t}`)));
  const tables = Object.fromEntries(BACKUP_TABLES.map((t, i) => [t, results[i]!.results]));
  const key = keyFor(time);
  await env.BACKUPS.put(key, JSON.stringify({ takenAt: new Date(time).toISOString(), tables }), {
    httpMetadata: { contentType: "application/json" },
  });
  await env.BACKUPS.delete(keyFor(time - KEEP_DAYS * 86_400_000));
  return key;
}
