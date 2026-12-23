import { createLogger } from "@apex/config";
import { expect, it } from "vitest";
import { buildApp } from "./app.ts";

const logger = createLogger("test", "error", { write: () => {} });
const pass = async () => {};
const fail = async () => {
  throw new Error("connect ECONNREFUSED postgres.railway.internal:5432");
};

it("reports ok when every service answers", async () => {
  const response = await buildApp({ logger, checks: { database: pass, redis: pass } }).inject("/health");
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: "ok" });
});

it("reports only 'unavailable' when a service fails, with no internal details", async () => {
  const response = await buildApp({ logger, checks: { database: fail, redis: pass } }).inject("/health");
  expect(response.statusCode).toBe(503);
  expect(response.json()).toEqual({ status: "unavailable" });
});

it("hides internal error messages from users", async () => {
  const app = buildApp({ logger, checks: {} });
  app.get("/boom", fail);
  const response = await app.inject("/boom");
  expect(response.statusCode).toBe(500);
  expect(response.body).not.toContain("railway.internal");
});
