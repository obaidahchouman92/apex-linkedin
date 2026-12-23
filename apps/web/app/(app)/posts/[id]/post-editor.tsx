"use client";

import type { PostVersionView, PostView } from "@apex/shared";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { InlineForm } from "../../../../components/inline-form.tsx";
import { PostPreview, PostText } from "../../../../components/post-text.tsx";
import { Alert, Button, Card, Field, Loading, PageHeader, StatusBadge } from "../../../../components/ui.tsx";
import { api } from "../../../../lib/api.ts";
import { formatLocal } from "../../../../lib/format.ts";
import { useApi } from "../../../../lib/use-api.ts";

type Loaded = { post: PostView; versions: PostVersionView[] };
type Props = { id: string; name: string; timeZone: string };

export function PostEditor({ id, ...props }: Props) {
  const { data, error, reload } = useApi<Loaded>(`posts/${id}`);
  if (error) return <Alert kind="error">{error}</Alert>;
  if (!data) return <Loading label="Loading post" />;
  // A new revision starts the editor again with the saved text.
  return <Editor key={data.post.revision} {...data} {...props} reload={reload} />;
}

function Editor({ post, versions, name, timeZone, reload }: Loaded & Omit<Props, "id"> & { reload: () => void }) {
  const router = useRouter();
  const [body, setBody] = useState(post.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const changed = body !== post.body;
  const locked = post.status === "published";

  /** Returns an error message, or nothing on success. Forms show the message next to their button. */
  async function send(path: string, method: string, payload: object = {}) {
    setBusy(true);
    setError(undefined);
    const result = await api(`posts/${post.id}${path}`, { method, body: payload });
    setBusy(false);
    if (!result.ok) return result.error;
    reload();
  }

  /** For buttons outside a form: shows the message at the top of the page. */
  async function click(path: string, method: string, payload?: object) {
    setError((await send(path, method, payload)) ?? undefined);
  }

  async function remove() {
    if (!window.confirm("Delete this post? This cannot be undone.")) return;
    const result = await api(`posts/${post.id}`, { method: "DELETE" });
    if (result.ok) router.replace("/posts");
    else setError(result.error);
  }

  return (
    <>
      <PageHeader title="Post">
        <StatusBadge status={post.status} provider={post.provider} />
      </PageHeader>
      {error && <Alert kind="error">{error}</Alert>}
      {post.rejectionReason && <Alert kind="info">You rejected this version: {post.rejectionReason}</Alert>}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          <Card title="Write">
            <PostText value={body} onChange={setBody} disabled={locked} />
            {changed && post.status === "scheduled" && (
              <Alert kind="info">Saving this change cancels the approval and the scheduled time.</Alert>
            )}
            {!locked && (
              <div className="flex flex-wrap gap-3">
                <Button
                  busy={busy}
                  disabled={!changed || !body.trim()}
                  onClick={() => void click("", "PUT", { body, revision: post.revision })}
                >
                  Save changes
                </Button>
                <Button variant="danger" disabled={busy} onClick={() => void remove()}>
                  Delete
                </Button>
              </div>
            )}
          </Card>
          <NextStep post={post} timeZone={timeZone} changed={changed} busy={busy} send={send} click={click} />
        </div>
        <div className="flex flex-col gap-6">
          <PostPreview name={name} body={body} />
          {versions.length > 1 && (
            <Card title="Earlier versions" description="Load one, then save it to use it again.">
              <ul className="flex flex-col divide-y divide-line">
                {versions.slice(1).map((version, index) => (
                  <li key={version.id} className="flex items-center justify-between gap-4 py-3">
                    <p className="line-clamp-2 min-w-0 text-sm break-words text-muted">{version.body}</p>
                    <Button variant="secondary" disabled={locked} onClick={() => setBody(version.body)}>
                      Load<span className="sr-only"> version {versions.length - index - 1}</span>
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

type NextStepProps = {
  post: PostView;
  timeZone: string;
  changed: boolean;
  busy: boolean;
  send: (path: string, method: string, payload?: object) => Promise<string | void>;
  click: (path: string, method: string, payload?: object) => Promise<void>;
};

function NextStep({ post, timeZone, changed, busy, send, click }: NextStepProps) {
  const timeField = (
    <Field
      label="Date and time"
      name="localTime"
      type="datetime-local"
      defaultValue={post.scheduledLocal ?? undefined}
      hint={`Your time zone: ${timeZone}. Change it on the calendar page.`}
      required
    />
  );

  if (changed && post.status !== "published") {
    return <Alert kind="info">Save your changes before the next step.</Alert>;
  }
  if (post.status === "draft") {
    return (
      <Card title="Ready?" description="A post needs approval before it can be scheduled.">
        <Button busy={busy} className="self-start" onClick={() => void click("/submit", "POST", { revision: post.revision })}>
          Send for approval
        </Button>
      </Card>
    );
  }
  if (post.status === "pending_approval") {
    return (
      <>
        <Card title="Approve and schedule" description="You approve exactly the text shown here. Any later edit cancels it.">
          <InlineForm
            submit="Approve and schedule"
            onSubmit={({ localTime }) => send("/approve", "POST", { contentHash: post.contentHash, localTime })}
          >
            {timeField}
          </InlineForm>
        </Card>
        <Card title="Reject" description="The post goes back to your drafts.">
          <InlineForm submit="Reject" danger onSubmit={({ reason }) => send("/reject", "POST", { reason })}>
            <Field label="Reason (optional)" name="reason" maxLength={500} />
          </InlineForm>
        </Card>
      </>
    );
  }
  if (post.status === "scheduled" && post.scheduledLocal) {
    return (
      <Card title="Scheduled" description={`${formatLocal(post.scheduledLocal)} (${timeZone})`}>
        <InlineForm submit="Change time" onSubmit={({ localTime }) => send("/reschedule", "POST", { localTime })}>
          {timeField}
        </InlineForm>
        <Button variant="danger" className="self-start" busy={busy} onClick={() => void click("/unschedule", "POST")}>
          Unschedule and cancel approval
        </Button>
      </Card>
    );
  }
  return null;
}
