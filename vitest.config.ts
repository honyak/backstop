import { defineConfig } from "vitest/config";

export default defineConfig({
  // The site has its own browser tests, run from site/.
  test: { include: ["tests/**/*.test.ts"] },
});
