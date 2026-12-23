"use client";

import { MAX_SOURCES, MAX_UPLOAD_BYTES, SOURCE_MAX_LENGTH, SOURCE_TYPES, type SourceView } from "@apex/shared";
import { useState } from "react";
import { InlineForm } from "../../../components/inline-form.tsx";
import { Alert, Button, Card, Empty, Field, Loading, TextArea } from "../../../components/ui.tsx";
import { api } from "../../../lib/api.ts";
import { Recorder } from "./recorder.tsx";

type Props = {
  sources: SourceView[] | undefined;
  error: string | undefined;
  selected: string[];
  onSelect: (ids: string[]) => void;
  onChange: () => void;
};

export function Sources({ sources, error, selected, onSelect, onChange }: Props) {
  const [editing, setEditing] = useState<string>();
  const [problem, setProblem] = useState<string>();

  async function upload(file: File): Promise<string | void> {
    if (file.size > MAX_UPLOAD_BYTES) return "This file is too large. The limit is 10 MB.";
    const form = new FormData();
    form.set("file", file);
    const result = await api<{ source: SourceView }>("sources/file", { form });
    if (!result.ok) return result.error;
    added(result.data.source);
  }
  function added(source: SourceView) {
    onChange();
    // A new source is what the user wants to use next.
    if (selected.length < MAX_SOURCES) onSelect([...selected, source.id]);
  }
  async function remove(source: SourceView) {
    if (!window.confirm(`Delete "${source.title}"?`)) return;
    const result = await api(`sources/${source.id}`, { method: "DELETE" });
    setProblem(result.ok ? undefined : result.error);
    if (result.ok) onChange();
  }

  return (
    <Card title="Sources" description="Text the AI may use. We keep the text only, not the original file or recording.">
      <div className="flex flex-col divide-y divide-line">
        <Section title="Record your voice">
          <Recorder onRecorded={upload} />
        </Section>
        <Section title="Add a link">
          <InlineForm
            submit="Read page"
            onSubmit={async ({ url }) => {
              const result = await api<{ source: SourceView }>("sources/link", { body: { url } });
              if (!result.ok) return result.error;
              added(result.data.source);
            }}
          >
            <Field label="Address of an article or website" name="url" type="url" placeholder="https://" maxLength={2000} required />
          </InlineForm>
        </Section>
        <Section title="Upload a document or recording">
          <FileForm onUpload={upload} />
        </Section>
        <Section title="Write a note">
          <InlineForm
            submit="Save note"
            onSubmit={async ({ title, content }) => {
              const result = await api<{ source: SourceView }>("sources", { body: { title, content } });
              if (!result.ok) return result.error;
              added(result.data.source);
            }}
          >
            <Field label="Title" name="title" maxLength={200} required />
            <TextArea label="Text" name="content" maxLength={SOURCE_MAX_LENGTH} required />
          </InlineForm>
        </Section>
      </div>
      {(error || problem) && <Alert kind="error">{problem ?? error}</Alert>}
      {!sources && !error && <Loading label="Loading sources" />}
      {sources?.length === 0 && <Empty>No sources yet. You can also write from your idea alone.</Empty>}
      <ul className="flex flex-col gap-3">
        {sources?.map((source) => {
          const checked = selected.includes(source.id);
          return (
            <li key={source.id} className="flex flex-col gap-3 rounded-[var(--apex-radius-sm)] border border-line p-4">
              <label className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  className="size-5 shrink-0"
                  checked={checked}
                  disabled={!checked && selected.length >= MAX_SOURCES}
                  onChange={() => onSelect(checked ? selected.filter((id) => id !== source.id) : [...selected, source.id])}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium break-words">{source.title}</span>
                  <span className="text-sm text-muted">{SOURCE_TYPES[source.type]}</span>
                </span>
              </label>
              {editing === source.id ? (
                <InlineForm
                  submit="Save"
                  onSubmit={async ({ title, content }) => {
                    const result = await api(`sources/${source.id}`, { method: "PUT", body: { title, content } });
                    if (!result.ok) return result.error;
                    setEditing(undefined);
                    onChange();
                  }}
                >
                  <Field label="Title" name="title" defaultValue={source.title} maxLength={200} required />
                  <TextArea label="Text" name="content" rows={10} defaultValue={source.content} maxLength={SOURCE_MAX_LENGTH} required />
                </InlineForm>
              ) : (
                <p className="line-clamp-3 text-sm break-words text-muted">{source.content}</p>
              )}
              <div className="flex gap-3">
                <Button variant="secondary" onClick={() => setEditing(editing === source.id ? undefined : source.id)}>
                  {editing === source.id ? "Cancel" : "Read or edit"}
                  <span className="sr-only"> {source.title}</span>
                </Button>
                <Button variant="danger" onClick={() => void remove(source)}>
                  Delete<span className="sr-only"> {source.title}</span>
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="py-1">
      <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">{title}</summary>
      <div className="pt-2 pb-4">{children}</div>
    </details>
  );
}

function FileForm({ onUpload }: { onUpload: (file: File) => Promise<string | void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  return (
    <form
      method="post"
      className="flex flex-col gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        setBusy(true);
        const message = await onUpload(new FormData(form).get("file") as File);
        setBusy(false);
        setError(message ?? undefined);
        if (!message) form.reset();
      }}
    >
      <Field
        label="File"
        name="file"
        type="file"
        accept=".pdf,.docx,.txt,.md,audio/*"
        hint="PDF, DOCX, TXT, MD or audio, up to 10 MB."
        required
      />
      {error && <Alert kind="error">{error}</Alert>}
      <Button type="submit" busy={busy} className="self-start">
        Upload
      </Button>
    </form>
  );
}
