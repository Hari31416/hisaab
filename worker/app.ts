import { Hono } from "hono";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { Expense, GroupDetail, HomeData, JoinInfo, Me, Person, RecentEntry, Settlement } from "../shared/api";
import { CATEGORIES, GROUP_ICONS } from "../shared/categories";
import type { Category, GroupIcon } from "../shared/categories";
import { MAX_AMOUNT, simplifyDebts, splitAmount, SplitError } from "../shared/money";
import type { SplitType } from "../shared/money";
import type { LedgerEntry, SpendingData } from "../shared/spending";
import {
  createLink, DEVICE_TTL, endSession, INVITE_TTL, readLink, redeemLink, SESSION_USER, sessionParams, sha256, startSession,
  toUser, userStatement,
} from "./auth";
import { startTiming, timedBatch } from "./timing";

export type AppEnv = { Bindings: Env; Variables: { me: Me; timings: string[] } };
const HISTORY_LIMIT = 300;

const name = z.string().trim().min(1, "Enter a name").max(40, "Keep names under 40 characters");
const amount = z.number().int().positive("Enter an amount above zero").max(MAX_AMOUNT, "That amount is too large");
const date = z.iso.date();
const id = z.string().min(1).max(64);
const groupBody = z.object({ name, icon: z.enum(GROUP_ICONS) });
const expenseBody = z.object({
  description: z.string().trim().min(1, "Say what it was for").max(120),
  amount,
  category: z.enum(CATEGORIES),
  paidBy: id,
  spentOn: date,
  splitType: z.enum(["equal", "exact", "percent", "shares"]),
  split: z.array(z.object({ userId: id, value: z.number().int().min(0).max(MAX_AMOUNT) })).min(1).max(50),
});

const fail = (status: 400 | 401 | 403 | 404 | 409, message: string): HTTPException =>
  new HTTPException(status, { message });

async function body<T>(c: Context<AppEnv>, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw fail(400, parsed.error.issues[0]?.message ?? "Invalid request");
  return parsed.data;
}

async function memberIds(db: D1Database, groupId: string): Promise<Set<string>> {
  const { results } = await db.prepare("SELECT user_id FROM group_members WHERE group_id = ?")
    .bind(groupId).all<{ user_id: string }>();
  return new Set(results.map((r) => r.user_id));
}

/** Non-members get the same 404 as a missing group, so ids reveal nothing. */
async function requireMember(c: Context<AppEnv>, groupId: string): Promise<Set<string>> {
  const members = await memberIds(c.env.DB, groupId);
  if (!members.has(c.var.me.id)) throw fail(404, "Group not found");
  return members;
}

