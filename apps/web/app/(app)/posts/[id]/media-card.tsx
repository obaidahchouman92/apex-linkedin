"use client";

import { ALT_TEXT_MAX_LENGTH, type CarouselSpec, type DesignSpec, type InfographicSpec, type PostView } from "@apex/shared";
import { useState } from "react";
import { InlineForm } from "../../../../components/inline-form.tsx";
import { Alert, Button, buttonLink, Card, Field, Loading, TextArea } from "../../../../components/ui.tsx";
import { api, type ApiResult } from "../../../../lib/api.ts";

const DESCRIBE_LABEL = "Describe it for people who cannot see it";

type Props = { post: PostView; changed: boolean; onDone: () => void };

export function MediaCard({ post, changed, onDone }: Props) {
  const [working, setWorking] = useState<string>();
  const [error, setError] = useState<string>();
  const { media, revision } = post;
  const path = `posts/${post.id}/media`;

  async function run(label: string, call: () => Promise<ApiResult<unknown>>) {
    setWorking(label);
    setError(undefined);
    const result = await call();
    setWorking(undefined);
    if (!result.ok) return setError(result.error);
    onDone();
  }
  const generate = (label: string, body: object) => run(label, () => api(`${path}/generate`, { body: { revision, ...body } }));

  if (changed) return null;
  return (
    <Card title="Image or carousel" description="A post can have one. Any change cancels the approval.">
      {error && <Alert kind="error">{error}</Alert>}
      {working ? (
        <Loading label={working} />
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => void generate("Creating an infographic", { kind: "infographic" })}>
              Create infographic
            </Button>
            <Button variant="secondary" onClick={() => void generate("Creating a carousel", { kind: "carousel" })}>
              Create carousel
            </Button>
          </div>
          <form
            method="post"
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              const prompt = String(new FormData(event.currentTarget).get("prompt"));
              void generate("Creating an image. This can take a minute", { kind: "image", prompt });
            }}
          >
            <Field label="Describe an image (optional)" name="prompt" maxLength={1000} hint="Without a description, the image follows the post text." />
            <Button type="submit" variant="secondary" className="self-start">
              Create image
            </Button>
          </form>
          <form
            method="post"
            className="flex flex-col gap-3 border-t border-line pt-4"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData();
              const values = new FormData(event.currentTarget);
              form.set("revision", String(revision));
              form.set("altText", String(values.get("altText")));
              // The file goes last, so the server has read the other fields when it arrives.
              form.set("file", values.get("file") as File);
              void run("Uploading", () => api(`${path}/upload`, { form }));
            }}
          >
            <Field label="Upload a PNG or JPEG" name="file" type="file" accept="image/png,image/jpeg" required className="py-2" />
            <Field label={DESCRIBE_LABEL} name="altText" maxLength={ALT_TEXT_MAX_LENGTH} />
            <Button type="submit" variant="secondary" className="self-start">
              Upload
            </Button>
          </form>
          {media && (
            <div className="flex flex-wrap gap-3 border-t border-line pt-4">
              <a href={`/api/media/${media.id}/file`} download className={buttonLink}>
                Download
              </a>
              <Button variant="danger" onClick={() => void run("Removing", () => api(`${path}/remove`, { body: { revision } }))}>
                Remove
              </Button>
            </div>
          )}
        </>
      )}
      {media?.kind === "image" && !working && (
        <fieldset className="border-t border-line pt-4">
          <legend className="sr-only">The image on this post</legend>
          <p aria-hidden="true" className="mb-3 text-sm text-muted">The image on this post</p>
          <InlineForm
            key={media.id}
            submit="Save description"
            onSubmit={async (values) => {
              const result = await api(`${path}/description`, { method: "PUT", body: { revision, altText: values.altText ?? "" } });
              if (!result.ok) return result.error;
              onDone();
            }}
          >
            <Field
              label={DESCRIBE_LABEL}
              name="altText"
              defaultValue={media.altText}
              maxLength={ALT_TEXT_MAX_LENGTH}
              hint={
                media.altText
                  ? "LinkedIn gets this text with the image. Check that it is right."
                  : "This image has no description yet. LinkedIn gets this text with the image."
              }
            />
          </InlineForm>
        </fieldset>
      )}
      {media?.spec && !working && (
        <details className="border-t border-line pt-4">
          <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">Correct the text in the {media.kind}</summary>
          <DesignForm
            key={media.id}
            spec={media.spec}
            onSave={async (spec) => {
              const result = await api(`${path}/design`, { method: "PUT", body: { revision, spec } });
              if (!result.ok) return result.error;
              onDone();
            }}
          />
        </details>
      )}
    </Card>
  );
}

function DesignForm({ spec, onSave }: { spec: DesignSpec; onSave: (spec: DesignSpec) => Promise<string | void> }) {
  const read = (values: Record<string, string>, name: string) => (values[name] ?? "").trim();
  return (
    <InlineForm
      submit="Draw again"
      onSubmit={(values) => {
        const common = { title: read(values, "title"), subtitle: read(values, "subtitle") };
        if (spec.kind === "infographic") {
          const points: InfographicSpec["points"] = spec.points.map((_, i) => ({
            value: read(values, `value${i}`), heading: read(values, `heading${i}`), text: read(values, `text${i}`),
          }));
          return onSave({ kind: spec.kind, ...common, points });
        }
        const slides: CarouselSpec["slides"] = spec.slides.map((_, i) => ({ heading: read(values, `heading${i}`), text: read(values, `text${i}`) }));
        return onSave({ kind: spec.kind, ...common, slides, closing: read(values, "closing") });
      }}
    >
      <Field label="Title" name="title" defaultValue={spec.title} maxLength={spec.kind === "infographic" ? 70 : 80} required />
      <Field label="Subtitle" name="subtitle" defaultValue={spec.subtitle} maxLength={spec.kind === "infographic" ? 110 : 140} />
      {spec.kind === "infographic"
        ? spec.points.map((point, i) => (
            <fieldset key={i} className="flex flex-col gap-3 border-l-2 border-line pl-4">
              <legend className="text-sm text-muted">Point {i + 1}</legend>
              <Field label="Large value" name={`value${i}`} defaultValue={point.value} maxLength={12} />
              <Field label="Heading" name={`heading${i}`} defaultValue={point.heading} maxLength={40} required />
              <Field label="Text" name={`text${i}`} defaultValue={point.text} maxLength={100} />
            </fieldset>
          ))
        : spec.slides.map((slide, i) => (
            <fieldset key={i} className="flex flex-col gap-3 border-l-2 border-line pl-4">
              <legend className="text-sm text-muted">Slide {i + 1}</legend>
              <Field label="Heading" name={`heading${i}`} defaultValue={slide.heading} maxLength={70} required />
              <TextArea label="Text" name={`text${i}`} defaultValue={slide.text} maxLength={260} rows={3} />
            </fieldset>
          ))}
      {spec.kind === "carousel" && <Field label="Last page" name="closing" defaultValue={spec.closing} maxLength={140} />}
    </InlineForm>
  );
}
