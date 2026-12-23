"use client";

import { useState } from "react";
import { TextLink } from "../../../components/auth-form.tsx";
import { Alert, Button, Loading } from "../../../components/ui.tsx";
import { api } from "../../../lib/api.ts";
import { useLinkToken } from "../../../lib/use-link-token.ts";

export default function VerifyEmailPage() {
  const token = useLinkToken();
  const [state, setState] = useState<{ done?: boolean; busy?: boolean; error?: string }>({});

  if (token === undefined) return <Loading />;
  if (state.done) {
    return (
      <>
        <h1 className="font-heading text-3xl">Email confirmed</h1>
        <Alert kind="success">Your account is ready.</Alert>
        <TextLink href="/login">Sign in</TextLink>
      </>
    );
  }
  return (
    <>
      <h1 className="font-heading text-3xl">Confirm your email</h1>
      {(state.error || !token) && (
        <Alert kind="error">{state.error ?? "This link is incomplete. Open it again from the email."}</Alert>
      )}
      {/* A button, not automatic, so that email scanners that open links do not use the token. */}
      {token && !state.error && (
        <Button
          busy={state.busy ?? false}
          onClick={async () => {
            setState({ busy: true });
            const result = await api("auth/verify-email-token", { body: { token } });
            setState(result.ok ? { done: true } : { error: result.error });
          }}
        >
          Confirm my email address
        </Button>
      )}
      <TextLink href="/login">Back to sign in</TextLink>
    </>
  );
}
