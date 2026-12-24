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

describe("LinkedIn settings", () => {
  const key = Buffer.alloc(32, 251).toString("base64url");
  const linkedIn = { ...valid, LINKEDIN_CLIENT_ID: "client-id", LINKEDIN_CLIENT_SECRET: "test-client-secret", LINKEDIN_TOKEN_KEY: key };
  const on = { ...linkedIn, LINKEDIN_PUBLISHING_ENABLED: "true", LINKEDIN_PUBLISH_ALLOWLIST: " Owner@Example.com, b@example.com" };

  it("keeps real publishing off unless it is switched on", () => {
    for (const schema of [apiSchema, workerSchema]) {
      expect(loadConfig(schema, valid)).toMatchObject({ LINKEDIN_PUBLISHING_ENABLED: false, LINKEDIN_PUBLISH_ALLOWLIST: [] });
      expect(loadConfig(schema, on)).toMatchObject({
        LINKEDIN_PUBLISHING_ENABLED: true,
        LINKEDIN_PUBLISH_ALLOWLIST: ["owner@example.com", "b@example.com"],
      });
      expect(loadConfig(schema, { ...on, LINKEDIN_PUBLISH_ALLOWLIST: " * " })).toMatchObject({ LINKEDIN_PUBLISH_ALLOWLIST: ["*"] });
      expect(() => loadConfig(schema, { ...on, LINKEDIN_PUBLISHING_ENABLED: "yes" })).toThrow(/LINKEDIN_PUBLISHING_ENABLED/);
    }
  });

  it("refuses to start with half of the settings", () => {
    expect(() => loadConfig(apiSchema, { ...valid, LINKEDIN_CLIENT_ID: "client-id" })).toThrow(/LINKEDIN_CLIENT_SECRET.*LINKEDIN_TOKEN_KEY/);
    expect(() => loadConfig(workerSchema, { ...on, LINKEDIN_PUBLISH_ALLOWLIST: "" })).toThrow(/LINKEDIN_PUBLISH_ALLOWLIST/);
    expect(() => loadConfig(workerSchema, { ...on, LINKEDIN_TOKEN_KEY: "" })).toThrow(/LINKEDIN_TOKEN_KEY/);
    expect(() => loadConfig(workerSchema, { ...on, BUCKET_NAME: "" })).toThrow(/BUCKET_NAME/);
    expect(() => loadConfig(apiSchema, { ...linkedIn, LINKEDIN_TOKEN_KEY: "dG9vIHNob3J0" })).toThrow(/LINKEDIN_TOKEN_KEY/);
  });

  it("does not give the worker the client secret", () => {
    expect(loadConfig(workerSchema, on)).not.toHaveProperty("LINKEDIN_CLIENT_SECRET");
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
