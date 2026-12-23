"use client";

import { POST_STATUSES, type PostView, statusLabel } from "@apex/shared";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useDeferredValue, useState } from "react";
import {
  Alert,
  buttonLink,
  Empty,
  Field,
  Loading,
  PageHeader,
  Pager,
  Select,
  StatusBadge,
} from "../../../components/ui.tsx";
import { formatLocal } from "../../../lib/format.ts";
import { useApi } from "../../../lib/use-api.ts";

export default function PostsPage() {
  const [q, setQ] = useState("");
  // Alert emails link here with ?status=failed.
  const linked = useSearchParams().get("status");
  const [status, setStatus] = useState(POST_STATUSES.find((value) => value === linked) ?? "");
  const [offset, setOffset] = useState(0);
  const query = new URLSearchParams({ offset: String(offset), ...(q && { q }), ...(status && { status }) });
  const { data, error } = useApi<{ posts: PostView[]; total: number; pageSize: number }>(
    `posts?${useDeferredValue(query.toString())}`,
  );

  return (
    <>
      <PageHeader title="Posts">
        <Link href="/posts/new" className={buttonLink}>
          New post
        </Link>
      </PageHeader>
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
          label="Status"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setOffset(0);
          }}
        >
          <option value="">All statuses</option>
          {POST_STATUSES.map((value) => (
            <option key={value} value={value}>
              {statusLabel(value, "official")}
            </option>
          ))}
        </Select>
      </div>
      {error && <Alert kind="error">{error}</Alert>}
      {!data && !error && <Loading label="Loading posts" />}
      {data?.posts.length === 0 && (
        <Empty>{q || status ? "No posts match your search." : "No posts yet. Write your first one."}</Empty>
      )}
      <ul className="flex flex-col gap-3">
        {data?.posts.map((post) => (
          <li key={post.id}>
            <Link
              href={`/posts/${post.id}`}
              className="flex flex-col gap-3 rounded-card border border-line bg-surface p-5 hover:border-link focus-visible:outline-2 focus-visible:outline-link"
            >
              <span className="flex flex-wrap items-center gap-3 text-sm text-muted">
                <StatusBadge status={post.status} provider={post.provider} />
                {post.scheduledLocal && formatLocal(post.scheduledLocal)}
              </span>
              <span className="line-clamp-3 break-words whitespace-pre-wrap">{post.body}</span>
            </Link>
          </li>
        ))}
      </ul>
      {data && <Pager offset={offset} pageSize={data.pageSize} total={data.total} onChange={setOffset} />}
    </>
  );
}
