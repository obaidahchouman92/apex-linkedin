"use client";

import type { PostView } from "@apex/shared";
import { useState } from "react";
import { InlineForm } from "../../../../components/inline-form.tsx";
import { Alert, Button, Card, Loading, TextArea } from "../../../../components/ui.tsx";
import { api } from "../../../../lib/api.ts";

type Kind = "hooks" | "calls_to_action";
type Props = { post: PostView; body: string; changed: boolean; onUse: (text: string) => void; onDone: () => void };

export function AiCard({ post, body, changed, onUse, onDone }: Props) {
  const [loading, setLoading] = useState<Kind>();
  const [result, setResult] = useState<{ kind: Kind; items: string[] }>();
  const [error, setError] = useState<string>();

  async function suggest(kind: Kind) {
    setLoading(kind);
    setError(undefined);
    const answer = await api<{ suggestions: string[] }>(`posts/${post.id}/suggestions`, { body: { kind } });
    setLoading(undefined);
    if (answer.ok) setResult({ kind, items: answer.data.suggestions });
    else setError(answer.error);
  }

  /** A hook goes to the top and a call to action to the end. Nothing is saved until the user saves. */
  const use = (text: string) => onUse(result?.kind === "hooks" ? `${text}\n\n${body}` : `${body}\n\n${text}`);

  if (changed) return null;
  return (
    <Card title="Improve with AI" description="A new version cancels any approval. Earlier texts stay under Other versions.">
      <InlineForm
        submit="Rewrite"
        onSubmit={async ({ instruction }) => {
          const answer = await api(`posts/${post.id}/rewrite`, { body: { revision: post.revision, instruction } });
          if (!answer.ok) return answer.error;
          onDone();
        }}
      >
        <TextArea label="What should change? (optional)" name="instruction" rows={2} maxLength={1000} placeholder="Shorter, with a question at the end" />
      </InlineForm>
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" disabled={!!loading} onClick={() => void suggest("hooks")}>
          Suggest hooks
        </Button>
        <Button variant="secondary" disabled={!!loading} onClick={() => void suggest("calls_to_action")}>
          Suggest calls to action
        </Button>
      </div>
      {error && <Alert kind="error">{error}</Alert>}
      {loading && <Loading label="Thinking" />}
      {result && !loading && (
        <ul className="flex flex-col divide-y divide-line">
          {result.items.map((item) => (
            <li key={item} className="flex items-center justify-between gap-4 py-3">
              <p className="min-w-0 text-sm break-words">{item}</p>
              <Button variant="secondary" onClick={() => use(item)}>
                Add<span className="sr-only"> this suggestion: {item}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
