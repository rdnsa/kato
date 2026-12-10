import { cpSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    {
      name: "kato-docs",
      apply: "build",
      // Serves docs/dokumentasi at /docs/. Rebuild its files with `node docs/dokumentasi/build.mjs`.
      closeBundle() {
        const from = `${import.meta.dirname}/../docs/dokumentasi`;
        const to = `${import.meta.dirname}/dist/docs`;
        cpSync(`${from}/dokumentasi-kato.html`, `${to}/index.html`);
        for (const path of ["dokumentasi-kato.pdf", "bpmn", "svg", "png", "pdf"]) cpSync(`${from}/${path}`, `${to}/${path}`, { recursive: true });
      },
    },
  ],
  server: {
    // The API is the Worker itself; run `npx wrangler dev` (port 8787) next to Vite.
    proxy: { "/api": { target: "http://127.0.0.1:8787" } },
  },
  test: {
    include: ["src/**/*.test.ts", "worker/**/*.test.ts"],
  },
});
