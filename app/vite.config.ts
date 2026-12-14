import { cpSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true, routesDirectory: "src/web/routes", generatedRouteTree: "src/web/routeTree.gen.ts" }),
    react(),
    tailwindcss(),
    {
      name: "kato-docs",
      apply: "build",
      // Serves docs/site at /docs/. Rebuild its files with `node docs/site/build.mjs`.
      closeBundle() {
        const from = `${import.meta.dirname}/../docs/site`;
        const to = `${import.meta.dirname}/dist/docs`;
        cpSync(`${from}/dokumentasi-kato.html`, `${to}/index.html`);
        for (const path of ["dokumentasi-kato.pdf", "bpmn", "svg", "png", "pdf"]) cpSync(`${from}/${path}`, `${to}/${path}`, { recursive: true });
      },
    },
  ],
  server: {
    // The API is the Worker itself (src/server); run `npm run dev:api` (port 8787) next to Vite.
    proxy: { "/api": { target: "http://127.0.0.1:8787" } },
  },
  test: {
    include: ["src/**/*.test.ts"],
    // Tests run in Node, where the Worker's `cloudflare:node` bridge does not exist.
    alias: { "cloudflare:node": `${import.meta.dirname}/src/server/testing/cloudflare-node.ts` },
  },
});
