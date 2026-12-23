"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { InlineForm } from "../../../components/inline-form.tsx";
import { QrCode } from "../../../components/qr-code.tsx";
import { Alert, Button, Card, Field } from "../../../components/ui.tsx";
import { api } from "../../../lib/api.ts";

type Setup = { totpURI: string; backupCodes: string[] };

const passwordField = (
  <Field label="Your password" name="password" type="password" autoComplete="current-password" required />
);
const codeInput = { name: "code", autoComplete: "one-time-code", required: true } as const;
const anyCodeField = <Field label="Authenticator or recovery code" {...codeInput} />;

export function TwoFactorCard({ enabled, isDemo }: { enabled: boolean; isDemo: boolean }) {
  const router = useRouter();
  const [setup, setSetup] = useState<Setup>();
  const [codes, setCodes] = useState<string[]>();
  const [action, setAction] = useState<"codes" | "disable">();

  const title = "Two-factor authentication";
  if (isDemo) {
    return (
      <Card title={title}>
        <Alert kind="info">
          This is locked for the shared demo account. To try 2FA, sign out and register your own account.
        </Alert>
      </Card>
    );
  }

  if (codes) {
    return (
      <Card title="Save your recovery codes" description="You will not see these again. Each one works once if you lose your phone.">
        <ul className="grid max-w-sm grid-cols-2 gap-2 rounded-[var(--apex-radius-sm)] bg-tint p-4 font-mono text-sm">
          {codes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => void navigator.clipboard.writeText(codes.join("\n"))}>
            Copy codes
          </Button>
          <Button
            onClick={() => {
              setCodes(undefined);
              router.refresh();
            }}
          >
            I saved them
          </Button>
        </div>
      </Card>
    );
  }

  if (setup) {
    const secret = new URL(setup.totpURI).searchParams.get("secret") ?? "";
    return (
      <Card title="Scan this code" description="Use Google Authenticator, Microsoft Authenticator or a similar app.">
        <QrCode value={setup.totpURI} label="QR code for your authenticator app" />
        <details className="text-sm">
          <summary className="cursor-pointer text-link">Cannot scan it?</summary>
          <p className="mt-2 text-muted">Enter this key in the app:</p>
          <code className="break-all">{secret}</code>
        </details>
        <InlineForm
          submit="Turn on 2FA"
          onSubmit={async ({ code }) => {
            const result = await api("auth/two-factor/verify-totp", { body: { code } });
            if (!result.ok) return result.error;
            setCodes(setup.backupCodes);
            setSetup(undefined);
          }}
        >
          <Field label="6-digit code from the app" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} {...codeInput} />
        </InlineForm>
      </Card>
    );
  }

  if (!enabled) {
    return (
      <Card title={title} description="Off. Add a code from your phone to every sign-in.">
        <InlineForm
          submit="Set up 2FA"
          onSubmit={async ({ password }) => {
            const result = await api<Setup>("auth/two-factor/enable", { body: { password } });
            if (!result.ok) return result.error;
            setSetup(result.data);
          }}
        >
          {passwordField}
        </InlineForm>
      </Card>
    );
  }

  return (
    <Card title={title} description="On. You need a code from your phone to sign in.">
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={() => setAction("codes")}>
          Get new recovery codes
        </Button>
        <Button variant="danger" onClick={() => setAction("disable")}>
          Turn off 2FA
        </Button>
      </div>
      {action === "codes" && (
        <InlineForm
          submit="Replace my codes"
          onSubmit={async ({ password, code }) => {
            const result = await api<Setup>("auth/two-factor/generate-backup-codes", { body: { password, code } });
            if (!result.ok) return result.error;
            setCodes(result.data.backupCodes);
            setAction(undefined);
          }}
        >
          <Alert kind="info">Your old recovery codes will stop working.</Alert>
          {passwordField}
          {anyCodeField}
        </InlineForm>
      )}
      {action === "disable" && (
        <InlineForm
          submit="Turn off 2FA"
          danger
          onSubmit={async ({ password, code }) => {
            const result = await api("auth/two-factor/disable", { body: { password, code } });
            if (!result.ok) return result.error;
            setAction(undefined);
            router.refresh();
          }}
        >
          {passwordField}
          {anyCodeField}
        </InlineForm>
      )}
    </Card>
  );
}