async function requireUsers(db: D1Database, ids: string[]): Promise<void> {
  const marks = ids.map(() => "?").join(",");
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM users WHERE id IN (${marks})`)
    .bind(...ids).first<{ n: number }>();
  if (row?.n !== ids.length) throw fail(400, "Someone you picked no longer exists");
}

function requireAdmin(c: Context<AppEnv>): void {
  if (!c.var.me.isAdmin) throw fail(403, "Only the admin can do this");
}

const isUniqueError = (e: unknown): boolean =>
  e instanceof Error && e.message.includes("UNIQUE constraint failed");

/** Runs a write that sets someone's name, and explains the error when another person has it. */
async function withName<T>(newName: string | undefined, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (e) {
    if (isUniqueError(e)) throw fail(409, `There is already someone called ${newName}`);
    throw e;
  }
}

function sharesFor(input: z.infer<typeof expenseBody>, members: Set<string>) {
  if (![input.paidBy, ...input.split.map((s) => s.userId)].every((u) => members.has(u)))
    throw fail(400, "Everyone in an expense must be in the group");
  try {
    return splitAmount(input.amount, input.splitType, input.split);
  } catch (e) {
    if (e instanceof SplitError) throw fail(400, e.message);
    throw e;
  }
}

function insertShares(db: D1Database, expenseId: string, shares: ReturnType<typeof sharesFor>) {
  return shares.map((s) =>
    db.prepare("INSERT INTO expense_shares (expense_id, user_id, amount, input) VALUES (?, ?, ?, ?)")
      .bind(expenseId, s.userId, s.amount, s.input));
}

/**
 * One row per (group, user) amount. Summing gives net: positive means they are owed.
 * The filter goes inside each part so SQLite uses the group indexes instead of reading every row.
 */
const ledger = (groupFilter: string): string => `
  SELECT group_id, paid_by AS user_id, amount FROM expenses WHERE group_id ${groupFilter}
  UNION ALL SELECT e.group_id, s.user_id, -s.amount FROM expenses e JOIN expense_shares s ON s.expense_id = e.id
    WHERE e.group_id ${groupFilter}
  UNION ALL SELECT group_id, from_user, amount FROM settlements WHERE group_id ${groupFilter}
  UNION ALL SELECT group_id, to_user, -amount FROM settlements WHERE group_id ${groupFilter}`;
const MY_GROUPS = `IN (SELECT group_id FROM group_members WHERE user_id = ${SESSION_USER})`;
const RECENT_LIMIT = 8;

export const app = new Hono<AppEnv>().basePath("/api");

app.onError((e, c) => {
  if (e instanceof HTTPException) return c.json({ error: e.message }, e.status);
  console.error(JSON.stringify({
    level: "error", method: c.req.method, path: c.req.path,
    message: e instanceof Error ? e.message : String(e), stack: e instanceof Error ? e.stack : undefined,
  }));
  return c.json({ error: "Something went wrong. Try again." }, 500);
});
app.notFound((c) => c.json({ error: "Not found" }, 404));

app.use(async (c, next) => {
  const finish = startTiming(c);
  await next();
  finish();
});

/** Browsers set these headers themselves, so another site cannot fake them. */
function isSameOrigin(c: Context<AppEnv>): boolean {
  const site = c.req.header("sec-fetch-site");
  return site ? site === "same-origin" : c.req.header("origin") === new URL(c.req.url).origin;
}

// The cookie is SameSite=Lax, which still allows writes from sibling subdomains. This stops those too.
app.use(async (c, next) => {
  if (c.req.method !== "GET" && c.req.method !== "HEAD" && !isSameOrigin(c))
    throw fail(403, "Cross-site request blocked");
  await next();
  c.header("Cache-Control", "no-store");
});

/** Creates the admin the first time. After that the same key signs the admin back in. */
app.post("/setup", async (c) => {
  const input = await body(c, z.object({ key: z.string().max(200), name: name.optional() }));
  if (!c.env.ADMIN_KEY || c.env.ADMIN_KEY.length < 32) throw fail(403, "ADMIN_KEY must be set to 32 or more characters");
  // Comparing hashes keeps timing from revealing how much of the key matched.
  if ((await sha256(input.key)) !== (await sha256(c.env.ADMIN_KEY))) throw fail(403, "That admin key is not right");
  const find = c.env.DB.prepare("SELECT id FROM users WHERE is_admin = 1");
  let admin = await find.first<{ id: string }>();
  if (!admin) {
    if (!input.name) throw fail(400, "Enter your name to create the admin account");
    await c.env.DB.prepare("INSERT OR IGNORE INTO users (id, name, is_admin, created_at) VALUES (?, ?, 1, ?)")
      .bind(crypto.randomUUID(), input.name, new Date().toISOString()).run();
    admin = await find.first<{ id: string }>();
  }
  await startSession(c, admin!.id);
  return c.json({ ok: true });
});

const token = z.string().max(200);
const badLink = () => fail(403, "This link has expired or was already used. Ask the admin for a new one.");

/** A POST so that the token stays out of URLs and logs. It does not use up the link. */
app.post("/join/check", async (c) => {
  const input = await body(c, z.object({ token }));
  const link = await readLink(c.env.DB, input.token);
  if (!link) throw badLink();
  return c.json({ name: link.joined ? null : link.name } satisfies JoinInfo);
});

app.post("/join", async (c) => {
  const input = await body(c, z.object({ token, name: name.optional() }));
  const userId = await withName(input.name, () => redeemLink(c.env.DB, input.token, input.name));
  if (!userId) throw badLink();
  await startSession(c, userId);
  return c.json({ ok: true });
});

app.post("/logout", async (c) => {
  await endSession(c);
  return c.json({ ok: true });
});

/**
 * Checks the session and reads data in one trip to the database. The statements run before the
 * session is known to be valid, so they must only read, and nothing is returned unless it is.
 */
async function readSignedIn(
  c: Context<AppEnv>, statements: (params: [string, string]) => D1PreparedStatement[],
): Promise<D1Result[]> {
  const params = await sessionParams(c);
  if (!params) throw fail(401, "Sign in first");
  const [user, ...results] = await timedBatch(c, "db", [userStatement(c.env.DB, params), ...statements(params)]);
  const me = toUser(user);
  if (!me) throw fail(401, "Sign in first");
  c.set("me", me);
  return results;
}

// Every route below needs a session. These three check it themselves, through readSignedIn.
const CHECKS_OWN_SESSION = /^\/api\/(?:home|spending|groups\/[^/]+)$/;
app.use(async (c, next) => {
  if (!(c.req.method === "GET" && CHECKS_OWN_SESSION.test(c.req.path))) {
    const params = await sessionParams(c);
    const me = params && toUser((await timedBatch(c, "session", [userStatement(c.env.DB, params)]))[0]);
    if (!me) throw fail(401, "Sign in first");
    c.set("me", me);
  }
  await next();
});

async function rename(c: Context<AppEnv>, userId: string): Promise<void> {
  const input = await body(c, z.object({ name }));
  const row = await withName(input.name, () =>
    c.env.DB.prepare("UPDATE users SET name = ? WHERE id = ? RETURNING id").bind(input.name, userId).first());
  if (!row) throw fail(404, "Person not found");
}

app.get("/me", (c) => c.json(c.var.me));

app.put("/me", async (c) => {
  await rename(c, c.var.me.id);
  return c.json({ ok: true });
});

app.post("/me/link", async (c) => c.json(await createLink(c.env.DB, c.var.me.id, DEVICE_TTL)));

app.get("/users", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT id, name, is_admin, joined_at FROM users ORDER BY name",
  ).all<{ id: string; name: string; is_admin: number; joined_at: string | null }>();
  return c.json(results.map((u): Person => ({
    id: u.id, name: u.name, isAdmin: u.is_admin === 1, joined: u.joined_at !== null,
  })));
});

app.post("/users", async (c) => {
  requireAdmin(c);
  const input = await body(c, z.object({ name }));
  const userId = crypto.randomUUID();
  await withName(input.name, () =>
    c.env.DB.prepare("INSERT INTO users (id, name, created_at) VALUES (?, ?, ?)")
      .bind(userId, input.name, new Date().toISOString()).run());
  return c.json({ id: userId, ...(await createLink(c.env.DB, userId, INVITE_TTL)) }, 201);
});

app.put("/users/:id", async (c) => {
  requireAdmin(c);
  await rename(c, c.req.param("id"));
  return c.json({ ok: true });
});

app.post("/users/:id/link", async (c) => {
  requireAdmin(c);
  const user = await c.env.DB.prepare("SELECT id FROM users WHERE id = ?").bind(c.req.param("id")).first();
  if (!user) throw fail(404, "Person not found");
  return c.json(await createLink(c.env.DB, c.req.param("id"), INVITE_TTL));
});

/** Signs someone out everywhere. Their name and past expenses stay. */
app.delete("/users/:id/access", async (c) => {
  requireAdmin(c);
  const userId = c.req.param("id");
  if (userId === c.var.me.id) throw fail(400, "You cannot remove your own access");
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId),
    c.env.DB.prepare("DELETE FROM login_links WHERE user_id = ?").bind(userId),
    c.env.DB.prepare("UPDATE users SET joined_at = NULL WHERE id = ?").bind(userId),
  ]);
  return c.json({ ok: true });
});

app.get("/home", async (c) => {
  const db = c.env.DB;
  const [groups, members, recent] = await readSignedIn(c, (params) => [
    db.prepare(`SELECT id, name, icon FROM groups WHERE id ${MY_GROUPS} ORDER BY created_at DESC`).bind(...params),
    db.prepare(
      `SELECT m.group_id AS groupId, u.id, u.name, COALESCE(l.net, 0) AS net
       FROM group_members m JOIN users u ON u.id = m.user_id
       LEFT JOIN (SELECT group_id, user_id, SUM(amount) AS net FROM (${ledger(MY_GROUPS)}) GROUP BY group_id, user_id) l
         ON l.group_id = m.group_id AND l.user_id = m.user_id
       WHERE m.group_id ${MY_GROUPS} ORDER BY u.name`).bind(...params),
    db.prepare(
      `SELECT e.id, e.group_id AS groupId, e.description, e.category, e.amount, e.spent_on AS "on", e.paid_by AS "from", NULL AS "to",
         (CASE WHEN e.paid_by = ${SESSION_USER} THEN e.amount ELSE 0 END) - COALESCE(s.amount, 0) AS mine, e.created_at AS at
       FROM expenses e LEFT JOIN expense_shares s ON s.expense_id = e.id AND s.user_id = ${SESSION_USER}
       WHERE e.group_id ${MY_GROUPS}
       UNION ALL
       SELECT id, group_id, NULL, NULL, amount, paid_on, from_user, to_user,
         CASE ${SESSION_USER} WHEN from_user THEN amount WHEN to_user THEN -amount ELSE 0 END, created_at
       FROM settlements WHERE group_id ${MY_GROUPS}
       ORDER BY at DESC LIMIT ${RECENT_LIMIT}`).bind(...params),
  ]);
  const me = c.var.me.id;
  const people = members!.results as { groupId: string; id: string; name: string; net: number }[];
  const home: HomeData = { groups: [], transfers: [], names: {}, recent: [] };
  for (const p of people) home.names[p.id] = p.name;
  for (const g of groups!.results as { id: string; name: string; icon: GroupIcon }[]) {
    const mine = people.filter((p) => p.groupId === g.id);
    home.groups.push({
      ...g, memberIds: mine.map((p) => p.id), net: mine.find((p) => p.id === me)?.net ?? 0,
    });
    for (const t of simplifyDebts(mine.map((p) => ({ userId: p.id, net: p.net }))))
      if (t.from === me || t.to === me) home.transfers.push({ ...t, groupId: g.id });
  }
  home.recent = (recent!.results as (RecentEntry & { at: string })[]).map(({ at: _, ...entry }) => entry);
  return c.json(home);
});

/** Every entry in the viewer's groups between two dates. The page searches, totals and exports from this. */
app.get("/spending", async (c) => {
  const range = z.object({ from: date.default("0000-01-01"), to: date.default("9999-12-31") })
    .safeParse({ from: c.req.query("from"), to: c.req.query("to") });
  if (!range.success) throw fail(400, "Use dates like 2026-12-31");
  const db = c.env.DB;
  const [groups, people, expenses, shares, payments] = await readSignedIn(c, (params) => {
    const query = (sql: string) => db.prepare(sql).bind(...params, range.data.from, range.data.to);
    return [
      db.prepare(`SELECT id, name FROM groups WHERE id ${MY_GROUPS} ORDER BY name`).bind(...params),
      db.prepare(`SELECT DISTINCT u.id, u.name FROM group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id ${MY_GROUPS}`)
        .bind(...params),
      query(`SELECT id, group_id AS groupId, description, category, amount, spent_on AS "on", paid_by AS "from", NULL AS "to", created_at AS at
             FROM expenses WHERE group_id ${MY_GROUPS} AND spent_on BETWEEN ?3 AND ?4`),
      query(`SELECT s.expense_id AS id, s.user_id AS userId, s.amount FROM expenses e JOIN expense_shares s ON s.expense_id = e.id
             WHERE e.group_id ${MY_GROUPS} AND e.spent_on BETWEEN ?3 AND ?4`),
      query(`SELECT id, group_id AS groupId, NULL AS description, NULL AS category, amount, paid_on AS "on", from_user AS "from", to_user AS "to", created_at AS at
             FROM settlements WHERE group_id ${MY_GROUPS} AND paid_on BETWEEN ?3 AND ?4`),
    ];
  });
  const byExpense = new Map<string, LedgerEntry["shares"]>();
  for (const { id: expenseId, ...share } of shares!.results as { id: string; userId: string; amount: number }[]) {
    const list = byExpense.get(expenseId);
    if (list) list.push(share);
    else byExpense.set(expenseId, [share]);
  }
  type Row = Omit<LedgerEntry, "shares"> & { at: string };
  const rows = [...(expenses!.results as Row[]), ...(payments!.results as Row[])]
    .sort((a, b) => (a.on === b.on ? (a.at < b.at ? 1 : -1) : a.on < b.on ? 1 : -1));
  const spending: SpendingData = {
    groups: groups!.results as SpendingData["groups"],
    names: Object.fromEntries((people!.results as { id: string; name: string }[]).map((p) => [p.id, p.name])),
    entries: rows.map(({ at: _, ...entry }) => ({ ...entry, shares: byExpense.get(entry.id) ?? [] })),
  };
  return c.json(spending);
});

app.post("/groups", async (c) => {
  const input = await body(c, groupBody.extend({ memberIds: z.array(id).max(50) }));
  const members = [...new Set([c.var.me.id, ...input.memberIds])];
  await requireUsers(c.env.DB, members);
  const groupId = crypto.randomUUID();
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO groups (id, name, icon, created_by, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(groupId, input.name, input.icon, c.var.me.id, new Date().toISOString()),
    ...members.map((m) =>
      c.env.DB.prepare("INSERT INTO group_members (group_id, user_id) VALUES (?, ?)").bind(groupId, m)),
  ]);
  return c.json({ id: groupId }, 201);
});

app.get("/groups/:id", async (c) => {
  const groupId = c.req.param("id");
  const db = c.env.DB;
  const recent = `SELECT * FROM expenses WHERE group_id = ?1 ORDER BY spent_on DESC, created_at DESC LIMIT ${HISTORY_LIMIT + 1}`;
  type ShareRow = { expense_id: string; user_id: string; amount: number; input: number };
  type ExpenseRow = {
    id: string; description: string; amount: number; paid_by: string; split_type: SplitType;
    category: Category; spent_on: string; created_at: string;
  };
  type SettlementRow = {
    id: string; from_user: string; to_user: string; amount: number; paid_on: string; created_at: string;
  };
  const [group, members, expenses, shares, settlements, spending] = await readSignedIn(c, () => [
    db.prepare("SELECT name, icon FROM groups WHERE id = ?1").bind(groupId),
    db.prepare(
      `SELECT u.id, u.name, COALESCE(SUM(l.amount), 0) AS net
       FROM group_members m JOIN users u ON u.id = m.user_id
       LEFT JOIN (${ledger("= ?1")}) l ON l.user_id = u.id
       WHERE m.group_id = ?1 GROUP BY u.id ORDER BY u.name`).bind(groupId),
    db.prepare(recent).bind(groupId),
    db.prepare(`SELECT s.* FROM (${recent}) e JOIN expense_shares s ON s.expense_id = e.id`).bind(groupId),
    db.prepare(`SELECT * FROM settlements WHERE group_id = ?1 ORDER BY paid_on DESC, created_at DESC LIMIT ${HISTORY_LIMIT + 1}`)
      .bind(groupId),
    db.prepare("SELECT category, SUM(amount) AS amount FROM expenses WHERE group_id = ?1 GROUP BY category ORDER BY 2 DESC")
      .bind(groupId),
  ]);

  const people = members!.results as GroupDetail["members"];
  // Same 404 as requireMember. The rows were read, but an outsider never gets them.
  if (!people.some((p) => p.id === c.var.me.id)) throw fail(404, "Group not found");

  const byExpense = new Map<string, Expense["shares"]>();
  for (const s of shares!.results as ShareRow[]) {
    const list = byExpense.get(s.expense_id) ?? [];
    list.push({ userId: s.user_id, amount: s.amount, input: s.input });
    byExpense.set(s.expense_id, list);
  }
  const expenseRows = expenses!.results as ExpenseRow[];
  const settlementRows = settlements!.results as SettlementRow[];
  const detail: GroupDetail = {
    id: groupId,
    ...(group!.results[0] as { name: string; icon: GroupIcon }),
    members: people,
    transfers: simplifyDebts(people.map((p) => ({ userId: p.id, net: p.net }))),
    expenses: expenseRows.slice(0, HISTORY_LIMIT).map((e): Expense => ({
      id: e.id, description: e.description, amount: e.amount, paidBy: e.paid_by,
      splitType: e.split_type, category: e.category, spentOn: e.spent_on, createdAt: e.created_at,
      shares: byExpense.get(e.id) ?? [],
    })),
    settlements: settlementRows.slice(0, HISTORY_LIMIT).map((s): Settlement => ({
      id: s.id, from: s.from_user, to: s.to_user, amount: s.amount, paidOn: s.paid_on, createdAt: s.created_at,
    })),
    spending: spending!.results as GroupDetail["spending"],
    truncated: expenseRows.length > HISTORY_LIMIT || settlementRows.length > HISTORY_LIMIT,
  };
  return c.json(detail);
});

app.put("/groups/:id", async (c) => {
  const groupId = c.req.param("id");
  await requireMember(c, groupId);
  const input = await body(c, groupBody);
  await c.env.DB.prepare("UPDATE groups SET name = ?, icon = ? WHERE id = ?")
    .bind(input.name, input.icon, groupId).run();
  return c.json({ ok: true });
});

app.post("/groups/:id/members", async (c) => {
  const groupId = c.req.param("id");
  await requireMember(c, groupId);
  const { userId } = await body(c, z.object({ userId: id }));
  await requireUsers(c.env.DB, [userId]);
  await c.env.DB.prepare("INSERT OR IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)")
    .bind(groupId, userId).run();
  return c.json({ ok: true });
});

app.post("/groups/:id/expenses", async (c) => {
  const groupId = c.req.param("id");
  const members = await requireMember(c, groupId);
  const input = await body(c, expenseBody);
  const shares = sharesFor(input, members);
  const expenseId = crypto.randomUUID();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO expenses (id, group_id, description, amount, paid_by, split_type, category, spent_on, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(expenseId, groupId, input.description, input.amount, input.paidBy, input.splitType,
      input.category, input.spentOn, c.var.me.id, new Date().toISOString()),
    ...insertShares(c.env.DB, expenseId, shares),
  ]);
  return c.json({ id: expenseId }, 201);
});

async function groupOf(c: Context<AppEnv>, table: "expenses" | "settlements", rowId: string): Promise<string> {
  const row = await c.env.DB.prepare(`SELECT group_id FROM ${table} WHERE id = ?`)
    .bind(rowId).first<{ group_id: string }>();
  if (!row) throw fail(404, "Entry not found");
  return row.group_id;
}

app.put("/expenses/:id", async (c) => {
  const expenseId = c.req.param("id");
  const members = await requireMember(c, await groupOf(c, "expenses", expenseId));
  const input = await body(c, expenseBody);
  const shares = sharesFor(input, members);
  await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE expenses SET description = ?, amount = ?, paid_by = ?, split_type = ?, category = ?, spent_on = ? WHERE id = ?",
    ).bind(input.description, input.amount, input.paidBy, input.splitType, input.category, input.spentOn, expenseId),
    c.env.DB.prepare("DELETE FROM expense_shares WHERE expense_id = ?").bind(expenseId),
    ...insertShares(c.env.DB, expenseId, shares),
  ]);
  return c.json({ ok: true });
});

app.delete("/expenses/:id", async (c) => {
  const expenseId = c.req.param("id");
  await requireMember(c, await groupOf(c, "expenses", expenseId));
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM expense_shares WHERE expense_id = ?").bind(expenseId),
    c.env.DB.prepare("DELETE FROM expenses WHERE id = ?").bind(expenseId),
  ]);
  return c.json({ ok: true });
});

app.post("/groups/:id/settlements", async (c) => {
  const groupId = c.req.param("id");
  const members = await requireMember(c, groupId);
  const input = await body(c, z.object({ from: id, to: id, amount, paidOn: date }));
  if (input.from === input.to) throw fail(400, "Pick two different people");
  if (!members.has(input.from) || !members.has(input.to)) throw fail(400, "Both people must be in the group");
  const settlementId = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO settlements (id, group_id, from_user, to_user, amount, paid_on, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(settlementId, groupId, input.from, input.to, input.amount, input.paidOn, c.var.me.id,
    new Date().toISOString()).run();
  return c.json({ id: settlementId }, 201);
});

app.delete("/settlements/:id", async (c) => {
  const settlementId = c.req.param("id");
  await requireMember(c, await groupOf(c, "settlements", settlementId));
  await c.env.DB.prepare("DELETE FROM settlements WHERE id = ?").bind(settlementId).run();
  return c.json({ ok: true });
});
