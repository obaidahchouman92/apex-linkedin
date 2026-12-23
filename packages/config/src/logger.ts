import pino, { type DestinationStream, type Logger } from "pino";

export type { Logger };

const secretKeys = [
  "password", "newPassword", "currentPassword", "token", "accessToken", "access_token", "refreshToken",
  "refresh_token", "idToken", "id_token", "secret", "clientSecret", "client_secret", "apiKey", "api_key",
  "code", "otp", "backupCodes", "recoveryCodes", "authorization", "Authorization", "cookie", "Cookie",
  '["set-cookie"]', "DATABASE_URL", "REDIS_URL",
];

// Pino matches exact depths, so cover the top level and three levels below it.
const redactPaths = secretKeys.flatMap((key) => {
  const suffix = key.startsWith("[") ? key : `.${key}`;
  return [key, `*${suffix}`, `*.*${suffix}`, `*.*.*${suffix}`];
});

/** Removes credentials that libraries may put inside error text. */
export function scrubText(text: string): string {
  return text
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, "$1[redacted]@")
    .replace(/\bBearer\s+[^\s"',]+/gi, "Bearer [redacted]")
    .replace(/([?&](?:token|code|state|secret|key|access_token)=)[^&\s"']+/gi, "$1[redacted]");
}

function serializeError(error: unknown) {
  if (!(error instanceof Error)) return { message: "Non-error value thrown" };
  const code = (error as { code?: unknown }).code;
  return {
    type: error.name,
    message: scrubText(error.message),
    stack: error.stack ? scrubText(error.stack) : undefined,
    code: typeof code === "string" ? code : undefined,
  };
}

export function createLogger(service: string, level = "info", destination?: DestinationStream): Logger {
  const options = {
    level,
    base: { service },
    redact: { paths: redactPaths, censor: "[redacted]" },
    serializers: { err: serializeError, error: serializeError },
  };
  return destination ? pino(options, destination) : pino(options);
}
