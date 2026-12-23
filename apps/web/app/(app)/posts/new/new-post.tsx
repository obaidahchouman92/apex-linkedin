"use client";

import type { PostView } from "@apex/shared";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PostPreview, PostText } from "../../../../components/post-text.tsx";
import { Alert, Button, Card, PageHeader } from "../../../../components/ui.tsx";
import { api } from "../../../../lib/api.ts";

export function NewPost({ name }: { name: string }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function save() {
    setBusy(true);
    const result = await api<{ post: PostView }>("posts", { body: { body } });
    if (result.ok) return router.replace(`/posts/${result.data.post.id}`);
    setBusy(false);
    setError(result.error);
  }

  return (
    <>
      <PageHeader title="New post" />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <Card title="Write">
          <PostText value={body} onChange={setBody} />
          {error && <Alert kind="error">{error}</Alert>}
          <Button busy={busy} disabled={!body.trim()} className="self-start" onClick={() => void save()}>
            Save draft
          </Button>
        </Card>
        <PostPreview name={name} body={body} />
      </div>
    </>
  );
}
