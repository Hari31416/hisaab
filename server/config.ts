import { z } from "zod";

const number = (fallback: number, max: number) => z.coerce.number().int().min(1).max(max).default(fallback);

const schema = z.object({
  PUBLIC_URL: z.url({ protocol: /^https?$/, error: "must be the full address people open, like https://hisaab.example.com" })
    .transform((v) => new URL(v))
    .refine((u) => u.pathname === "/" && !u.search && !u.hash, "must not have a path")
    .refine((u) => u.protocol === "https:" || u.hostname === "localhost", "must start with https://, except for localhost")
    .transform((u) => u.origin),
  ADMIN_KEY: z.string({ error: "is missing" }).min(32, "must be 32 or more characters. Make one with: openssl rand -hex 32"),
  HOST: z.string().default("127.0.0.1"),
  PORT: number(8787, 65_535),
  DATA_DIR: z.string().default("data"),
  BACKUP_DAYS: number(90, 3650),
});
export type Config = z.infer<typeof schema>;

export function readConfig(env: Record<string, string | undefined>): Config {
  // Compose passes a variable that is not set as an empty string.
  const parsed = schema.safeParse(Object.fromEntries(Object.entries(env).filter(([, value]) => value !== "")));
  if (parsed.success) return parsed.data;
  throw new Error(parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("\n"));
}
