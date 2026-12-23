"use client";

import { ENGAGEMENT_KINDS, type EngagementView, REPLY_MAX_LENGTH } from "@apex/shared";
import Link from "next/link";
import { useState } from "react";
import { Alert, Button, Field, TextArea } from "../../../components/ui.tsx";
import { api } from "../../../lib/api.ts";

type Action = "generate" | "draft" | "approve" | "reject";

export function ItemCard({ initial }: { initial: EngagementView }) {
  const [item, setItem] = useState(initial);
  const [body, setBody] = useState(initial.draft?.body ?? "");
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState<Action>();
  const [error, setError] = useState<string>();
  const [copied, setCopied] = useState(false);

  const { draft } = item;
  const { label, answer } = ENGAGEMENT_KINDS[item.kind];
  const sent = draft?.status === "sent";
  const changed = body !== (draft?.body ?? "");
  const revision = draft?.revision ?? 0;

  async function run(action: Action, input: object = {}) {
    setBusy(action);
    setError(undefined);
    setCopied(false);
    const method = action === "draft" ? "PUT" : "POST";
    const result = await api<{ item: EngagementView }>(`engagement/${item.id}/${action}`, { method, body: input });
    setBusy(undefined);
    if (!result.ok) return setError(result.error);
    setItem(result.data.item);
    setBody(result.data.item.draft?.body ?? "");
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
    } catch {
      setError("The browser did not allow copying. Select the text and copy it yourself.");
    }
  }

  return (
    <article aria-label={`${label}: ${item.authorName}`} className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-link">
            {label} {item.source === "mock" ? "(Mock)" : "(Pasted)"}
          </p>
          <h2 className="font-heading text-lg break-words">{item.authorName}</h2>
          {item.authorHeadline && <p className="text-sm text-muted">{item.authorHeadline}</p>}
        </div>
        {draft && (
          <span className={`rounded-pill px-3 py-1 text-xs font-medium ${sent ? "bg-success-tint text-success" : "bg-line text-link"}`}>
            {draft.statusLabel}
          </span>
        )}
      </header>
      <p className="text-sm break-words whitespace-pre-wrap">{item.content}</p>
      {item.post && (
        <p className="line-clamp-2 border-l-2 border-line pl-3 text-sm break-words text-muted">
          On your post:{" "}
          <Link href={`/posts/${item.post.id}`} className="text-link underline-offset-2 hover:underline">
            {item.post.body}
          </Link>
        </p>
      )}
      <TextArea
        label={sent ? `Your ${answer.toLowerCase()}` : `${answer} (${body.length} of ${REPLY_MAX_LENGTH} characters)`}
        rows={4}
        value={body}
        maxLength={REPLY_MAX_LENGTH}
        readOnly={sent}
        disabled={!!busy}
        onChange={(event) => setBody(event.target.value)}
      />
      {draft && draft.restricted.length > 0 && !changed && (
        <Alert kind="info">Mentions a restricted topic: {draft.restricted.join(", ")}.</Alert>
      )}
      {!sent && (
        <Field
          label="Instruction for the AI (optional)"
          value={instruction}
          maxLength={1000}
          placeholder="Suggest a call in January"
          onChange={(event) => setInstruction(event.target.value)}
        />
      )}
      {error && <Alert kind="error">{error}</Alert>}
      {copied && <Alert kind="success">Copied.</Alert>}
      <div className="flex flex-wrap gap-3">
        {!sent && (
          <>
            {draft && !changed && (
              <Button busy={busy === "approve"} disabled={!!busy} onClick={() => void run("approve", { contentHash: draft.contentHash })}>
                Approve and send (Mock)
              </Button>
            )}
            {changed && (
              <Button busy={busy === "draft"} disabled={!!busy || !body.trim()} onClick={() => void run("draft", { body, revision })}>
                Save draft
              </Button>
            )}
            <Button variant="secondary" busy={busy === "generate"} disabled={!!busy || changed} onClick={() => void run("generate", { revision, instruction })}>
              {draft ? "Write again with AI" : "Draft with AI"}
            </Button>
          </>
        )}
        {draft && !changed && (
          <Button variant="secondary" disabled={!!busy} onClick={() => void copy()}>
            Copy text
          </Button>
        )}
        {draft && !sent && (
          <Button variant="danger" busy={busy === "reject"} disabled={!!busy} onClick={() => void run("reject")}>
            Discard
          </Button>
        )}
      </div>
    </article>
  );
}
