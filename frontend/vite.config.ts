import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
  ],
  server: {
    // In production the Cloudflare Worker forwards /api; locally Vite does.
    proxy: { "/api": { target: "http://127.0.0.1:8080" } },
  },
  test: {
    include: ["src/**/*.test.ts", "worker/**/*.test.ts"],
  },
});
