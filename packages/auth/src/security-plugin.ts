import { type Db, schema, userScope } from "@apex/db";
import { createOTP } from "@better-auth/utils/otp";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { symmetricDecrypt } from "better-auth/crypto";
import { and, eq, lt } from "drizzle-orm";
import { z } from "zod";
import type { Limiter } from "./limiter.ts";
import { hashRecoveryCode } from "./recovery-codes.ts";

type Options = { db: Db; limiter: Limiter; recoveryCodeKey: string; delay?: (ms: number) => Promise<void> };
type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

export const VERIFY_EMAIL_PREFIX = "verify-address:";
const TOTP_PERIOD_SECONDS = 30;

const invalidCode = () => new APIError("UNAUTHORIZED", { code: "INVALID_CODE", message: "Invalid code" });
const field = (ctx: HookContext, name: string) => {
  const value = (ctx.body as Record<string, unknown> | undefined)?.[name];
  return typeof value === "string" ? value : "";
};

/** The signed-in user, or the user who has passed the password step and still needs a code. */
async function findChallengedUserId(ctx: HookContext): Promise<string | null> {
  const current = await getSessionFromCtx(ctx);
  if (current) return current.user.id;
  const cookie = ctx.context.createAuthCookie("two_factor");
  const identifier = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
  if (!identifier) return null;
  const challenge = await ctx.context.internalAdapter.findVerificationValue(identifier);
  return challenge && challenge.expiresAt > new Date() ? challenge.value : null;
}

/** Emails to one address, and new accounts from one network. Emails cost money and share one daily quota with our alerts. */
export const MAIL_LIMIT = { window: 60 * 60, max: 5 };
const SIGN_UP_LIMIT = { window: 60 * 60, max: 20 };
export const mailLimitKey = (email: string) => `mail:${email.trim().toLowerCase().slice(0, 254)}`;

