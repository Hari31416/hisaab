import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const local = (path: string): string => new URL(path, import.meta.url).pathname;
const shared = { "@shared": local("./shared") };

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [
          cloudflareTest(async () => ({
            wrangler: { configPath: "./wrangler.jsonc" },
            miniflare: {
              bindings: {
                ADMIN_KEY: "test-admin-key-that-is-32-chars-long",
                TEST_MIGRATIONS: await readD1Migrations("migrations"),
              },
            },
          })),
        ],
        resolve: { alias: shared },
        test: { name: "cloudflare", include: ["test/**/*.test.ts"], exclude: ["test/server.test.ts"] },
      },
      {
        // The same API tests on the VM's SQLite, plus the parts only the VM has.
        resolve: {
          alias: { ...shared, "cloudflare:test": local("./test/node-env.ts"), "cloudflare:workers": local("./test/node-env.ts") },
        },
        test: { name: "vm", environment: "node", include: ["test/api.test.ts", "test/server.test.ts"] },
      },
    ],
  },
});
