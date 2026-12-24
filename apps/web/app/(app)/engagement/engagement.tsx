"use client";

import { ENGAGEMENT_KINDS, type EngagementView } from "@apex/shared";
import { useState } from "react";
import { InlineForm } from "../../../components/inline-form.tsx";
import { Alert, Button, Card, Empty, Field, Loading, PageHeader, Pager, Select, TextArea } from "../../../components/ui.tsx";
import { api } from "../../../lib/api.ts";
import { useApi } from "../../../lib/use-api.ts";
import { ItemCard } from "./item-card.tsx";

type List = { items: EngagementView[]; total: number; pageSize: number };

export function Engagement() {
  const [kind, setKind] = useState("");
  const [offset, setOffset] = useState(0);
  const [pasting, setPasting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "error" | "success"; text: string }>();
  const query = new URLSearchParams({ offset: String(offset), ...(kind && { kind }) });
  const { data, error, reload } = useApi<List>(`engagement?${query}`);

  function show(nextKind: string) {
    setKind(nextKind);
    setOffset(0);
  }

  async function loadSamples() {
    setBusy(true);
    const result = await api<{ added: number }>("engagement/load", { method: "POST" });
    setBusy(false);
    if (!result.ok) return setNotice({ kind: "error", text: result.error });
    const { added } = result.data;
    setNotice({ kind: "success", text: added ? `${added} new sample items.` : "There is nothing new." });
    reload();
  }

  return (
    <>
      <PageHeader title="Engagement">
        <div className="flex flex-wrap gap-3">
          <Button busy={busy} onClick={() => void loadSamples()}>
            Load sample activity
          </Button>
          <Button variant="secondary" aria-expanded={pasting} onClick={() => setPasting(!pasting)}>
            {pasting ? "Close" : "Paste a post"}
          </Button>
        </div>
      </PageHeader>
      <Alert kind="info">
        <strong>Mock:</strong> LinkedIn does not open comments and messages to this app, so the activity is sample data and
        nothing is sent. The AI drafts are real. Use &ldquo;Copy text&rdquo; to post an answer yourself.
      </Alert>
      {pasting && (
        <Card title="Paste a post" description="Copy the text of a post from LinkedIn to draft a comment on it.">
          <InlineForm
            submit="Add post"
            onSubmit={async (values) => {
              const result = await api("engagement/pasted", { body: values });
              if (!result.ok) return result.error;
              setPasting(false);
              show("external_post");
              reload();
            }}
          >
            <Field label="Author" name="authorName" maxLength={200} required />
            <TextArea label="Text of the post" name="content" rows={6} maxLength={5000} required />
          </InlineForm>
        </Card>
      )}
      <div className="sm:max-w-xs">
        <Select label="Show" value={kind} onChange={(event) => show(event.target.value)}>
          <option value="">Everything</option>
          {Object.entries(ENGAGEMENT_KINDS).map(([value, { label }]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      {notice && <Alert kind={notice.kind}>{notice.text}</Alert>}
      {error && <Alert kind="error">{error}</Alert>}
      {!data && !error && <Loading label="Loading activity" />}
      {data?.items.length === 0 && (
        <Empty>
          {kind === "comment"
            ? "No comments yet. Sample comments appear only on simulated posts. Simulate a post, then load sample activity."
            : "Nothing here yet. Load sample activity to try it."}
        </Empty>
      )}
      <ul className="flex flex-col gap-4">
        {data?.items.map((item) => (
          <li key={item.id}>
            <ItemCard initial={item} />
          </li>
        ))}
      </ul>
      {data && <Pager offset={offset} pageSize={data.pageSize} total={data.total} onChange={setOffset} />}
    </>
  );
}