/** Rules that Better Auth does not include. See docs/WALKTHROUGH.md. */
export function securityPlugin({ db, limiter, recoveryCodeKey, delay }: Options) {
  const pause = delay ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  /**
   * Checks an authenticator code and marks its time step as used in one insert.
   * The primary key makes a second use fail, even when two requests arrive together.
   */
  async function claimTotp(ctx: HookContext, userId: string, code: string): Promise<"ok" | "invalid" | "used"> {
    const [row] = await db.select().from(schema.twoFactor).where(eq(schema.twoFactor.userId, userId));
    if (!row || !/^\d{6}$/.test(code)) return "invalid";
    const otp = createOTP(await symmetricDecrypt({ key: ctx.context.secretConfig, data: row.secret }));
    const current = Math.floor(Date.now() / 1000 / TOTP_PERIOD_SECONDS);
    for (const step of [current - 1, current, current + 1]) {
      if ((await otp.hotp(step)) !== code) continue;
      const claimed = await db
        .insert(schema.totpUsedStep)
        .values({ userId, step })
        .onConflictDoNothing()
        .returning({ step: schema.totpUsedStep.step });
      await db
        .delete(schema.totpUsedStep)
        .where(and(eq(schema.totpUsedStep.userId, userId), lt(schema.totpUsedStep.step, current - 10)));
      return claimed.length > 0 ? "ok" : "used";
    }
    return "invalid";
  }

  /** Removes a recovery code. The old list in the condition makes this safe when two requests race. */
  async function consumeRecoveryCode(userId: string, code: string): Promise<boolean> {
    const [row] = await db.select().from(schema.twoFactor).where(eq(schema.twoFactor.userId, userId));
    if (!row) return false;
    const hashes = JSON.parse(row.backupCodes) as string[];
    const hash = hashRecoveryCode(code, recoveryCodeKey);
    if (!hashes.includes(hash)) return false;
    const updated = await db
      .update(schema.twoFactor)
      .set({ backupCodes: JSON.stringify(hashes.filter((h) => h !== hash)) })
      .where(and(eq(schema.twoFactor.id, row.id), eq(schema.twoFactor.backupCodes, row.backupCodes)))
      .returning({ id: schema.twoFactor.id });
    return updated.length > 0;
  }

  const lockedForDemo = new Set([
    "/change-password",
    "/two-factor/enable",
    "/two-factor/disable",
    "/two-factor/generate-backup-codes",
  ]);

  return {
    id: "apex-security",
    endpoints: {
      /** Replaces Better Auth's link, which can be opened more than once. */
      verifyEmailToken: createAuthEndpoint(
        "/verify-email-token",
        { method: "POST", body: z.object({ token: z.string().min(20).max(200) }) },
        async (ctx) => {
          const record = await ctx.context.internalAdapter.consumeVerificationValue(VERIFY_EMAIL_PREFIX + ctx.body.token);
          if (!record || record.expiresAt <= new Date()) {
            throw new APIError("BAD_REQUEST", { code: "INVALID_TOKEN", message: "Invalid token" });
          }
          await ctx.context.internalAdapter.updateUser(record.value, { emailVerified: true });
          return ctx.json({ status: true });
        },
      ),
    },
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === "/sign-up/email",
          handler: createAuthMiddleware(async (ctx) => {
            const allowed = z.strictObject({
              name: z.string().trim().min(1).max(80),
              email: z.email().max(254),
              password: z.string(),
            });
            if (!allowed.safeParse(ctx.body).success) {
              throw new APIError("BAD_REQUEST", { code: "INVALID_INPUT", message: "Check your name and email address." });
            }
            const ip = ctx.headers?.get(CLIENT_IP_HEADER) ?? "unknown";
            const signUps = await limiter.consume(`signup:${ip}`, SIGN_UP_LIMIT);
            if (!signUps.allowed) {
              throw new APIError(
                "TOO_MANY_REQUESTS",
                { code: "TOO_MANY_ATTEMPTS", message: "Too many attempts. Try again later." },
                { "Retry-After": String(signUps.retryAfter) },
              );
            }
          }),
        },
        {
          // Limits per account. One address is blocked for a while, but attempts from many
          // addresses only slow sign-in down, so an attacker cannot lock the real user out.
          matcher: (ctx) => ctx.path === "/sign-in/email",
          handler: createAuthMiddleware(async (ctx) => {
            const email = field(ctx, "email").trim().toLowerCase().slice(0, 254);
            const ip = ctx.headers?.get(CLIENT_IP_HEADER) ?? "unknown";
            const window = 15 * 60;
            const fromHere = await limiter.consume(`signin:${email}:${ip}`, { window, max: 10 });
            if (!fromHere.allowed) {
              throw new APIError(
                "TOO_MANY_REQUESTS",
                { code: "TOO_MANY_ATTEMPTS", message: "Too many attempts. Try again later." },
                { "Retry-After": String(fromHere.retryAfter) },
              );
            }
            const total = await limiter.consume(`signin:${email}`, { window, max: 20 });
            if (!total.allowed) await pause(Math.min((total.count - 20) * 250, 3_000));
          }),
        },
        {
          // Limits emails sent to one address. The response stays the same, so it reveals nothing.
          matcher: (ctx) => ctx.path === "/request-password-reset" || ctx.path === "/send-verification-email",
          handler: createAuthMiddleware(async (ctx) => {
            const result = await limiter.consume(mailLimitKey(field(ctx, "email")), MAIL_LIMIT);
            if (!result.allowed) return ctx.json({ status: true });
          }),
        },
        {
          matcher: (ctx) => lockedForDemo.has(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const current = await getSessionFromCtx(ctx);
            if (current && (current.user as { isDemo?: boolean }).isDemo) {
              throw new APIError("FORBIDDEN", {
                code: "DEMO_ACCOUNT",
                message: "This is locked for the shared demo account. Register your own account to try it.",
              });
            }
          }),
        },
        {
          matcher: (ctx) => ctx.path === "/two-factor/verify-totp",
          handler: createAuthMiddleware(async (ctx) => {
            const userId = await findChallengedUserId(ctx);
            // Better Auth handles a wrong code itself and counts the failure.
            if (userId && (await claimTotp(ctx, userId, field(ctx, "code"))) === "used") throw invalidCode();
            // Trusted devices would allow a password-only sign-in, so they are not offered.
            return { context: { body: { trustDevice: false } } };
          }),
        },
        {
          matcher: (ctx) => ctx.path === "/two-factor/verify-backup-code",
          handler: createAuthMiddleware(async (ctx) => ({
            context: { body: { code: hashRecoveryCode(field(ctx, "code"), recoveryCodeKey), trustDevice: false } },
          })),
        },
        {
          // Both need the password and a code, not only the password. New recovery codes
          // count too, because one of them could then turn 2FA off.
          matcher: (ctx) => ctx.path === "/two-factor/disable" || ctx.path === "/two-factor/generate-backup-codes",
          handler: createAuthMiddleware(async (ctx) => {
            const current = await getSessionFromCtx(ctx);
            if (!current) return;
            if (!field(ctx, "password")) throw new APIError("BAD_REQUEST", { code: "INVALID_PASSWORD" });
            await ctx.context.password.checkPassword(current.user.id, ctx);
            const code = field(ctx, "code").trim();
            const accepted =
              (await claimTotp(ctx, current.user.id, code)) === "ok" || (await consumeRecoveryCode(current.user.id, code));
            if (!accepted) throw invalidCode();
          }),
        },
        {
          matcher: (ctx) => ctx.path === "/change-password",
          handler: createAuthMiddleware(async () => ({ context: { body: { revokeOtherSessions: true } } })),
        },
      ],
      after: [
        {
          matcher: (ctx) => ctx.path !== undefined && ctx.path in AUDITED,
          handler: createAuthMiddleware(async (ctx) => {
            if (ctx.context.returned instanceof APIError) return;
            const userId = ctx.context.newSession?.user.id ?? ctx.context.session?.user.id;
            const action = AUDITED[ctx.path as keyof typeof AUDITED];
            if (userId && action) await userScope(db, userId).audit.record(action);
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}

/** Set by our web app, which removes any value sent by the browser. */
export const CLIENT_IP_HEADER = "x-client-ip";

const AUDITED: Record<string, string> = {
  "/sign-in/email": "signed_in",
  "/two-factor/verify-totp": "two_factor_verified",
  "/two-factor/verify-backup-code": "recovery_code_used",
  "/two-factor/disable": "two_factor_disabled",
  "/two-factor/generate-backup-codes": "recovery_codes_replaced",
  "/change-password": "password_changed",
};
