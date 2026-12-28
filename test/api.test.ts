import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { GroupDetail, HomeData, Me, SignInLink } from "../shared/api";
import type { SpendingData } from "../shared/spending";
import { app } from "../worker/app";
import { backup, BACKUP_TABLES } from "../worker/backup";

const ORIGIN = "https://hisaab.test";
const KEY = "test-admin-key-that-is-32-chars-long";

async function call(method: string, path: string, options: { cookie?: string; body?: unknown; origin?: string } = {}) {
  const res = await app.fetch(new Request(`${ORIGIN}/api${path}`, {
    method,
    headers: {
      origin: options.origin ?? ORIGIN,
      "content-type": "application/json",
      ...(options.cookie && { cookie: options.cookie }),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  }), env);
  const cookie = res.headers.get("set-cookie") ?? "";
  return { status: res.status, setCookie: cookie, cookie: cookie.split(";")[0]!, data: (await res.json()) as unknown };
}
const idOf = (r: { data: unknown }) => (r.data as { id: string }).id;

async function invite(admin: string, name: string) {
  const created = await call("POST", "/users", { cookie: admin, body: { name } });
  const joined = await call("POST", "/join", { body: { token: (created.data as SignInLink).token } });
  return { id: idOf(created), cookie: joined.cookie };
}

let admin: { id: string; cookie: string };
beforeEach(async () => {
  await applyD1Migrations(env.DB, (env as unknown as { TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1] }).TEST_MIGRATIONS);
  await env.DB.batch(["sessions", "login_links", ...[...BACKUP_TABLES].reverse()].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  const setup = await call("POST", "/setup", { body: { key: KEY, name: "Asha" } });
  admin = { cookie: setup.cookie, id: ((await call("GET", "/me", { cookie: setup.cookie })).data as Me).id };
});

describe("accounts", () => {
  it("sets a locked-down cookie and signs the same admin back in with the key", async () => {
    const again = await call("POST", "/setup", { body: { key: KEY, name: "Someone else" } });
    expect(again.setCookie).toMatch(/HttpOnly/);
    expect(again.setCookie).toMatch(/Secure/);
    expect((await call("GET", "/me", { cookie: again.cookie })).data).toMatchObject({ id: admin.id, name: "Asha", isAdmin: true });
  });
  it("rejects a wrong key, no session and other origins", async () => {
    expect((await call("POST", "/setup", { body: { key: "nope", name: "X" } })).status).toBe(403);
    expect((await call("GET", "/home")).status).toBe(401);
    expect((await call("POST", "/groups", { cookie: admin.cookie, origin: "https://evil.test", body: { name: "x", memberIds: [] } })).status).toBe(403);
  });
  it("makes invites single-use, even when redeemed at the same time", async () => {
    const created = await call("POST", "/users", { cookie: admin.cookie, body: { name: "Ravi" } });
    const token = (created.data as SignInLink).token;
    const tries = await Promise.all([1, 2, 3].map(() => call("POST", "/join", { body: { token } })));
    expect(tries.map((t) => t.status).sort()).toEqual([200, 403, 403]);
  });
  it("rejects expired links and cancels older ones", async () => {
    const created = await call("POST", "/users", { cookie: admin.cookie, body: { name: "Ravi" } });
    const fresh = await call("POST", `/users/${idOf(created)}/link`, { cookie: admin.cookie });
    const hoursLeft = (Date.parse((fresh.data as SignInLink).expiresAt) - Date.now()) / 3_600_000;
    expect(hoursLeft).toBeCloseTo(6, 1);
    expect((await call("POST", "/join", { body: { token: (created.data as SignInLink).token } })).status).toBe(403);
    await env.DB.prepare("UPDATE login_links SET expires_at = '2020-01-01T00:00:00.000Z'").run();
    expect((await call("POST", "/join/check", { body: { token: (fresh.data as SignInLink).token } })).status).toBe(403);
    expect((await call("POST", "/join", { body: { token: (fresh.data as SignInLink).token, name: "Changed" } })).status).toBe(403);
    expect((await call("GET", "/users", { cookie: admin.cookie })).data).toMatchObject([{ name: "Asha" }, { name: "Ravi" }]);
    expect((await call("POST", "/join", { body: { token: (fresh.data as SignInLink).token } })).status).toBe(403);
  });
  it("only lets the admin invite, and revoking signs the person out", async () => {
    const ravi = await invite(admin.cookie, "Ravi");
    expect((await call("POST", "/users", { cookie: ravi.cookie, body: { name: "Z" } })).status).toBe(403);
    expect((await call("POST", `/users/${admin.id}/link`, { cookie: ravi.cookie })).status).toBe(403);
    expect((await call("POST", "/users", { cookie: admin.cookie, body: { name: "ravi" } })).status).toBe(409);
    await call("DELETE", `/users/${ravi.id}/access`, { cookie: admin.cookie });
    expect((await call("GET", "/me", { cookie: ravi.cookie })).status).toBe(401);
  });
  it("lets a person add a second device, without asking for or changing the name", async () => {
    const ravi = await invite(admin.cookie, "Ravi");
    const { token } = (await call("POST", "/me/link", { cookie: ravi.cookie })).data as SignInLink;
    expect((await call("POST", "/join/check", { body: { token } })).data).toEqual({ name: null });
    const second = await call("POST", "/join", { body: { token, name: "Other" } });
    expect((await call("GET", "/me", { cookie: second.cookie })).data).toMatchObject({ id: ravi.id, name: "Ravi" });
  });
  it("lets people rename themselves, and the admin rename anyone", async () => {
    const ravi = await invite(admin.cookie, "Ravi");
    const nameOf = async (cookie: string) => ((await call("GET", "/me", { cookie })).data as Me).name;
    const rename = async (path: string, cookie: string | undefined, name: string) => {
      const res = await call("PUT", path, { cookie, body: { name } });
      return [res.status, (res.data as { error?: string }).error];
    };
    expect((await rename("/me", ravi.cookie, "  Ravi K "))[0]).toBe(200);
    expect(await nameOf(ravi.cookie)).toBe("Ravi K");
    // A change of case only is not a clash with yourself.
    expect((await rename("/me", ravi.cookie, "RAVI k"))[0]).toBe(200);
    expect(await rename("/me", ravi.cookie, "asha")).toEqual([409, "There is already someone called asha"]);
    expect((await rename("/me", ravi.cookie, " "))[0]).toBe(400);
    expect((await rename("/me", undefined, "X"))[0]).toBe(401);
    expect((await rename(`/users/${admin.id}`, ravi.cookie, "X"))[0]).toBe(403);
    expect((await rename(`/users/${ravi.id}`, admin.cookie, "Ravindra"))[0]).toBe(200);
    expect(await nameOf(ravi.cookie)).toBe("Ravindra");
    expect(await nameOf(admin.cookie)).toBe("Asha");
    expect((await rename(`/users/${ravi.id}`, admin.cookie, "Asha"))[0]).toBe(409);
    expect((await rename("/users/nobody", admin.cookie, "X"))[0]).toBe(404);
  });
  it("lets an invited person choose their name, and keeps the link when it is refused", async () => {
    const created = await call("POST", "/users", { cookie: admin.cookie, body: { name: "ravi 2" } });
    const { token } = created.data as SignInLink;
    const join = (name: string) => call("POST", "/join", { body: { token, name } });
    expect((await call("POST", "/join/check", { body: { token } })).data).toEqual({ name: "ravi 2" });
    const taken = await join("asha");
    expect([taken.status, taken.cookie, taken.data]).toEqual([409, "", { error: "There is already someone called asha" }]);
    expect((await join(" ")).status).toBe(400);
    expect((await call("POST", "/join/check", { body: { token } })).status).toBe(200);
    const joined = await join("Ravi");
    expect((await call("GET", "/me", { cookie: joined.cookie })).data).toMatchObject({ id: idOf(created), name: "Ravi" });
    expect((await call("POST", "/join/check", { body: { token } })).status).toBe(403);
    expect((await join("Mallory")).status).toBe(403);
  });
});

describe("groups", () => {
  async function trip() {
    const [ravi, meera] = [await invite(admin.cookie, "Ravi"), await invite(admin.cookie, "Meera")];
    const group = idOf(await call("POST", "/groups", { cookie: admin.cookie, body: { name: "Goa", icon: "trip", memberIds: [ravi.id] } }));
    const expense = {
      description: "Dinner", category: "food", amount: 10_001, paidBy: admin.id, spentOn: "2026-12-28", splitType: "equal",
      split: [{ userId: admin.id, value: 0 }, { userId: ravi.id, value: 0 }],
    };
    const detail = async (cookie = admin.cookie) => (await call("GET", `/groups/${group}`, { cookie })).data as GroupDetail;
    const nets = async () => Object.fromEntries((await detail()).members.map((m) => [m.name, m.net]));
    return { ravi, meera, group, expense, detail, nets };
  }

  it("tracks balances through add, edit, settle, undo and delete", async () => {
    const { ravi, group, expense, detail, nets } = await trip();
    const id = idOf(await call("POST", `/groups/${group}/expenses`, { cookie: ravi.cookie, body: expense }));
    expect(await nets()).toEqual({ Asha: 5000, Ravi: -5000 });

    const edited = { ...expense, amount: 20_000, splitType: "percent", split: [{ userId: admin.id, value: 2500 }, { userId: ravi.id, value: 7500 }] };
    expect((await call("PUT", `/expenses/${id}`, { cookie: admin.cookie, body: edited })).status).toBe(200);
    expect((await detail()).transfers).toEqual([{ from: ravi.id, to: admin.id, amount: 15_000 }]);

    const byShares = { ...edited, splitType: "shares", split: [{ userId: admin.id, value: 100 }, { userId: ravi.id, value: 300 }] };
    expect((await call("PUT", `/expenses/${id}`, { cookie: admin.cookie, body: byShares })).status).toBe(200);
    expect((await detail()).expenses[0]).toMatchObject({ splitType: "shares", category: "food" });
    expect((await detail()).spending).toEqual([{ category: "food", amount: 20_000 }]);
    expect(await nets()).toEqual({ Asha: 15_000, Ravi: -15_000 });

    const pay = idOf(await call("POST", `/groups/${group}/settlements`, { cookie: ravi.cookie, body: { from: ravi.id, to: admin.id, amount: 15_000, paidOn: "2026-12-28" } }));
    expect(await nets()).toEqual({ Asha: 0, Ravi: 0 });
    await call("DELETE", `/settlements/${pay}`, { cookie: admin.cookie });
    const home = (await call("GET", "/home", { cookie: ravi.cookie })).data as HomeData;
    expect(home.groups).toEqual([{ id: group, name: "Goa", icon: "trip", memberIds: [admin.id, ravi.id], net: -15_000 }]);
    expect(home.transfers).toEqual([{ from: ravi.id, to: admin.id, amount: 15_000, groupId: group }]);
    expect(home.recent).toMatchObject([{ description: "Dinner", category: "food", amount: 20_000, from: admin.id, mine: -15_000 }]);

    await call("DELETE", `/expenses/${id}`, { cookie: admin.cookie });
    expect(await nets()).toEqual({ Asha: 0, Ravi: 0 });
  });
  it("keeps outsiders away from a group and its entries", async () => {
    const { meera, group, expense } = await trip();
    const id = idOf(await call("POST", `/groups/${group}/expenses`, { cookie: admin.cookie, body: expense }));
    const cookie = meera.cookie;
    const tries = await Promise.all([
      call("GET", `/groups/${group}`, { cookie }),
      call("PUT", `/groups/${group}`, { cookie, body: { name: "Mine", icon: "trip" } }),
      call("POST", `/groups/${group}/members`, { cookie, body: { userId: meera.id } }),
      call("POST", `/groups/${group}/expenses`, { cookie, body: expense }),
      call("PUT", `/expenses/${id}`, { cookie, body: expense }),
      call("DELETE", `/expenses/${id}`, { cookie }),
    ]);
    expect(tries.map((t) => t.status)).toEqual([404, 404, 404, 404, 404, 404]);
    expect((await call("GET", "/home", { cookie })).data).toEqual({ groups: [], transfers: [], recent: [], names: {} });
  });
  it("lists spending by date, only for the viewer's groups", async () => {
    const { ravi, meera, group, expense } = await trip();
    await call("POST", `/groups/${group}/expenses`, { cookie: admin.cookie, body: { ...expense, spentOn: "2026-11-30" } });
    await call("POST", `/groups/${group}/expenses`, { cookie: admin.cookie, body: { ...expense, description: "Lunch", spentOn: "2026-12-01" } });
    await call("POST", `/groups/${group}/settlements`, { cookie: ravi.cookie, body: { from: ravi.id, to: admin.id, amount: 100, paidOn: "2026-12-31" } });
    const get = async (query: string, cookie = ravi.cookie) => (await call("GET", `/spending${query}`, { cookie })).data as SpendingData;
    expect((await get("")).entries).toHaveLength(3);
    const december = await get("?from=2026-12-01&to=2026-12-31");
    expect(december.entries).toMatchObject([
      { description: null, from: ravi.id, to: admin.id, shares: [] },
      { description: "Lunch", to: null, shares: expect.arrayContaining([{ userId: ravi.id, amount: 5000 }]) },
    ]);
    expect(await get("", meera.cookie)).toEqual({ groups: [], names: {}, entries: [] });
    expect((await call("GET", "/spending?from=nope", { cookie: ravi.cookie })).status).toBe(400);
  });
  it("lets a member rename a group and change its icon", async () => {
    const { ravi, group, detail } = await trip();
    expect((await call("PUT", `/groups/${group}`, { cookie: ravi.cookie, body: { name: "Flat", icon: "home" } })).status).toBe(200);
    expect(await detail()).toMatchObject({ name: "Flat", icon: "home" });
  });
  it("returns nothing from the one-trip reads without a valid session", async () => {
    const { ravi, group, expense } = await trip();
    await call("POST", `/groups/${group}/expenses`, { cookie: admin.cookie, body: expense });
    for (const path of ["/home", "/spending", `/groups/${group}`])
      for (const cookie of [undefined, "session=made-up"])
        expect(await call("GET", path, { cookie })).toMatchObject({ status: 401, data: { error: "Sign in first" } });
    await env.DB.prepare("UPDATE sessions SET expires_at = '2020-01-01T00:00:00.000Z' WHERE user_id = ?").bind(ravi.id).run();
    for (const path of ["/home", "/spending", `/groups/${group}`]) {
      expect((await call("GET", path, { cookie: ravi.cookie })).status).toBe(401);
      expect((await call("GET", path, { cookie: admin.cookie })).status).toBe(200);
    }
  });
  it("reads home, spending and a group in a single trip, and reports it", async () => {
    const { group } = await trip();
    for (const path of ["/home", "/spending", `/groups/${group}`]) {
      const res = await app.fetch(new Request(`${ORIGIN}/api${path}`, { headers: { cookie: admin.cookie } }), env);
      expect(res.headers.get("server-timing")!.match(/-trip;/g)).toHaveLength(1);
      expect(res.headers.get("server-timing")).toMatch(/db-trip;dur=\d+, db-sql;dur=[\d.]+, total;dur=\d+/);
    }
  });
  it("rejects bad expenses", async () => {
    const { meera, group, expense } = await trip();
    const post = async (change: object) =>
      (await call("POST", `/groups/${group}/expenses`, { cookie: admin.cookie, body: { ...expense, ...change } })).status;
    expect(await post({ category: "nope" })).toBe(400);
    expect(await post({ amount: 0 })).toBe(400);
    expect(await post({ amount: 10.5 })).toBe(400);
    expect(await post({ spentOn: "2026-02-31" })).toBe(400);
    expect(await post({ paidBy: meera.id })).toBe(400);
    expect(await post({ splitType: "exact" })).toBe(400);
  });
  // The VM copies its database file instead, see server.test.ts.
  it.skipIf(!env.BACKUPS)("backs up the data without credentials", async () => {
    const { group, expense } = await trip();
    await call("POST", `/groups/${group}/expenses`, { cookie: admin.cookie, body: expense });
    const time = Date.UTC(2026, 11, 28);
    await env.BACKUPS.put("backups/2026-09-29.json", "old");
    const key = await backup(env, time);
    expect(key).toBe("backups/2026-12-28.json");
    expect(await env.BACKUPS.get("backups/2026-09-29.json")).toBeNull();
    const saved = await (await env.BACKUPS.get(key))!.json<{ tables: Record<string, unknown[]> }>();
    expect(Object.keys(saved.tables)).toEqual([...BACKUP_TABLES]);
    expect(saved.tables.expense_shares).toHaveLength(2);
  });
});
