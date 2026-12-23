"use client";

import type { BrandProfile } from "@apex/shared";
import { type FormEvent, useState } from "react";
import { Alert, Button, Card, Loading, PageHeader, TextArea } from "../../../components/ui.tsx";
import { api } from "../../../lib/api.ts";
import { useApi } from "../../../lib/use-api.ts";

type Field = { name: keyof BrandProfile; label: string; hint?: string; list?: boolean };

const SECTIONS: { title: string; description: string; fields: Field[] }[] = [
  {
    title: "About you",
    description: "Who you are and who you want to reach.",
    fields: [
      { name: "biography", label: "Biography" },
      { name: "background", label: "Professional background" },
      { name: "audience", label: "Target audience" },
      { name: "idealCustomer", label: "Ideal customer" },
    ],
  },
  {
    title: "Voice and message",
    description: "How you sound and what you talk about.",
    fields: [
      { name: "tone", label: "Tone of voice", hint: "For example: warm, direct, no jargon." },
      { name: "writingStyle", label: "Writing style" },
      { name: "pillars", label: "Content pillars", list: true },
      { name: "topics", label: "Preferred topics", list: true },
      { name: "coreMessages", label: "Core messages", list: true },
    ],
  },
  {
    title: "Rules for content",
    description: "AI suggestions will follow these.",
    fields: [
      { name: "guidelines", label: "Content guidelines" },
      { name: "preferredWording", label: "Preferred wording" },
      { name: "restrictedTopics", label: "Restricted topics", list: true },
      { name: "callsToAction", label: "Calls to action", list: true },
    ],
  },
];

export default function BrandPage() {
  const { data, error } = useApi<{ profile: BrandProfile | null }>("brand");
  return (
    <>
      <PageHeader title="Brand profile" />
      {error && <Alert kind="error">{error}</Alert>}
      {!data && !error && <Loading label="Loading your profile" />}
      {data && <BrandForm profile={data.profile} />}
    </>
  );
}

function BrandForm({ profile }: { profile: BrandProfile | null }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string }>();

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = Object.fromEntries(
      SECTIONS.flatMap((section) => section.fields).map(({ name, list }) => {
        const text = String(form.get(name) ?? "");
        return [name, list ? text.split("\n").map((line) => line.trim()).filter(Boolean) : text];
      }),
    );
    setBusy(true);
    const response = await api("brand", { method: "PUT", body: values });
    setBusy(false);
    setResult(response.ok ? { ok: true, text: "Your profile was saved." } : { ok: false, text: response.error });
  }

  return (
    <form onSubmit={save} method="post" className="flex flex-col gap-6" onChange={() => setResult(undefined)}>
      {!profile && <Alert kind="info">Fill in what you can. You can add the rest later.</Alert>}
      {SECTIONS.map((section) => (
        <Card key={section.title} title={section.title} description={section.description}>
          {section.fields.map(({ name, label, hint, list }) => {
            const value = profile?.[name];
            const help = list ? "One per line." : hint;
            return (
              <TextArea
                key={name}
                name={name}
                label={label}
                {...(help ? { hint: help } : {})}
                defaultValue={Array.isArray(value) ? value.join("\n") : (value ?? "")}
                maxLength={5000}
              />
            );
          })}
        </Card>
      ))}
      {result && <Alert kind={result.ok ? "success" : "error"}>{result.text}</Alert>}
      <Button type="submit" busy={busy} className="self-start">
        Save profile
      </Button>
    </form>
  );
}
