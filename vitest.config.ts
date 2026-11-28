import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The site has its own browser tests, run from site/.
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      // Command-line entry points: they start model runs or a server process, and the
      // logic they use lives in modules that are measured.
      exclude: ["src/cli/**", "src/mcp/server.ts"],
      reporter: ["text", "html"],
    },
  },
});
