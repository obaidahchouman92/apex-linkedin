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
