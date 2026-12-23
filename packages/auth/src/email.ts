export type Email = { to: string; subject: string; text: string };

export interface EmailSender {
  send(email: Email): Promise<void>;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Sends through Resend's HTTPS API. Errors never include the recipient or the message. */
export function resendSender(apiKey: string, from: string, fetcher: typeof fetch = fetch, retryMs = 1_000): EmailSender {
  return {
    async send(email) {
      const idempotencyKey = crypto.randomUUID();
      for (let attempt = 1; ; attempt += 1) {
        let status = 0;
        try {
          const response = await fetcher("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
              "Idempotency-Key": idempotencyKey,
            },
            body: JSON.stringify({ from, to: [email.to], subject: email.subject, text: email.text }),
            signal: AbortSignal.timeout(10_000),
          });
          if (response.ok) return;
          status = response.status;
        } catch {
          // Network error or timeout. The idempotency key makes a retry safe.
        }
        const retryable = status === 0 || status === 429 || status >= 500;
        if (!retryable || attempt === 3) throw new Error(`Email was not accepted (status ${status || "network error"})`);
        await wait(retryMs * attempt);
      }
    },
  };
}

export function verifyEmailMessage(to: string, appUrl: string, token: string): Email {
  return {
    to,
    subject: "Confirm your email address",
    // The token is after "#", so browsers do not send it to servers or include it in the referrer.
    text: `Confirm your email address to finish creating your APEX account:\n\n${appUrl}/verify-email#token=${token}\n\nThis link works once and expires in 1 hour. If you did not create an account, ignore this email.`,
  };
}

export function resetPasswordMessage(to: string, appUrl: string, token: string): Email {
  return {
    to,
    subject: "Reset your password",
    text: `Choose a new password for your APEX account:\n\n${appUrl}/reset-password#token=${token}\n\nThis link works once and expires in 30 minutes. If you did not ask for this, ignore this email. Your password has not changed.`,
  };
}

export function existingAccountMessage(to: string, appUrl: string): Email {
  return {
    to,
    subject: "You already have an APEX account",
    text: `Someone tried to create an APEX account with this email address, but you already have one.\n\nSign in: ${appUrl}/login\nForgot your password: ${appUrl}/forgot-password\n\nIf this was not you, you can ignore this email.`,
  };
}
