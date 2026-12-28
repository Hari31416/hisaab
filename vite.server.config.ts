import { defineConfig } from "vite";

// Bundles the VM server and its packages into build/server.js, so it runs without node_modules.
export default defineConfig({
  publicDir: false,
  ssr: { noExternal: true },
  build: { ssr: "server/index.ts", outDir: "build", target: "node22", rollupOptions: { output: { entryFileNames: "server.js" } } },
});
