import { schema } from "@apex/db";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APP_URL, PASSWORD, startTestApp, type TestApp } from "./test-helpers.ts";

let t: TestApp;
beforeAll(async () => void (t = await startTestApp()), 30_000);
afterAll(() => t.stop());

describe("registration and email verification", () => {
  it("requires a verified email before sign-in", async () => {
    const client = t.browser();
    await client.auth("sign-up/email", { name: "Ann", email: "ann@example.com", password: PASSWORD });
    expect((await client.auth("sign-in/email", { email: "ann@example.com", password: PASSWORD })).statusCode).toBe(403);
    expect((await client.auth("verify-email-token", { token: t.tokenFor("ann@example.com") })).statusCode).toBe(200);
    expect((await client.auth("sign-in/email", { email: "ann@example.com", password: PASSWORD })).statusCode).toBe(200);
    expect((await client.get("/api/me")).json()).toMatchObject({ email: "ann@example.com", twoFactorEnabled: false });
  });

  it("accepts a verification link only once and stores it hashed", async () => {
    const client = t.browser();
    await client.auth("sign-up/email", { name: "Bo", email: "bo@example.com", password: PASSWORD });
    const token = t.tokenFor("bo@example.com");
    const stored = await t.db.select().from(schema.verification);
    expect(stored.length).toBeGreaterThan(0);
    expect(JSON.stringify(stored)).not.toContain(token);
    expect((await client.auth("verify-email-token", { token })).statusCode).toBe(200);
    expect((await client.auth("verify-email-token", { token })).statusCode).toBe(400);
  });

  it("rejects an expired verification link", async () => {
    const client = t.browser();
    await client.auth("sign-up/email", { name: "Ed", email: "ed@example.com", password: PASSWORD });
    const { id } = await t.findUser("ed@example.com");
    await t.db.update(schema.verification).set({ expiresAt: new Date(0) }).where(eq(schema.verification.value, id));
    expect((await client.auth("verify-email-token", { token: t.tokenFor("ed@example.com") })).statusCode).toBe(400);
  });

  it("gives the same answer for new and existing accounts", async () => {
    await t.register("taken@example.com");
    const shape = async (email: string) => {
      const response = await t.browser().auth("sign-up/email", { name: "X", email, password: PASSWORD });
      return [response.statusCode, Object.keys(response.json()).sort(), Object.keys(response.json().user ?? {}).sort()];
    };
    expect(await shape("taken@example.com")).toEqual(await shape("fresh@example.com"));

    const wrong = await t.browser().auth("sign-in/email", { email: "taken@example.com", password: "wrong password 1" });
    const unknown = await t.browser().auth("sign-in/email", { email: "nobody@example.com", password: "wrong password 1" });
    expect([wrong.statusCode, wrong.body]).toEqual([unknown.statusCode, unknown.body]);

    const reset = await t.browser().auth("request-password-reset", { email: "taken@example.com" });
    const noReset = await t.browser().auth("request-password-reset", { email: "nobody@example.com" });
    expect([reset.statusCode, reset.body]).toEqual([noReset.statusCode, noReset.body]);
  });

  it("rejects short passwords and attempts to set protected fields", async () => {
    const short = await t.browser().auth("sign-up/email", { name: "S", email: "s@example.com", password: "short" });
    expect(short.statusCode).toBe(400);
    const extra = { name: "S", email: "s@example.com", password: PASSWORD, isDemo: true, emailVerified: true };
    expect((await t.browser().auth("sign-up/email", extra)).statusCode).toBe(400);
  });

  it("stores passwords with Argon2id", async () => {
    await t.register("hash@example.com");
    const { id } = await t.findUser("hash@example.com");
    const [account] = await t.db.select().from(schema.account).where(eq(schema.account.userId, id));
    expect(account?.password).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });
});

