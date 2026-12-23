import type { Auth } from "@apex/auth";
import { createLogger } from "@apex/config";
import type { Db } from "@apex/db";
import { expect, it } from "vitest";
import { type AppDeps, buildApp } from "./app.ts";

const pass = async () => {};
const fail = async () => {
  throw new Error("connect ECONNREFUSED postgres.railway.internal:5432");
};
const build = (checks: Record<string, () => Promise<void>>) =>
  buildApp({
    logger: createLogger("test", "error", { write: () => {} }),
    checks,
    db: {} as Db,
    auth: {} as Auth,
    appUrl: "https://app.test",
    ai: {} as AppDeps["ai"],
    storage: {} as AppDeps["storage"],
    fetchPage: {} as AppDeps["fetchPage"],
  });

it("reports ok when every service answers", async () => {
  const response = await (await build({ database: pass, redis: pass })).inject("/health");
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: "ok" });
});

it("reports only 'unavailable' when a service fails, with no internal details", async () => {
  const response = await (await build({ database: fail, redis: pass })).inject("/health");
  expect(response.statusCode).toBe(503);
  expect(response.json()).toEqual({ status: "unavailable" });
});

it("hides internal error messages from users", async () => {
  const app = await build({});
  app.get("/boom", fail);
  const response = await app.inject("/boom");
  expect(response.statusCode).toBe(500);
  expect(response.body).not.toContain("railway.internal");
});
