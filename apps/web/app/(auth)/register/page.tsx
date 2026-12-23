"use client";

import { useState } from "react";
import { AuthForm, TextLink } from "../../../components/auth-form.tsx";
import { Alert, Field } from "../../../components/ui.tsx";
import { api } from "../../../lib/api.ts";

export default function RegisterPage() {
  const [sentTo, setSentTo] = useState<string>();

  if (sentTo) {
    return (
      <>
        <h1 className="font-heading text-3xl">Check your email</h1>
        <Alert kind="success">We sent a message to {sentTo}. Open the link in it to finish. It expires in 1 hour.</Alert>
        <p className="text-sm text-muted">
          Nothing there? Check your spam folder, then <TextLink href="/login">sign in</TextLink> to request a new link.
        </p>
      </>
    );
  }

  return (
    <AuthForm
      title="Create your account"
      submit="Create account"
      onSubmit={async ({ name, email, password }) => {
        const result = await api("auth/sign-up/email", { body: { name, email, password } });
        if (!result.ok) return result.error;
        setSentTo(email);
      }}
      footer={
        <p>
          Already have an account? <TextLink href="/login">Sign in</TextLink>
        </p>
      }
    >
      <Field label="Name" name="name" autoComplete="name" maxLength={80} required />
      <Field label="Email address" name="email" type="email" autoComplete="username" required />
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="new-password"
        minLength={12}
        maxLength={128}
        hint="At least 12 characters. A few random words work well."
        required
      />
    </AuthForm>
  );
}
