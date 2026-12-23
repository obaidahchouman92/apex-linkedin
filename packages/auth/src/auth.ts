import { randomBytes } from "node:crypto";
import type { Logger } from "@apex/config";
import { type Db, schema, userScope } from "@apex/db";
import { hash, verify } from "@node-rs/argon2";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { twoFactor } from "better-auth/plugins/two-factor";
import { type EmailSender, existingAccountMessage, resetPasswordMessage, verifyEmailMessage } from "./email.ts";
import type { Limiter } from "./limiter.ts";
import { recoveryCodeStorage } from "./recovery-codes.ts";
import { CLIENT_IP_HEADER, MAIL_LIMIT, mailLimitKey, securityPlugin, VERIFY_EMAIL_PREFIX } from "./security-plugin.ts";

export type AuthOptions = {
  db: Db;
  appUrl: string;
  secret: string;
  recoveryCodeKey: string;
  limiter: Limiter;
  email: EmailSender;
  logger: Logger;
  /** Turned off only in tests that are not about limits. */
  limitByIp?: boolean;
};

// OWASP's recommended minimum for Argon2id: 19 MiB, 2 passes, 1 lane. Algorithm 2 is Argon2id.
const ARGON2 = { algorithm: 2, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

/** The shared demo account. The domain is reserved for examples, so it never receives email. */
export const DEMO_EMAIL = "demo@example.com";

export const hashPassword = (password: string) => hash(password, ARGON2);

export function createAuth(options: AuthOptions) {
  const { db, appUrl, secret, recoveryCodeKey, limiter, email, logger } = options;

  // Not awaited by callers, so response time does not reveal whether an account exists.
  const sendInBackground = (message: Parameters<EmailSender["send"]>[0]) => {
    email.send(message).catch((err: unknown) => logger.error({ err }, "account email failed"));
  };

  const auth = betterAuth({
    appName: "APEX LinkedIn",
    baseURL: appUrl,
    basePath: "/api/auth",
    secret,
    trustedOrigins: [appUrl],
    telemetry: { enabled: false },
    // Library messages can include request details, so only our own redacted logger is used.
    logger: { disabled: true },
    database: drizzleAdapter(db, { provider: "pg", schema }),
    user: {
      additionalFields: {
        isDemo: { type: "boolean", input: false, defaultValue: false },
        timeZone: { type: "string", input: false, defaultValue: "UTC" },
      },
    },
    session: { expiresIn: 7 * 24 * 3600, updateAge: 24 * 3600, cookieCache: { enabled: false } },
    verification: { storeIdentifier: "hashed" },
    rateLimit: { enabled: options.limitByIp ?? true, customStorage: limiter },
    advanced: {
      useSecureCookies: appUrl.startsWith("https://"),
      cookiePrefix: "apex",
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      autoSignIn: false,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 30 * 60,
      revokeSessionsOnPasswordReset: true,
      password: {
        hash: hashPassword,
        verify: ({ hash: stored, password }) => verify(stored, password),
      },
      sendResetPassword: async ({ user, token }) => {
        if ((user as { isDemo?: boolean }).isDemo) return;
        sendInBackground(resetPasswordMessage(user.email, appUrl, token));
      },
      onPasswordReset: async ({ user }) => userScope(db, user.id).audit.record("password_reset"),
      onExistingUserSignUp: async ({ user }) => {
        if ((user as { isDemo?: boolean }).isDemo) return;
        // Shares its limit with the other emails to this address, so nobody can fill an inbox through this form.
        if (!(await limiter.consume(mailLimitKey(user.email), MAIL_LIMIT)).allowed) return;
        sendInBackground(existingAccountMessage(user.email, appUrl));
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendVerificationEmail: async ({ user }) => {
        const token = randomBytes(32).toString("base64url");
        const context = await auth.$context;
        await context.internalAdapter.createVerificationValue({
          identifier: VERIFY_EMAIL_PREFIX + token,
          value: user.id,
          expiresAt: new Date(Date.now() + 3600 * 1000),
        });
        sendInBackground(verifyEmailMessage(user.email, appUrl, token));
      },
    },
    plugins: [
      twoFactor({ backupCodeOptions: { storeBackupCodes: recoveryCodeStorage(recoveryCodeKey) } }),
      securityPlugin({ db, limiter, recoveryCodeKey }),
    ],
  });
  return auth;
}

export type Auth = ReturnType<typeof createAuth>;