describe("password reset", () => {
  it("works once, stores a hash, and signs out every session", async () => {
    const client = await t.signedInUser("reset@example.com");
    await t.browser().auth("request-password-reset", { email: "reset@example.com" });
    const token = t.tokenFor("reset@example.com");
    expect(JSON.stringify(await t.db.select().from(schema.verification))).not.toContain(token);

    const newPassword = "a different long password";
    expect((await t.browser().auth("reset-password", { token, newPassword })).statusCode).toBe(200);
    expect((await t.browser().auth("reset-password", { token, newPassword })).statusCode).toBe(400);
    expect((await client.get("/api/me")).statusCode).toBe(401);
    const old = await t.browser().auth("sign-in/email", { email: "reset@example.com", password: PASSWORD });
    expect(old.statusCode).toBe(401);
    const fresh = await t.browser().auth("sign-in/email", { email: "reset@example.com", password: newPassword });
    expect(fresh.statusCode).toBe(200);
  });
});

describe("two-factor authentication", () => {
  it("is not active until a valid code is entered", async () => {
    const client = await t.signedInUser("enrol@example.com");
    expect((await client.auth("two-factor/enable", { password: "wrong password 1" })).statusCode).toBe(400);
    const { code } = await t.enableTwoFactor(client);
    expect((await client.get("/api/me")).json().twoFactorEnabled).toBe(false);
    expect((await client.auth("two-factor/verify-totp", { code: "000000" })).statusCode).toBe(401);
    expect((await client.auth("two-factor/verify-totp", { code: await code() })).statusCode).toBe(200);
    expect((await client.get("/api/me")).json().twoFactorEnabled).toBe(true);
  });

  it("gives no session for the password alone, and rejects a reused code", async () => {
    const email = "totp@example.com";
    const first = await t.signedInUser(email);
    const { code } = await t.enableTwoFactor(first);
    const used = await code(0);
    await first.auth("two-factor/verify-totp", { code: used });

    const client = t.browser();
    const passwordOnly = await client.auth("sign-in/email", { email, password: PASSWORD });
    expect(passwordOnly.json()).toMatchObject({ twoFactorRedirect: true });
    expect((await client.get("/api/me")).statusCode).toBe(401);

    expect((await client.auth("two-factor/verify-totp", { code: used })).statusCode).toBe(401);
    expect((await client.get("/api/me")).statusCode).toBe(401);
    expect((await client.auth("two-factor/verify-totp", { code: await code(1), trustDevice: true })).statusCode).toBe(200);
    expect((await client.get("/api/me")).statusCode).toBe(200);

    // "Trust this device" is ignored, so the next sign-in still needs a code.
    await client.auth("sign-out");
    const again = await client.auth("sign-in/email", { email, password: PASSWORD });
    expect(again.json()).toMatchObject({ twoFactorRedirect: true });
  });

  it("lets only one of two simultaneous requests use the same code", async () => {
    const email = "race@example.com";
    const owner = await t.signedInUser(email);
    const { code } = await t.enableTwoFactor(owner);
    await owner.auth("two-factor/verify-totp", { code: await code(0) });
    const clients = [t.browser(), t.browser()];
    for (const client of clients) await client.auth("sign-in/email", { email, password: PASSWORD });
    const next = await code(1);
    const results = await Promise.all(clients.map((client) => client.auth("two-factor/verify-totp", { code: next })));
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 401]);
  });

  it("stores recovery codes as hashes and accepts each one once", async () => {
    const email = "recover@example.com";
    const owner = await t.signedInUser(email);
    const { code, recoveryCodes } = await t.enableTwoFactor(owner);
    await owner.auth("two-factor/verify-totp", { code: await code() });
    expect(recoveryCodes).toHaveLength(10);

    const { id } = await t.findUser(email);
    const stored = async () =>
      (await t.db.select().from(schema.twoFactor).where(eq(schema.twoFactor.userId, id)))[0]!.backupCodes;
    const before = await stored();
    for (const recoveryCode of recoveryCodes) expect(before).not.toContain(recoveryCode);

    const signIn = async (recoveryCode: string) => {
      const client = t.browser();
      await client.auth("sign-in/email", { email, password: PASSWORD });
      return (await client.auth("two-factor/verify-backup-code", { code: recoveryCode })).statusCode;
    };
    expect(await signIn(recoveryCodes[0]!)).toBe(200);
    expect(JSON.parse(await stored())).toHaveLength(9);
    expect(await signIn(recoveryCodes[0]!)).toBe(401);
    expect(await signIn(recoveryCodes[1]!)).toBe(200);
    // A stolen hash is not a usable code.
    expect(await signIn(JSON.parse(await stored())[0])).toBe(401);
  });

  it("needs the password and a valid code to replace the recovery codes", async () => {
    const email = "regen@example.com";
    const owner = await t.signedInUser(email);
    const { code, recoveryCodes } = await t.enableTwoFactor(owner);
    await owner.auth("two-factor/verify-totp", { code: await code() });
    const replace = (body: object) => owner.auth("two-factor/generate-backup-codes", body);
    // Otherwise the password alone would give a new code, and that code could turn 2FA off.
    expect((await replace({ password: PASSWORD })).statusCode).toBe(401);
    expect((await replace({ password: PASSWORD, code: "000000" })).statusCode).toBe(401);
    expect((await replace({ password: "wrong password 1", code: recoveryCodes[1] })).statusCode).toBe(400);
    const fresh = (await replace({ password: PASSWORD, code: recoveryCodes[1] })).json().backupCodes;
    const client = t.browser();
    await client.auth("sign-in/email", { email, password: PASSWORD });
    expect((await client.auth("two-factor/verify-backup-code", { code: recoveryCodes[0] })).statusCode).toBe(401);
    expect((await client.auth("two-factor/verify-backup-code", { code: fresh[0] })).statusCode).toBe(200);
  });

  it("needs both the password and a valid code to turn off", async () => {
    const email = "disable@example.com";
    const owner = await t.signedInUser(email);
    const { code, recoveryCodes } = await t.enableTwoFactor(owner);
    const used = await code(0);
    await owner.auth("two-factor/verify-totp", { code: used });
    const off = async (body: object) => (await owner.auth("two-factor/disable", body)).statusCode;
    expect(await off({ password: PASSWORD })).toBe(401);
    expect(await off({ password: PASSWORD, code: used })).toBe(401);
    expect(await off({ password: "wrong password 1", code: recoveryCodes[0] })).toBe(400);
    expect((await owner.get("/api/me")).json().twoFactorEnabled).toBe(true);
    expect(await off({ password: PASSWORD, code: recoveryCodes[0] })).toBe(200);
    expect((await owner.get("/api/me")).json().twoFactorEnabled).toBe(false);
  });

  it("stops guessing after five wrong codes", async () => {
    const email = "guess@example.com";
    const owner = await t.signedInUser(email);
    const { code } = await t.enableTwoFactor(owner);
    await owner.auth("two-factor/verify-totp", { code: await code(0) });
    const client = t.browser();
    await client.auth("sign-in/email", { email, password: PASSWORD });
    for (let i = 0; i < 6; i += 1) await client.auth("two-factor/verify-totp", { code: "000000" });
    expect((await client.auth("two-factor/verify-totp", { code: await code(1) })).statusCode).not.toBe(200);
    expect((await client.get("/api/me")).statusCode).toBe(401);
  });
});

