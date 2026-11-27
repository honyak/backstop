import { defineConfig } from "@playwright/test";

// Checks the exported site in out/. Run `npm run build` first; this does not build.
const port = Number(process.env.PORT ?? 4173);
const base = (process.env.SITE_BASE_PATH ?? "").replace(/\/+$/, "");

export default defineConfig({
  testDir: "e2e",
  reporter: "list",
  use: { baseURL: `http://127.0.0.1:${port}${base}/` },
  webServer: {
    command: `node scripts/serve-out.mjs ${port}`,
    url: `http://127.0.0.1:${port}${base}/`,
    reuseExistingServer: true,
  },
});
