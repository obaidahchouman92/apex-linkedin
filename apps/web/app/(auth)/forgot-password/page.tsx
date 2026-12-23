"use client";

import { useState } from "react";
import { AuthForm, TextLink } from "../../../components/auth-form.tsx";
import { Alert, Field } from "../../../components/ui.tsx";
import { api } from "../../../lib/api.ts";

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  if (sent) {
    return (
      <>
        <h1 className="font-heading text-3xl">Check your email</h1>
        <Alert kind="success">If an account uses that address, a reset link is on its way. It expires in 30 minutes.</Alert>
        <TextLink href="/login">Back to sign in</TextLink>
      </>
    );
  }
  return (
    <AuthForm
      title="Reset your password"
      description="We will email you a link to choose a new password."
      submit="Send reset link"
      onSubmit={async ({ email }) => {
        const result = await api("auth/request-password-reset", { body: { email } });
        if (!result.ok) return result.error;
        setSent(true);
      }}
      footer={<TextLink href="/login">Back to sign in</TextLink>}
    >
      <Field label="Email address" name="email" type="email" autoComplete="username" required />
    </AuthForm>
  );
}
