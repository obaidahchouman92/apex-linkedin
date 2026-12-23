"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthForm, TextLink } from "../../../../components/auth-form.tsx";
import { Button, Field } from "../../../../components/ui.tsx";
import { api } from "../../../../lib/api.ts";

export default function TwoFactorPage() {
  const router = useRouter();
  const [recovery, setRecovery] = useState(false);

  return (
    <>
      <AuthForm
        key={recovery ? "recovery" : "totp"}
        title={recovery ? "Use a recovery code" : "Enter your code"}
        description={
          recovery
            ? "Each recovery code works once."
            : "Open your authenticator app and enter the 6-digit code for APEX LinkedIn."
        }
        submit="Continue"
        onSubmit={async ({ code }) => {
          const path = recovery ? "auth/two-factor/verify-backup-code" : "auth/two-factor/verify-totp";
          const result = await api(path, { body: { code: code?.trim() } });
          if (!result.ok) return result.error;
          router.replace("/dashboard");
        }}
        footer={<TextLink href="/login">Start again</TextLink>}
      >
        {recovery ? (
          <Field label="Recovery code" name="code" autoComplete="off" autoFocus required />
        ) : (
          <Field
            label="6-digit code"
            name="code"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            autoComplete="one-time-code"
            autoFocus
            required
          />
        )}
      </AuthForm>
      <Button variant="secondary" onClick={() => setRecovery(!recovery)}>
        {recovery ? "Use the authenticator app" : "Use a recovery code"}
      </Button>
    </>
  );
}
