"use client";

import type { LinkedInView } from "@apex/shared";
import { useState } from "react";
import { Alert, Button, Card, Empty, Loading } from "../../../components/ui.tsx";
import { api } from "../../../lib/api.ts";
import { useApi } from "../../../lib/use-api.ts";

const RESULTS: Record<string, { kind: "success" | "info" | "error"; text: string }> = {
  connected: { kind: "success", text: "Your LinkedIn account is connected." },
  cancelled: { kind: "info", text: "You cancelled. Nothing was connected." },
  expired: { kind: "error", text: "This sign-in took too long or was already used. Start again." },
  failed: { kind: "error", text: "LinkedIn did not confirm the connection. Try again, and allow all requested permissions." },
};

type Props = { isDemo: boolean; timeZone: string; result: string | undefined };

export function ConnectionCard({ isDemo, timeZone, result }: Props) {
  const { data, error, reload } = useApi<LinkedInView>("linkedin");
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [removed, setRemoved] = useState(false);
  const notice = result && !removed ? RESULTS[result] : undefined;

  async function connect() {
    setBusy(true);
    setProblem(undefined);
    const started = await api<{ url: string }>("linkedin/connect", { method: "POST" });
    if (started.ok) return window.location.assign(started.data.url);
    setBusy(false);
    setProblem(started.error);
  }

  async function disconnect() {
    if (!window.confirm("Disconnect LinkedIn? Posts planned for LinkedIn go back to waiting for approval.")) return;
    setBusy(true);
    const done = await api("linkedin", { method: "DELETE" });
    setBusy(false);
    setProblem(done.ok ? undefined : done.error);
    setRemoved(done.ok);
    reload();
  }

  if (isDemo) {
    return (
      <Card title="Connection">
        <Empty>The shared demo account cannot connect LinkedIn. Its posts are always simulated. Register your own account to try this.</Empty>
      </Card>
    );
  }
  if (error && !data) return <Alert kind="error">{error}</Alert>;
  if (!data) return <Loading label="Loading connection" />;

  const { connection } = data;
  const date = connection && new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone }).format(new Date(connection.expiresAt));
  return (
    <>
      {notice && <Alert kind={notice.kind}>{notice.text}</Alert>}
      {removed && <Alert kind="success">LinkedIn is disconnected, and the stored access is deleted.</Alert>}
      {problem && <Alert kind="error">{problem}</Alert>}
      <Card title="Connection" description="Connect with LinkedIn's own sign-in page. We never see your LinkedIn password.">
        {!connection && !data.available && <Empty>LinkedIn is not set up on this server.</Empty>}
        {!connection && data.available && <Empty>No LinkedIn account is connected yet.</Empty>}
        {connection && (
          <>
            <p className="font-medium">{connection.name}</p>
            {connection.status === "active" && <p className="text-sm text-muted">Connected until {date}.</p>}
            {connection.status === "expiring" && (
              <Alert kind="info">This connection ends on {date}. Connect again now, so planned posts still go out.</Alert>
            )}
            {connection.status === "expired" && (
              <Alert kind="error">This connection no longer works. Connect again to publish on LinkedIn.</Alert>
            )}
          </>
        )}
        <div className="flex flex-wrap gap-3">
          {data.available && (
            <Button variant={connection?.status === "active" ? "secondary" : "primary"} busy={busy} onClick={() => void connect()}>
              {connection ? "Connect again" : "Connect LinkedIn"}
            </Button>
          )}
          {connection && (
            <Button variant="danger" busy={busy} onClick={() => void disconnect()}>
              Disconnect
            </Button>
          )}
        </div>
        {connection && (
          <p className="text-sm text-muted">
            To also remove this app on LinkedIn&apos;s side, open LinkedIn, then Settings &amp; Privacy, Data privacy, Permitted services.
          </p>
        )}
      </Card>
      <Card title="Publishing">
        <p className="text-sm text-muted">
          {data.publishing
            ? "Real publishing is on for your account. You choose it for each post, and each post still needs your approval. Only your connections can see these posts."
            : "Real publishing is turned off for your account. Posts are simulated and labelled “Published (Mock)”."}
        </p>
      </Card>
    </>
  );
}
