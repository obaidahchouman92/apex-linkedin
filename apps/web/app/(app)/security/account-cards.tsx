"use client";

import { useCallback, useEffect, useState } from "react";
import { InlineForm } from "../../../components/inline-form.tsx";
import { Alert, Button, Card, Field, Loading } from "../../../components/ui.tsx";
import { api } from "../../../lib/api.ts";
import { describeDevice } from "../../../lib/device.ts";

export function PasswordCard({ isDemo }: { isDemo: boolean }) {
  const [saved, setSaved] = useState(false);
  if (isDemo) return null;
  return (
    <Card title="Password" description="Changing it signs out your other devices.">
      {saved && <Alert kind="success">Your password was changed.</Alert>}
      <InlineForm
        submit="Change password"
        onSubmit={async ({ currentPassword, newPassword }) => {
          setSaved(false);
          const result = await api("auth/change-password", { body: { currentPassword, newPassword } });
          if (!result.ok) return result.error;
          setSaved(true);
        }}
      >
        <Field label="Current password" name="currentPassword" type="password" autoComplete="current-password" required />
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
      </InlineForm>
    </Card>
  );
}

type Session = { id: string; createdAt: string; ipAddress: string | null; userAgent: string | null; current: boolean };

export function SessionsCard({ timeZone }: { timeZone: string }) {
  const [sessions, setSessions] = useState<Session[]>();
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    const result = await api<{ sessions: Session[] }>("sessions");
    if (result.ok) setSessions(result.data.sessions);
    else setError(result.error);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function revoke(path: string) {
    setError(undefined);
    const result = await api(path, { method: "DELETE" });
    if (!result.ok) setError(result.error);
    await load();
  }

  const format = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone });
  return (
    <Card title="Active sessions" description="Devices that are signed in to your account.">
      {error && <Alert kind="error">{error}</Alert>}
      {!sessions && !error && <Loading label="Loading sessions" />}
      {sessions && (
        <ul className="flex flex-col divide-y divide-line">
          {sessions.map((session) => (
            <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="text-sm">
                <p className="font-medium">
                  {describeDevice(session.userAgent)}
                  {session.current && <span className="ml-2 rounded-pill bg-line px-2.5 py-0.5 text-xs">This device</span>}
                </p>
                <p className="text-muted">
                  {session.ipAddress || "Unknown address"} · signed in {format.format(new Date(session.createdAt))} ({timeZone})
                </p>
              </div>
              {!session.current && (
                <Button variant="secondary" onClick={() => void revoke(`sessions/${session.id}`)}>
                  Sign out<span className="sr-only"> {describeDevice(session.userAgent)}</span>
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {sessions && sessions.length > 1 && (
        <Button variant="danger" className="self-start" onClick={() => void revoke("sessions")}>
          Sign out all other devices
        </Button>
      )}
    </Card>
  );
}
