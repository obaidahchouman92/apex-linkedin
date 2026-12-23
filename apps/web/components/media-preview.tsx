"use client";

import type { MediaView } from "@apex/shared";
import { useState } from "react";
import { Button } from "./ui.tsx";

export function MediaPreview({ media }: { media: MediaView }) {
  const [page, setPage] = useState(1);
  const many = media.pages > 1;
  return (
    <figure className="flex flex-col gap-3">
      {/* A plain img, because the file is private and must not go through an image cache. */}
      <img
        src={`/api/media/${media.id}/pages/${page}`}
        alt={`${media.altText || "Attached image"}${many ? `, page ${page} of ${media.pages}` : ""}`}
        className="w-full rounded-[var(--apex-radius-sm)] border border-line"
      />
      {many && (
        <figcaption className="flex items-center justify-between gap-3">
          <Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span role="status" className="text-sm text-muted">
            Page {page} of {media.pages}
          </span>
          <Button variant="secondary" disabled={page === media.pages} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </figcaption>
      )}
    </figure>
  );
}
