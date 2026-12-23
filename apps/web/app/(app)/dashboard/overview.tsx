"use client";

import type { PostView } from "@apex/shared";
import Link from "next/link";
import { Alert, buttonLink, Card, Empty, Loading } from "../../../components/ui.tsx";
import { useApi } from "../../../lib/use-api.ts";

type List = { posts: PostView[]; total: number };

export function Overview() {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <StatusCard title="Waiting for your approval" status="pending_approval" empty="Nothing is waiting for you." />
      <StatusCard title="Scheduled" status="scheduled" empty="Nothing is scheduled yet." />
      <Link href="/posts/new" className={`${buttonLink} justify-self-start`}>
        Write a post
      </Link>
    </div>
  );
}

function StatusCard({ title, status, empty }: { title: string; status: string; empty: string }) {
  const { data, error } = useApi<List>(`posts?status=${status}`);
  return (
    <Card title={data ? `${title} (${data.total})` : title}>
      {error && <Alert kind="error">{error}</Alert>}
      {!data && !error && <Loading />}
      {data?.total === 0 && <Empty>{empty}</Empty>}
      <ul className="flex flex-col divide-y divide-line">
        {data?.posts.slice(0, 5).map((post) => (
          <li key={post.id} className="py-2">
            <Link href={`/posts/${post.id}`} className="line-clamp-2 text-sm break-words text-link underline-offset-2 hover:underline">
              {post.body}
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
