"use client";

import { useState } from "react";
import { AuthForm, TextLink } from "../../../components/auth-form.tsx";
import { Alert, Field, Loading } from "../../../components/ui.tsx";
import { api } from "../../../lib/api.ts";
import { useLinkToken } from "../../../lib/use-link-token.ts";

export default function ResetPasswordPage() {
  const token = useLinkToken();
  const [done, setDone] = useState(false);

  if (token === undefined) return <Loading />;
  if (done || !token) {
    return (
      <>
        <h1 className="font-heading text-3xl">{done ? "Password changed" : "Link not valid"}</h1>
        {done ? (
          <Alert kind="success">Your password is new, and every device was signed out.</Alert>
        ) : (
          <Alert kind="error">This link is incomplete. Open it again from the email, or request a new one.</Alert>
        )}
        <TextLink href={done ? "/login" : "/forgot-password"}>{done ? "Sign in" : "Request a new link"}</TextLink>
      </>
    );
  }
  return (
    <AuthForm
      title="Choose a new password"
      submit="Save password"
      onSubmit={async ({ newPassword }) => {
        const result = await api("auth/reset-password", { body: { token, newPassword } });
        if (!result.ok) return result.error;
        setDone(true);
      }}
      footer={<TextLink href="/forgot-password">Request a new link</TextLink>}
    >
      <Field
        label="New password"
        name="newPassword"
        type="password"
        autoComplete="new-password"
        minLength={12}
        maxLength={128}
        hint="At least 12 characters."
        required
      />
    </AuthForm>
  );
}
