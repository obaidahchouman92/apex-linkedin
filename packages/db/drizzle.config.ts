import { defineConfig } from "drizzle-kit";

// Paths are relative to the repository root, where npm runs this.
export default defineConfig({
  dialect: "postgresql",
  schema: "./packages/db/src/schema.ts",
  out: "./packages/db/migrations",
});
