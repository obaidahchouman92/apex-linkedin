"use client";

import type { LinkedInView, PostProvider, PostView } from "@apex/shared";
import Link from "next/link";
import { useState } from "react";
import { Alert, Button, Card, Loading } from "../../../../components/ui.tsx";
import { api } from "../../../../lib/api.ts";
import { useApi } from "../../../../lib/use-api.ts";

type Props = { post: PostView; onDone: () => void };

/** Chooses between a simulated post and a real one. The server checks everything again. */
export function TargetCard({ post, onDone }: Props) {
  const { data, error: loadError } = useApi<LinkedInView>("linkedin");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function choose(provider: PostProvider) {
    setBusy(true);
    setError(undefined);
    const result = await api(`posts/${post.id}/target`, { body: { revision: post.revision, provider } });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    onDone();
  }

  // Without real publishing there is nothing to choose.
  if (data && !data.publishing && post.provider === "mock") return null;
  const connected = data?.connection && data.connection.status !== "expired";
  const real = post.provider === "official";
  return (
    <Card title="Where it goes" description="Changing this cancels the approval.">
      {loadError && !data && <Alert kind="error">{loadError}</Alert>}
      {!data && !loadError && <Loading />}
      {error && <Alert kind="error">{error}</Alert>}
      {data && (
        <>
          <p className="text-sm">
            {real ? `LinkedIn${data.connection ? `, as ${data.connection.name}` : ""}. Visible to your connections only.` : "Simulation. Nothing is sent to LinkedIn."}
          </p>
          {!connected && (
            <Alert kind="info">
              <Link href="/linkedin" className="underline underline-offset-2">
                Connect your LinkedIn account
              </Link>{" "}
              to publish this post for real.
            </Alert>
          )}
          {real ? (
            <Button variant="secondary" className="self-start" busy={busy} onClick={() => void choose("mock")}>
              Only simulate this post
            </Button>
          ) : (
            connected && (
              <Button variant="secondary" className="self-start" busy={busy} onClick={() => void choose("official")}>
                Publish on LinkedIn
              </Button>
            )
          )}
        </>
      )}
    </Card>
  );
}
