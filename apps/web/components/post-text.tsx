"use client";

import { type MediaView, POST_MAX_LENGTH } from "@apex/shared";
import { MediaPreview } from "./media-preview.tsx";
import { Card, TextArea } from "./ui.tsx";

export function PostText({ value, onChange, disabled }: { value: string; onChange: (text: string) => void; disabled?: boolean }) {
  return (
    <TextArea
      label="Post text"
      rows={12}
      value={value}
      disabled={disabled}
      maxLength={POST_MAX_LENGTH}
      hint={`${value.length} of ${POST_MAX_LENGTH} characters`}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

/** Shown as plain text, so nothing in a post can run as code. */
export function PostPreview({ name, body, media }: { name: string; body: string; media?: MediaView | null }) {
  return (
    <Card title="Preview" description="An approximation of the LinkedIn feed.">
      <article className="flex flex-col gap-3 rounded-[var(--apex-radius-sm)] border border-line p-4">
        <div className="flex items-center gap-3">
          <span aria-hidden className="grid size-11 place-items-center rounded-full bg-line font-medium">
            {name.slice(0, 1).toUpperCase()}
          </span>
          <p className="font-medium">{name}</p>
        </div>
        <p className="text-sm break-words whitespace-pre-wrap">{body || "Your text appears here."}</p>
        {media && <MediaPreview key={media.id} media={media} />}
      </article>
    </Card>
  );
}
