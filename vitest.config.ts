import { defineConfig } from "vitest/config";

const exclude = ["**/node_modules/**", "**/dist/**", "**/.next/**"];

export default defineConfig({
  test: {
    projects: [
      { test: { name: "unit", include: ["{apps,packages}/**/*.test.ts"], exclude: [...exclude, "**/*.int.test.ts"] } },
      // Needs real PostgreSQL and Redis. Runs in CI.
      { test: { name: "integration", include: ["{apps,packages}/**/*.int.test.ts"], exclude } },
    ],
  },
});
