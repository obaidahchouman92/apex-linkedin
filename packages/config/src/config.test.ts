import { describe, expect, it } from "vitest";
import { apiSchema, ConfigError, createLogger, loadConfig, scrubText, workerSchema } from "./index.ts";

const valid = {
  APP_ENV: "development",
  PORT: "4000",
  DATABASE_URL: "postgresql://user:pw@db.internal:5432/app",
  REDIS_URL: "redis://default:pw@redis.internal:6379",
  APP_URL: "https://app.example.com",
  AUTH_SECRET: "a".repeat(32),
  RECOVERY_CODE_KEY: "b".repeat(32),
  RESEND_API_KEY: "placeholder-key",
  EMAIL_FROM: "APEX <no-reply@mail.example.com>",
  ALERT_EMAIL_TO: "alerts@example.com",
  OPENROUTER_API_KEY: "test-openrouter-key",
  BUCKET_ENDPOINT: "https://storage.example.com",
  BUCKET_REGION: "auto",
  BUCKET_NAME: "test-bucket",
  BUCKET_ACCESS_KEY_ID: "test-access-key",
  BUCKET_SECRET_ACCESS_KEY: "test-secret-key",
};

describe("loadConfig", () => {
  it("accepts valid settings", () => {
    expect(loadConfig(apiSchema, valid)).toMatchObject({ PORT: 4000, LOG_LEVEL: "info" });
  });

  it("fails closed when a variable is missing or empty", () => {
    expect(() => loadConfig(apiSchema, { ...valid, REDIS_URL: "" })).toThrow(ConfigError);
    expect(() => loadConfig(apiSchema, {})).toThrow(/APP_ENV.*PORT.*DATABASE_URL.*REDIS_URL/);
  });

  it("requires HTTPS and long secrets", () => {
    expect(() => loadConfig(apiSchema, { ...valid, APP_URL: "http://app.example.com" })).toThrow(/APP_URL/);
    expect(() => loadConfig(apiSchema, { ...valid, AUTH_SECRET: "short" })).toThrow(/AUTH_SECRET/);
  });

  it("does not give the worker the sign-in secrets", () => {
    const config = loadConfig(workerSchema, valid);
    expect(config).not.toHaveProperty("AUTH_SECRET");
    expect(config).not.toHaveProperty("RECOVERY_CODE_KEY");
  });

  it("names the variable but never shows its value", () => {
    try {
      loadConfig(apiSchema, { ...valid, DATABASE_URL: "https://hunter2-secret" });
      expect.unreachable();
    } catch (error) {
      expect(String(error)).toContain("DATABASE_URL");
      expect(JSON.stringify(error) + String(error)).not.toContain("hunter2-secret");
    }
  });
});

describe("log redaction", () => {
  function capture(write: (log: ReturnType<typeof createLogger>) => void) {
    let output = "";
    write(createLogger("test", "info", { write: (line: string) => void (output += line) }));
    return output;
  }

  it("redacts secret fields at several depths", () => {
    const output = capture((log) =>
      log.info({
        password: "s3cret-a",
        user: { token: "s3cret-b" },
        req: { headers: { authorization: "s3cret-c", cookie: "s3cret-d", "set-cookie": "s3cret-e" } },
      }),
    );
    expect(output).not.toContain("s3cret");
    expect(output).toContain("[redacted]");
  });

  it("removes credentials from error messages and stacks", () => {
    const output = capture((log) =>
      log.error({ err: new Error("connect postgresql://app:s3cret-f@db:5432 failed, Bearer s3cret-g") }, "failed"),
    );
    expect(output).not.toContain("s3cret");
  });

  it("removes sensitive query values", () => {
    expect(scrubText("GET /callback?code=abc123&state=xyz&page=2")).toBe(
      "GET /callback?code=[redacted]&state=[redacted]&page=2",
    );
  });
});
