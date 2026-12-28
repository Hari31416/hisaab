import type { DatabaseSync, SQLInputValue } from "node:sqlite";

/** The parts of the D1 API that worker/ uses, on top of a SQLite file. */
class Statement {
  constructor(
    private readonly db: DatabaseSync, private readonly sql: string, private readonly params: SQLInputValue[] = [],
  ) {}

  bind(...params: SQLInputValue[]): Statement {
    return new Statement(this.db, this.sql, params);
  }

  execute(): { success: true; results: unknown[]; meta: { duration: number } } {
    const start = performance.now();
    const results = this.db.prepare(this.sql).all(...this.params);
    return { success: true, results, meta: { duration: performance.now() - start } };
  }

  async all() {
    return this.execute();
  }

  async run() {
    return this.execute();
  }

  async first() {
    return this.execute().results[0] ?? null;
  }
}

/** Runs `work` in one transaction. It must not be async, or other requests could join the transaction. */
export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw e;
  }
}

export function asD1(db: DatabaseSync): D1Database {
  return {
    prepare: (sql: string) => new Statement(db, sql),
    batch: async (statements: Statement[]) => transaction(db, () => statements.map((s) => s.execute())),
  } as unknown as D1Database;
}
