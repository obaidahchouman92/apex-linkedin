"use client";

import { KNOWLEDGE_TYPES, type KnowledgeView } from "@apex/shared";
import { useDeferredValue, useState } from "react";
import { InlineForm } from "../../../components/inline-form.tsx";
import {
  Alert,
  Button,
  Card,
  Empty,
  Field,
  Loading,
  PageHeader,
  Pager,
  Select,
  TextArea,
} from "../../../components/ui.tsx";
import { api } from "../../../lib/api.ts";
import { useApi } from "../../../lib/use-api.ts";

type List = { entries: KnowledgeView[]; total: number; pageSize: number };

export default function KnowledgePage() {
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState<KnowledgeView | "new">();
  const [error, setError] = useState<string>();
  const query = new URLSearchParams({ offset: String(offset), ...(q && { q }), ...(type && { type }) });
  const list = useApi<List>(`knowledge?${useDeferredValue(query.toString())}`);

  async function remove(entry: KnowledgeView) {
    if (!window.confirm(`Delete "${entry.title}"? This cannot be undone.`)) return;
    const result = await api(`knowledge/${entry.id}`, { method: "DELETE" });
    setError(result.ok ? undefined : result.error);
    list.reload();
  }

  return (
    <>
      <PageHeader title="Knowledge base">
        <Button onClick={() => setEditing("new")}>Add entry</Button>
      </PageHeader>
      {editing && (
        <Card title={editing === "new" ? "New entry" : "Edit entry"}>
          <EntryForm
            key={editing === "new" ? "new" : editing.id}
            entry={editing === "new" ? undefined : editing}
            onDone={() => {
              setEditing(undefined);
              list.reload();
            }}
          />
          <Button variant="secondary" className="self-start" onClick={() => setEditing(undefined)}>
            Cancel
          </Button>
        </Card>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Search"
          type="search"
          value={q}
          maxLength={200}
          onChange={(event) => {
            setQ(event.target.value);
            setOffset(0);
          }}
        />
        <Select
          label="Type"
          value={type}
          onChange={(event) => {
            setType(event.target.value);
            setOffset(0);
          }}
        >
          <option value="">All types</option>
          {Object.entries(KNOWLEDGE_TYPES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      {(error ?? list.error) && <Alert kind="error">{error ?? list.error}</Alert>}
      {!list.data && !list.error && <Loading label="Loading entries" />}
      {list.data?.entries.length === 0 && (
        <Empty>
          {q || type ? "Nothing matches your search." : "Nothing here yet. Add stories, results and past posts for the AI to use."}
        </Empty>
      )}
      <ul className="flex flex-col gap-4">
        {list.data?.entries.map((entry) => (
          <li key={entry.id} className="flex flex-col gap-3 rounded-card border border-line bg-surface p-5">
            <div>
              <p className="text-xs font-medium text-link">{KNOWLEDGE_TYPES[entry.type]}</p>
              <h2 className="font-heading text-lg break-words">{entry.title}</h2>
            </div>
            <p className="line-clamp-4 text-sm break-words whitespace-pre-wrap text-muted">{entry.content}</p>
            <div className="flex gap-3">
              <Button variant="secondary" onClick={() => setEditing(entry)}>
                Edit<span className="sr-only"> {entry.title}</span>
              </Button>
              <Button variant="danger" onClick={() => void remove(entry)}>
                Delete<span className="sr-only"> {entry.title}</span>
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {list.data && <Pager offset={offset} pageSize={list.data.pageSize} total={list.data.total} onChange={setOffset} />}
    </>
  );
}

function EntryForm({ entry, onDone }: { entry: KnowledgeView | undefined; onDone: () => void }) {
  return (
    <InlineForm
      submit="Save entry"
      onSubmit={async (values) => {
        const result = await api(entry ? `knowledge/${entry.id}` : "knowledge", {
          method: entry ? "PUT" : "POST",
          body: values,
        });
        if (!result.ok) return result.error;
        onDone();
      }}
    >
      <Select label="Type" name="type" defaultValue={entry?.type ?? "story"}>
        {Object.entries(KNOWLEDGE_TYPES).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </Select>
      <Field label="Title" name="title" defaultValue={entry?.title} maxLength={200} required />
      <TextArea label="Content" name="content" rows={8} defaultValue={entry?.content} maxLength={20_000} required />
    </InlineForm>
  );
}