describe("sessions", () => {
  it("uses protected cookies and never shows the token to scripts", async () => {
    await t.register("cookie@example.com");
    const response = await t.browser().auth("sign-in/email", { email: "cookie@example.com", password: PASSWORD });
    const cookie = String(response.headers["set-cookie"]);
    expect(cookie).toMatch(/__Secure-apex\.session_token=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(response.body).not.toContain('"token"');
  });

  it("lists, revokes one, and revokes the others", async () => {
    const email = "sessions@example.com";
    const one = await t.signedInUser(email);
    const two = t.browser("203.0.113.2");
    const three = t.browser("203.0.113.3");
    for (const client of [two, three]) await client.auth("sign-in/email", { email, password: PASSWORD });

    const list = (await one.get("/api/sessions")).json().sessions as { id: string; current: boolean; ipAddress: string }[];
    expect(list).toHaveLength(3);
    expect(list.filter((s) => s.current)).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain("token");

    const target = list.find((s) => s.ipAddress === "203.0.113.2")!;
    expect((await one.delete(`/api/sessions/${target.id}`)).statusCode).toBe(204);
    expect((await two.get("/api/me")).statusCode).toBe(401);
    expect((await one.delete("/api/sessions")).json()).toEqual({ revoked: 1 });
    expect((await three.get("/api/me")).statusCode).toBe(401);
    expect((await one.get("/api/me")).statusCode).toBe(200);
  });

  it("signs out other sessions when the password changes", async () => {
    const email = "change@example.com";
    const one = await t.signedInUser(email);
    const two = t.browser();
    await two.auth("sign-in/email", { email, password: PASSWORD });
    const body = { currentPassword: PASSWORD, newPassword: "another long password", revokeOtherSessions: false };
    expect((await one.auth("change-password", { ...body, currentPassword: "wrong password 1" })).statusCode).toBe(400);
    expect((await one.auth("change-password", body)).statusCode).toBe(200);
    expect((await one.get("/api/me")).statusCode).toBe(200);
    expect((await two.get("/api/me")).statusCode).toBe(401);
  });
});

describe("isolation and request checks", () => {
  it("does not let one user see or revoke another user's sessions or activity", async () => {
    const a = await t.signedInUser("user-a@example.com");
    const b = await t.signedInUser("user-b@example.com");
    const [bSession] = (await b.get("/api/sessions")).json().sessions;
    expect((await a.get("/api/sessions")).body).not.toContain(bSession.id);
    expect((await a.delete(`/api/sessions/${bSession.id}`)).statusCode).toBe(404);
    await a.delete("/api/sessions");
    expect((await b.get("/api/me")).statusCode).toBe(200);
    expect((await a.get("/api/activity")).json().events.length).toBe((await b.get("/api/activity")).json().events.length);
  });

  it("requires sign-in for every account route", async () => {
    for (const url of ["/api/me", "/api/sessions", "/api/activity"]) {
      expect((await t.browser().get(url)).statusCode).toBe(401);
    }
  });

  it("blocks changes that come from another site", async () => {
    const client = await t.signedInUser("csrf@example.com");
    const evil = await client.post("/api/auth/sign-out", {}, { origin: "https://evil.example" });
    expect(evil.statusCode).toBe(403);
    expect((await client.get("/api/me")).statusCode).toBe(200);
  });

  it("hides library endpoints we do not use", async () => {
    const client = await t.signedInUser("hidden@example.com");
    for (const path of ["two-factor/get-totp-uri", "update-user", "list-sessions", "change-email", "delete-user"]) {
      expect((await client.auth(path, { password: PASSWORD })).statusCode).toBe(404);
    }
    expect((await client.get("/api/auth/get-session")).statusCode).toBe(404);
  });

  it("locks security settings for the demo account", async () => {
    const client = await t.signedInUser("demo@example.com");
    await t.db.update(schema.user).set({ isDemo: true }).where(eq(schema.user.email, "demo@example.com"));
    const change = { currentPassword: PASSWORD, newPassword: "another long password" };
    expect((await client.auth("change-password", change)).statusCode).toBe(403);
    expect((await client.auth("two-factor/enable", { password: PASSWORD })).statusCode).toBe(403);
    const sent = t.outbox.length;
    await t.browser().auth("request-password-reset", { email: "demo@example.com" });
    expect(t.outbox).toHaveLength(sent);
  });

  it("keeps passwords, links and email addresses out of the logs", () => {
    expect(t.logs()).not.toContain(PASSWORD);
    expect(t.logs()).not.toContain("#token=");
    expect(t.logs()).not.toContain("@example.com");
    expect(APP_URL).toBe("https://app.test");
  });
});
