import type { Context } from "hono";
import type { AppEnv } from "./app";

let warm = false;

/** Starts the Server-Timing list. "cold" marks the first request a new Worker instance handles. */
export function startTiming(c: Context<AppEnv>): () => void {
  const start = performance.now();
  const entries = warm ? [] : ["cold"];
  warm = true;
  c.set("timings", entries);
  return () => {
    entries.push(`total;dur=${Math.round(performance.now() - start)}`);
    c.header("Server-Timing", entries.join(", "));
  };
}

/**
 * Times one trip to the database. "trip" includes the network, "sql" is only the queries.
 * The clock in a Worker moves only while it waits, so time spent running code shows as 0.
 */
export async function timedBatch(
  c: Context<AppEnv>, name: string, statements: D1PreparedStatement[],
): Promise<D1Result[]> {
  const start = performance.now();
  const results = await c.env.DB.batch(statements);
  const sql = results.reduce((sum, r) => sum + r.meta.duration, 0);
  c.var.timings.push(`${name}-trip;dur=${Math.round(performance.now() - start)}`, `${name}-sql;dur=${sql.toFixed(1)}`);
  return results;
}
