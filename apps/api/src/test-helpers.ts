import { type AiProvider, createAi, DEFAULT_MODELS, sampleAi } from "@apex/ai";
import { createAuth, type Email, type Limiter, memoryLimiter } from "@apex/auth";
import { createLogger } from "@apex/config";
import { schema } from "@apex/db";
import { openLocalDb } from "@apex/db/local";
import { createPageFetcher, type FileStorage, type PageFetcher } from "@apex/integrations";
import { base32 } from "@better-auth/utils/base32";
import { createOTP } from "@better-auth/utils/otp";
import { eq } from "drizzle-orm";
import { buildApp } from "./app.ts";
import type { LinkedInDeps } from "./routes/linkedin.ts";

export const APP_URL = "https://app.test";
export const PASSWORD = "correct horse battery";

type TestOptions = {
  limiter?: Limiter;
  limitByIp?: boolean;
  provider?: AiProvider;
  caps?: { userUsd: number; appUsd: number };
  fetchPage?: PageFetcher;
  linkedIn?: LinkedInDeps;
};

/** A 1 by 1 pixel PNG. */
export const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** The real API on an in-memory PostgreSQL. Only email is replaced. */
export async function startTestApp(options: TestOptions = {}) {
  const { db, close } = await openLocalDb();
  const outbox: Email[] = [];
  let logs = "";
  const logger = createLogger("test", "info", { write: (line: string) => void (logs += line) });
  const auth = createAuth({
    db,
    appUrl: APP_URL,
    secret: "test-auth-secret-".repeat(3),
    recoveryCodeKey: "test-recovery-key-".repeat(3),
    limiter: options.limiter ?? memoryLimiter(),
    limitByIp: options.limitByIp ?? false,
    email: { send: async (email) => void outbox.push(email) },
    logger,
  });
  const files = new Map<string, Uint8Array>();
  const storage: FileStorage = {
    put: async (key, bytes) => void files.set(key, bytes),
    get: async (key) => {
      const bytes = files.get(key);
      if (!bytes) throw new Error("No such file");
      return bytes;
    },
    remove: async (key) => void files.delete(key),
  };
  const ai = createAi({
    db,
    logger,
    provider: options.provider ?? sampleAi(async () => TINY_PNG),
    models: DEFAULT_MODELS,
    caps: options.caps ?? { userUsd: 2, appUsd: 5 },
  });
  const fetchPage = options.fetchPage ?? createPageFetcher();
  const app = await buildApp({ logger, db, auth, ai, storage, fetchPage, linkedIn: options.linkedIn ?? {}, appUrl: APP_URL, checks: {} });

  /** One browser with its own cookies. */
  function browser(ip = "203.0.113.1") {
    const cookies = new Map<string, string>();
    async function send(method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: object | Buffer, headers: object = {}) {
      const response = await app.inject({
        method,
        url,
        headers: {
          origin: APP_URL,
          "x-client-ip": ip,
          ...(cookies.size ? { cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; ") } : {}),
          ...headers,
        },
        ...(body ? { payload: body } : {}),
      });
      for (const { name, value, maxAge } of response.cookies as { name: string; value: string; maxAge?: number }[]) {
        if (maxAge === 0 || value === "") cookies.delete(name);
        else cookies.set(name, encodeURIComponent(value));
      }
      return response;
    }
    return {
      cookies,
      get: (url: string) => send("GET", url),
      post: (url: string, body: object = {}, headers?: object) => send("POST", url, body, headers),
      upload: (url: string, bytes: Uint8Array, fields: Record<string, string> = {}, fileName = "file.bin") => {
        const boundary = "test-boundary";
        const parts = Object.entries(fields).map(
          ([name, value]) => `--${boundary}\r\ncontent-disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
        );
        const head = `${parts.join("")}--${boundary}\r\ncontent-disposition: form-data; name="file"; filename="${fileName}"\r\ncontent-type: application/octet-stream\r\n\r\n`;
        const payload = Buffer.concat([Buffer.from(head), bytes, Buffer.from(`\r\n--${boundary}--\r\n`)]);
        return send("POST", url, payload, { "content-type": `multipart/form-data; boundary=${boundary}` });
      },
      put: (url: string, body: object = {}) => send("PUT", url, body),
      delete: (url: string) => send("DELETE", url),
      auth: (path: string, body: object = {}) => send("POST", `/api/auth/${path}`, body),
    };
  }
  type Browser = ReturnType<typeof browser>;

  function tokenFor(email: string) {
    const message = outbox.findLast((m) => m.to === email && m.text.includes("#token="));
    const token = message?.text.match(/#token=(\S+)/)?.[1];
    if (!token) throw new Error("No link was sent");
    return token;
  }

  /** Different users come from different networks, so they do not share the limits per address. */
  let people = 0;
  const newPerson = () => browser(`198.18.${Math.floor(people / 250)}.${(people++ % 250) + 1}`);

  async function register(email: string, client: Browser = newPerson()) {
    await client.auth("sign-up/email", { name: "Test User", email, password: PASSWORD });
    await client.auth("verify-email-token", { token: tokenFor(email) });
    return client;
  }

  async function signedInUser(email: string) {
    const client = await register(email);
    const response = await client.auth("sign-in/email", { email, password: PASSWORD });
    if (response.statusCode !== 200) throw new Error(`Sign-in failed: ${response.statusCode} ${response.body}`);
    return client;
  }

  async function enableTwoFactor(client: Browser) {
    const body = (await client.auth("two-factor/enable", { password: PASSWORD })).json();
    const encoded = new URL(body.totpURI).searchParams.get("secret") ?? "";
    const secret = new TextDecoder().decode(base32.decode(encoded));
    /** Code for a step relative to now. The server accepts -1, 0 and 1. */
    const code = (offset = 0) => createOTP(secret).hotp(Math.floor(Date.now() / 30_000) + offset);
    return { code, recoveryCodes: body.backupCodes as string[] };
  }

  const findUser = async (email: string) => {
    const [row] = await db.select().from(schema.user).where(eq(schema.user.email, email));
    if (!row) throw new Error("No such user");
    return row;
  };

  return {
    app, db, files, outbox, browser, tokenFor, register, signedInUser, enableTwoFactor, findUser,
    logs: () => logs,
    stop: async () => {
      await app.close();
      await close();
    },
  };
}
export type TestApp = Awaited<ReturnType<typeof startTestApp>>;
