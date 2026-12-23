import type { Email } from "@apex/integrations";

export { type Email, type EmailSender, resendSender } from "@apex/integrations";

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
