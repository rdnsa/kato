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
    // The API is the Worker itself; run `npx wrangler dev` (port 8787) next to Vite.
    proxy: { "/api": { target: "http://127.0.0.1:8787" } },
  },
  test: {
    include: ["src/**/*.test.ts", "worker/**/*.test.ts"],
  },
});
