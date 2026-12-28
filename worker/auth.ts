import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Me, SignInLink } from "../shared/api";
import type { AppEnv } from "./app";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SESSION_DAYS = 365;
const COOKIE = "session";

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256(text: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
}

/** 256 random bits. A fast hash is enough to store these, unlike a human-chosen password. */
function newToken(): string {
  return hex(crypto.getRandomValues(new Uint8Array(32)));
}

const isHttps = (c: Context<AppEnv>): boolean => new URL(c.req.url).protocol === "https:";

export async function startSession(c: Context<AppEnv>, userId: string): Promise<void> {
  const token = newToken();
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * DAY);
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now.toISOString()),
    c.env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(
      await sha256(token), userId, expires.toISOString()),
    c.env.DB.prepare("UPDATE users SET joined_at = COALESCE(joined_at, ?) WHERE id = ?").bind(
      now.toISOString(), userId),
  ]);
  setCookie(c, COOKIE, token, {
    httpOnly: true, secure: isHttps(c), sameSite: "Lax", path: "/", expires,
  });
}

export async function endSession(c: Context<AppEnv>): Promise<void> {
  const token = getCookie(c, COOKIE);
  if (token)
    await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  deleteCookie(c, COOKIE, { path: "/", secure: isHttps(c) });
}

/** The signed-in user's id, or NULL. Bind the values from sessionParams as ?1 and ?2. */
export const SESSION_USER = "(SELECT user_id FROM sessions WHERE token_hash = ?1 AND expires_at > ?2)";

/** Null when there is no cookie, which saves a trip to the database. */
export async function sessionParams(c: Context<AppEnv>): Promise<[tokenHash: string, now: string] | null> {
  const token = getCookie(c, COOKIE);
  return token ? [await sha256(token), new Date().toISOString()] : null;
}

/** Runs first in a batch, so checking the session does not cost its own trip. */
export function userStatement(db: D1Database, params: [string, string]): D1PreparedStatement {
  return db.prepare(`SELECT id, name, is_admin FROM users WHERE id = ${SESSION_USER}`).bind(...params);
}

export function toUser(result: D1Result | undefined): Me | null {
  const row = result?.results[0] as { id: string; name: string; is_admin: number } | undefined;
  return row ? { id: row.id, name: row.name, isAdmin: row.is_admin === 1 } : null;
}

/** Creates a single-use link and cancels any earlier unused one for the same person. */
export async function createLink(db: D1Database, userId: string, ttlMs: number): Promise<SignInLink> {
  const token = newToken();
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();
  await db.batch([
    db.prepare("DELETE FROM login_links WHERE user_id = ?").bind(userId),
    db.prepare("INSERT INTO login_links (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(
      await sha256(token), userId, expiresAt),
  ]);
  return { token, expiresAt };
}

/** Deleting is what makes the link single-use: only one request can get the row back. */
export async function redeemLink(db: D1Database, token: string): Promise<string | null> {
  const row = await db.prepare("DELETE FROM login_links WHERE token_hash = ? RETURNING user_id, expires_at")
    .bind(await sha256(token)).first<{ user_id: string; expires_at: string }>();
  return row && row.expires_at > new Date().toISOString() ? row.user_id : null;
}

export const INVITE_TTL = 6 * HOUR;
export const DEVICE_TTL = HOUR;
