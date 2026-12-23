"use client";

import { type AiUsageView, MAX_SOURCES, type PostView, type SourceView, type TopicSuggestion } from "@apex/shared";
import Link from "next/link";
import { useState } from "react";
import { Alert, Button, buttonLink, Card, Loading, PageHeader, Select, TextArea } from "../../../components/ui.tsx";
import { api } from "../../../lib/api.ts";
import { useApi } from "../../../lib/use-api.ts";
import { Sources } from "./sources.tsx";

type Draft = { post: PostView; variations: string[]; used: string[] };

export function Create() {
  const usage = useApi<AiUsageView>("ai/usage");
  const sources = useApi<{ sources: SourceView[] }>("sources");
  const [idea, setIdea] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [variations, setVariations] = useState(1);
  const [working, setWorking] = useState<"draft" | "topics">();
  const [error, setError] = useState<string>();
  const [draft, setDraft] = useState<Draft>();
  const [topics, setTopics] = useState<TopicSuggestion[]>();

  // A deleted source must not stay selected.
  const chosen = selected.filter((id) => sources.data?.sources.some((source) => source.id === id));

  async function ask<T>(kind: "draft" | "topics", path: string, body: object, done: (data: T) => void) {
    setWorking(kind);
    setError(undefined);
    const result = await api<T>(path, { body });
    setWorking(undefined);
    usage.reload();
    if (result.ok) done(result.data);
    else setError(result.error);
  }

  return (
    <>
      <PageHeader title="Create with AI">
        {usage.data && (
          <p className="text-sm text-muted">
            AI used today: ${usage.data.usedUsd.toFixed(2)} of ${usage.data.capUsd.toFixed(2)}
          </p>
        )}
      </PageHeader>
      {usage.data && !usage.data.live && <Alert kind="info">Laptop mode: answers are fixed samples. No AI is called.</Alert>}
      {error && <Alert kind="error">{error}</Alert>}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          <Card title="Your idea" description="The AI also uses your brand profile and matching knowledge entries.">
            <TextArea
              label="What is the post about?"
              rows={5}
              maxLength={4000}
              value={idea}
              onChange={(event) => setIdea(event.target.value)}
              hint={chosen.length ? `${chosen.length} of at most ${MAX_SOURCES} sources selected` : "You can also select sources."}
            />
            <Select label="Variations" value={variations} onChange={(event) => setVariations(Number(event.target.value))}>
              <option value={1}>1</option>
              <option value={2}>2</option>
              <option value={3}>3</option>
            </Select>
            <Button
              className="self-start"
              busy={working === "draft"}
              disabled={!!working || (!idea.trim() && chosen.length === 0)}
              onClick={() => void ask<Draft>("draft", "ai/draft", { idea, sourceIds: chosen, variations }, setDraft)}
            >
              Write post
            </Button>
            {working === "draft" && <Loading label="Writing. This can take a minute" />}
          </Card>
          {draft && (
            <Card title="Your draft is ready" description="It waits for your approval. Nothing is published without it.">
              {draft.variations.map((text, index) => (
                <article key={index} className="rounded-[var(--apex-radius-sm)] border border-line p-4">
                  {draft.variations.length > 1 && <h3 className="mb-2 text-sm font-medium">Variation {index + 1}</h3>}
                  <p className="text-sm break-words whitespace-pre-wrap">{text}</p>
                </article>
              ))}
              {draft.used.length > 0 && <p className="text-sm text-muted">Based on: {draft.used.join(", ")}</p>}
              <Link href={`/posts/${draft.post.id}`} className={`${buttonLink} self-start`}>
                Open and choose
              </Link>
            </Card>
          )}
          <Card title="Need a topic?" description="Suggestions based on your brand profile, knowledge base and earlier posts.">
            <Button
              variant="secondary"
              className="self-start"
              busy={working === "topics"}
              disabled={!!working}
              onClick={() => void ask<{ topics: TopicSuggestion[] }>("topics", "ai/topics", {}, (data) => setTopics(data.topics))}
            >
              Suggest topics
            </Button>
            {topics && (
              <ul className="flex flex-col divide-y divide-line">
                {topics.map((topic) => (
                  <li key={topic.title} className="flex flex-col gap-2 py-4">
                    <p className="font-medium">{topic.title}</p>
                    <p className="text-sm">{topic.angle}</p>
                    <p className="text-sm text-muted">{topic.why}</p>
                    <Button
                      variant="secondary"
                      className="self-start"
                      onClick={() => {
                        setIdea(`${topic.title}\n${topic.angle}`);
                        window.scrollTo({ top: 0 });
                      }}
                    >
                      Use<span className="sr-only"> the topic {topic.title}</span>
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <Sources
          sources={sources.data?.sources}
          error={sources.error}
          selected={chosen}
          onSelect={setSelected}
          onChange={() => {
            sources.reload();
            usage.reload();
          }}
        />
      </div>
    </>
  );
}
