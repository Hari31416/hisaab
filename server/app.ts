import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { compress } from "hono/compress";
import { app as api } from "../worker/app";

const MAX_BODY = 100 * 1024;

/** Does what Cloudflare does around the API: static files, page fallback, headers and compression. */
export function createServer(env: Env, publicUrl: string, distDir: string): Hono {
  const server = new Hono();
  server.use(compress());
  server.use(async (c, next) => {
    await next();
    // Keep in step with web/public/_headers, which only Cloudflare reads.
    c.header("X-Frame-Options", "DENY");
    c.header("X-Content-Type-Options", "nosniff");
    if (publicUrl.startsWith("https:")) c.header("Strict-Transport-Security", "max-age=31536000");
  });

  server.get("/healthz", async (c) => {
    await env.DB.prepare("SELECT 1").first();
    return c.json({ ok: true });
  });

  server.use("/api/*", bodyLimit({ maxSize: MAX_BODY, onError: (c) => c.json({ error: "Request is too large" }, 413) }));
  server.all("/api/*", (c) => {
    // A proxy in front forwards plain http. The API needs the public address for Secure cookies and origin checks.
    const { pathname, search } = new URL(c.req.url);
    const { method, headers, body } = c.req.raw;
    return api.fetch(new Request(`${publicUrl}${pathname}${search}`, { method, headers, body, duplex: "half" } as RequestInit), env);
  });

  // Built files have a hash in their name, so they never change.
  server.use("/assets/*", serveStatic({
    root: distDir, onFound: (_, c) => c.header("Cache-Control", "public, max-age=31536000, immutable"),
  }));
  server.all("/assets/*", (c) => c.notFound());
  const noCache = { root: distDir, onFound: (_: string, c: { header(k: string, v: string): void }) => c.header("Cache-Control", "no-cache") };
  server.get("*", serveStatic(noCache), serveStatic({ ...noCache, path: "index.html" }));
  return server;
}
