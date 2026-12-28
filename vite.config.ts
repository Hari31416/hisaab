import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  publicDir: "web/public",
  plugins: [react(), tailwindcss()],
  // `wrangler dev` serves the API locally.
  server: { proxy: { "/api": "http://localhost:8787" } },
  resolve: {
    alias: {
      "@shared": new URL("./shared", import.meta.url).pathname,
      "@": new URL("./web/src", import.meta.url).pathname,
    },
  },
});
