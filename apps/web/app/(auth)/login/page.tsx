"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthForm, TextLink } from "../../../components/auth-form.tsx";
import { Alert, Button, Field } from "../../../components/ui.tsx";
import { api } from "../../../lib/api.ts";

export default function LoginPage() {
  const router = useRouter();
  const [unverified, setUnverified] = useState<string>();
  const [resent, setResent] = useState(false);

  return (
    <>
      <AuthForm
        title="Sign in"
        submit="Sign in"
        onSubmit={async ({ email, password }) => {
          setUnverified(undefined);
          const result = await api<{ twoFactorRedirect?: boolean }>("auth/sign-in/email", { body: { email, password } });
          if (!result.ok) {
            if (result.status === 403) setUnverified(email);
            return result.error;
          }
          router.replace(result.data.twoFactorRedirect ? "/login/two-factor" : "/dashboard");
        }}
        footer={
          <>
            <p>
              <TextLink href="/forgot-password">Forgot your password?</TextLink>
            </p>
            <p>
              No account yet? <TextLink href="/register">Create one</TextLink>
            </p>
          </>
        }
      >
        <Field label="Email address" name="email" type="email" autoComplete="username" required />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required />
      </AuthForm>
      {unverified &&
        (resent ? (
          <Alert kind="success">If the account needs it, a new link is on its way.</Alert>
        ) : (
          <Button
            variant="secondary"
            onClick={async () => {
              await api("auth/send-verification-email", { body: { email: unverified } });
              setResent(true);
            }}
          >
            Send a new confirmation link
          </Button>
        ))}
    </>
  );
}
