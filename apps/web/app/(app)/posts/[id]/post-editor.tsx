"use client";

import type { PostVersionView, PostView, PublicationView } from "@apex/shared";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { InlineForm } from "../../../../components/inline-form.tsx";
import { PostPreview, PostText } from "../../../../components/post-text.tsx";
import { Alert, Button, buttonLink, Card, Field, Loading, PageHeader, StatusBadge } from "../../../../components/ui.tsx";
import { api } from "../../../../lib/api.ts";
import { formatLocal } from "../../../../lib/format.ts";
import { useApi } from "../../../../lib/use-api.ts";
import { AiCard } from "./ai-card.tsx";
import { MediaCard } from "./media-card.tsx";
import { FailedCard, PublicationNote, PublishingCard } from "./publication.tsx";
import { TargetCard } from "./target-card.tsx";
import { otherVersions } from "./versions.ts";

type Loaded = { post: PostView; versions: PostVersionView[]; publication: PublicationView | null; restricted: string[] };

const REFRESH_MS = 10_000;
/** While a post is on its way, the user is waiting for the result. */
const FAST_REFRESH_MS = 3_000;
type Props = { id: string; name: string; timeZone: string };

export function PostEditor({ id, ...props }: Props) {
  const { data, error, reload } = useApi<Loaded>(`posts/${id}`);
  const waiting = data?.post.status === "scheduled";
  const refreshMs = data?.post.publishing === "now" ? FAST_REFRESH_MS : REFRESH_MS;
  // The worker publishes in the background, so look for news while a post is scheduled.
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      if (!document.hidden) reload();
    }, refreshMs);
    return () => clearInterval(timer);
  }, [waiting, refreshMs, reload]);

  if (error && !data) return <Alert kind="error">{error}</Alert>;
  if (!data) return <Loading label="Loading post" />;
  // A new revision starts the editor again with the saved text.
  return <Editor key={data.post.revision} {...data} {...props} reload={reload} />;
}

function Editor({ post, versions, publication, restricted, name, timeZone, reload }: Loaded & Omit<Props, "id"> & { reload: () => void }) {
  const router = useRouter();
  const [body, setBody] = useState(post.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [loaded, setLoaded] = useState<{ body: string }>();
  const writing = useRef<HTMLDivElement>(null);
  const changed = body !== post.body;
  const locked = post.status === "published";
  const others = otherVersions(versions, loaded?.body ?? post.body);

  // The text is far above the list of versions, so take the user there.
  useEffect(() => {
    if (!loaded) return;
    writing.current?.scrollIntoView({ block: "start" });
    writing.current?.querySelector("textarea")?.focus({ preventScroll: true });
  }, [loaded]);

  function load(version: PostVersionView) {
    setBody(version.body);
    setLoaded({ body: version.body });
  }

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
        <StatusBadge post={post} />
      </PageHeader>
      {error && <Alert kind="error">{error}</Alert>}
      {post.rejectionReason && <Alert kind="info">You rejected this version: {post.rejectionReason}</Alert>}
      {restricted.length > 0 && (
        <Alert kind="error">Check this text. It mentions topics that your brand profile restricts: {restricted.join(", ")}.</Alert>
      )}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <div ref={writing} className="flex scroll-mt-6 flex-col gap-6">
          <Card title="Write">
            {changed && loaded?.body === body && (
              <Alert kind="info">This is the version you loaded. Click &ldquo;Save changes&rdquo; to keep it.</Alert>
            )}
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
          {!locked && !changed && <TargetCard post={post} onDone={reload} />}
          <NextStep post={post} publication={publication} timeZone={timeZone} changed={changed} busy={busy} send={send} click={click} />
          {!locked && (
            <>
              <AiCard post={post} changed={changed} onUse={(text) => setBody(text)} body={body} onDone={reload} />
              <MediaCard post={post} changed={changed} onDone={reload} />
            </>
          )}
        </div>
        <div className="flex flex-col gap-6">
          <PostPreview name={name} body={body} media={post.media} />
          {others.length > 0 && (
            <Card title="Other versions" description="AI variations and earlier texts. Load one, then save it.">
              <ul className="flex flex-col divide-y divide-line">
                {others.map((version, index) => (
                  <li key={version.id} className="flex items-center justify-between gap-4 py-3">
                    <p className="line-clamp-2 min-w-0 text-sm break-words text-muted">{version.body}</p>
                    <Button variant="secondary" disabled={locked} onClick={() => load(version)}>
                      Load<span className="sr-only"> version {index + 1}</span>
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
  publication: PublicationView | null;
  timeZone: string;
  changed: boolean;
  busy: boolean;
  send: (path: string, method: string, payload?: object) => Promise<string | void>;
  click: (path: string, method: string, payload?: object) => Promise<void>;
};

function NextStep({ post, publication, timeZone, changed, busy, send, click }: NextStepProps) {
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
        <Card title="Approve and schedule" description="You approve exactly the text and media shown here. Any later change cancels it.">
          {post.provider === "mock" && (
            <Alert kind="info">Mock: this post will be simulated. Nothing is sent to LinkedIn.</Alert>
          )}
          {post.provider === "official" && (
            <Alert kind="info">Real post: this goes to your LinkedIn account, visible to your connections.</Alert>
          )}
          <Button
            variant="secondary"
            className="self-start"
            busy={busy}
            onClick={() => {
              const place = post.provider === "official" ? "on your real LinkedIn account" : "as a simulation";
              if (!window.confirm(`Approve this post and publish it now ${place}?`)) return;
              void click("/approve", "POST", { contentHash: post.contentHash, localTime: null });
            }}
          >
            Approve and publish now
          </Button>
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
  if (post.publishing) {
    return (
      <PublishingCard
        late={post.publishing === "late"}
        provider={post.provider}
        publication={publication}
        busy={busy}
        onCancel={() => void click("/unschedule", "POST")}
      />
    );
  }
  if (post.status === "scheduled" && post.scheduledLocal) {
    return (
      <Card title="Scheduled" description={`${formatLocal(post.scheduledLocal)} (${timeZone})`}>
        <PublicationNote publication={publication} />
        <InlineForm submit="Change time" onSubmit={({ localTime }) => send("/reschedule", "POST", { localTime })}>
          {timeField}
        </InlineForm>
        <Button variant="danger" className="self-start" busy={busy} onClick={() => void click("/unschedule", "POST")}>
          Unschedule and cancel approval
        </Button>
      </Card>
    );
  }
  if (post.status === "failed") {
    return <FailedCard publication={publication} busy={busy} send={send} />;
  }
  return (
    <Card title={post.statusLabel}>
      <p className="text-sm text-muted">
        {post.provider === "mock"
          ? "This was a simulation. Nothing was sent to LinkedIn."
          : "This post is on LinkedIn. To change it, use LinkedIn."}
      </p>
      {publication?.url && (
        <a href={publication.url} target="_blank" rel="noopener noreferrer" className={`${buttonLink} self-start`}>
          View on LinkedIn<span className="sr-only"> (opens in a new tab)</span>
        </a>
      )}
    </Card>
  );
}
