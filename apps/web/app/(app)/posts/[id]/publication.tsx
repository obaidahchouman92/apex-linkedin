"use client";

import type { PublicationView } from "@apex/shared";
import { useState } from "react";
import { Alert, Button, Card } from "../../../../components/ui.tsx";
import { formatLocal } from "../../../../lib/format.ts";

/** Explains what is happening with a scheduled post. */
export function PublicationNote({ publication }: { publication: PublicationView | null }) {
  if (publication?.state === "sending") return <Alert kind="info">Publishing now…</Alert>;
  if (publication?.state === "pending" && publication.error) {
    return (
      <Alert kind="info">
        {publication.error} Attempt {publication.attempts} did not work.
        {publication.nextAttemptLocal && ` We will try again around ${formatLocal(publication.nextAttemptLocal)}.`}
      </Alert>
    );
  }
  return <p className="text-sm text-muted">Posts go out within about 30 seconds of their time. This page updates by itself.</p>;
}

type FailedProps = {
  publication: PublicationView | null;
  busy: boolean;
  send: (path: string, method: string, payload?: object) => Promise<string | void>;
};

export function FailedCard({ publication, busy, send }: FailedProps) {
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string>();
  const click = async (path: string, payload?: object) => setError((await send(path, "POST", payload)) ?? undefined);

  if (publication?.state === "unknown") {
    return (
      <Card title="Check LinkedIn first">
        <Alert kind="error">
          {publication.error} The post may or may not be on LinkedIn, so we did not send it again. Look at your LinkedIn
          profile before you decide.
        </Alert>
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="size-5" checked={checked} onChange={(event) => setChecked(event.target.checked)} />
          I checked LinkedIn.
        </label>
        {error && <Alert kind="error">{error}</Alert>}
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            disabled={!checked}
            busy={busy}
            onClick={() => void click("/resolve", { checkedLinkedIn: true, onLinkedIn: true })}
          >
            The post is there
          </Button>
          <Button
            variant="secondary"
            disabled={!checked}
            busy={busy}
            onClick={() => void click("/resolve", { checkedLinkedIn: true, onLinkedIn: false })}
          >
            The post is not there
          </Button>
        </div>
      </Card>
    );
  }
  return (
    <Card title="Publishing failed">
      <Alert kind="error">{publication?.error ?? "This post could not be published."}</Alert>
      <p className="text-sm text-muted">Try again with the same text, or edit the post and approve it again.</p>
      {error && <Alert kind="error">{error}</Alert>}
      <Button busy={busy} className="self-start" onClick={() => void click("/retry")}>
        Try again
      </Button>
    </Card>
  );
}
