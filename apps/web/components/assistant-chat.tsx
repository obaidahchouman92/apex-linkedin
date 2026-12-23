"use client";

import { type AssistantMessageView, type ConversationView, QUESTION_MAX_LENGTH } from "@apex/shared";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { api } from "../lib/api.ts";
import { useApi } from "../lib/use-api.ts";
import { Alert, Button, Loading, Select, TextArea } from "./ui.tsx";

const EXAMPLES = [
  "What should I post about next week?",
  "Which posts performed best?",
  "Why did my last scheduled post fail?",
  "Have I already published content about this topic?",
];
type Answer = { conversationId: string; messages: AssistantMessageView[] };

/** Fills its parent, so the side panel and the full page can share it. */
export function AssistantChat() {
  const list = useApi<{ conversations: ConversationView[] }>("assistant/conversations");
  const [id, setId] = useState("");
  const [messages, setMessages] = useState<AssistantMessageView[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState<"open" | "ask">();
  const [error, setError] = useState<string>();
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Newer browsers return a promise here, and React would try to run it as a cleanup function.
    if (messages.length > 0) void end.current?.scrollIntoView({ block: "nearest" });
  }, [messages, busy]);

  async function open(nextId: string) {
    setId(nextId);
    setMessages([]);
    setError(undefined);
    if (!nextId) return;
    setBusy("open");
    const result = await api<{ messages: AssistantMessageView[] }>(`assistant/conversations/${nextId}`);
    setBusy(undefined);
    if (result.ok) setMessages(result.data.messages);
    else setError(result.error);
  }

  async function ask(text: string) {
    if (!text.trim() || busy) return;
    setBusy("ask");
    setError(undefined);
    const result = await api<Answer>("assistant/ask", { body: { question: text, conversationId: id || null } });
    setBusy(undefined);
    if (!result.ok) return setError(result.error);
    setId(result.data.conversationId);
    setMessages((old) => [...old, ...result.data.messages]);
    setQuestion("");
    list.reload();
  }

  async function remove() {
    if (!window.confirm("Delete this conversation? This cannot be undone.")) return;
    const result = await api(`assistant/conversations/${id}`, { method: "DELETE" });
    if (!result.ok) return setError(result.error);
    void open("");
    list.reload();
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <Select label="Conversation" className="w-full" value={id} disabled={!!busy} onChange={(event) => void open(event.target.value)}>
            <option value="">New conversation</option>
            {list.data?.conversations.map((conversation) => (
              <option key={conversation.id} value={conversation.id}>
                {conversation.title}
              </option>
            ))}
          </Select>
        </div>
        {id && (
          <Button variant="danger" disabled={!!busy} onClick={() => void remove()}>
            Delete
          </Button>
        )}
      </div>
      <div role="log" aria-label="Messages" tabIndex={0} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
        {messages.length === 0 && !busy && (
          <div className="flex flex-col items-start gap-2">
            <p className="text-sm text-muted">Ask about your brand, posts, schedule, results or how to use this app. The assistant can read your data but cannot change or publish anything.</p>
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => setQuestion(example)}
                className="min-h-11 rounded-[var(--apex-radius-sm)] border border-line px-3 py-2 text-left text-sm text-link hover:bg-tint focus-visible:outline-2 focus-visible:outline-link"
              >
                {example}
              </button>
            ))}
          </div>
        )}
        {messages.map((message) => (
          <div key={message.id} className={message.role === "user" ? "max-w-[85%] self-end rounded-[var(--apex-radius-sm)] bg-line px-4 py-3" : "max-w-prose"}>
            <p className="sr-only">{message.role === "user" ? "You" : "Assistant"}</p>
            {/* Plain text, so nothing in an answer can run as code. */}
            <p className="text-sm break-words whitespace-pre-wrap">{message.content}</p>
            {message.sources.length > 0 && <p className="mt-2 text-xs text-muted">Looked at: {message.sources.join(", ")}</p>}
          </div>
        ))}
        {busy && <Loading label={busy === "ask" ? "Looking at your data" : "Loading messages"} />}
        <div ref={end} />
      </div>
      {(error ?? list.error) && <Alert kind="error">{error ?? list.error}</Alert>}
      <form
        className="flex flex-col gap-3"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void ask(question);
        }}
      >
        <TextArea
          label="Your question"
          rows={2}
          value={question}
          maxLength={QUESTION_MAX_LENGTH}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void ask(question);
          }}
        />
        <Button type="submit" busy={busy === "ask"} disabled={!question.trim() || !!busy} className="self-end">
          Ask
        </Button>
      </form>
    </div>
  );
}
