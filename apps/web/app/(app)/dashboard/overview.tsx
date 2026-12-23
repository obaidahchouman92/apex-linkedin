"use client";

import type { LinkedInView, PostView } from "@apex/shared";
import Link from "next/link";
import { Alert, buttonLink, Card, Empty, Loading } from "../../../components/ui.tsx";
import { useApi } from "../../../lib/use-api.ts";

type List = { posts: PostView[]; total: number };

export function Overview() {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <ConnectionWarning />
      <StatusCard title="Waiting for your approval" status="pending_approval" empty="Nothing is waiting for you." />
      <StatusCard title="Scheduled" status="scheduled" empty="Nothing is scheduled yet." />
      <Link href="/posts/new" className={`${buttonLink} justify-self-start`}>
        Write a post
      </Link>
    </div>
  );
}

/** Early enough to connect again before planned posts fail. */
function ConnectionWarning() {
  const { data } = useApi<LinkedInView>("linkedin");
  const status = data?.connection?.status;
  if (!status || status === "active") return null;
  return (
    <div className="lg:col-span-2">
      <Alert kind={status === "expired" ? "error" : "info"}>
        {status === "expired" ? "Your LinkedIn connection no longer works. " : "Your LinkedIn connection ends within a week. "}
        <Link href="/linkedin" className="underline underline-offset-2">
          Connect again
        </Link>
      </Alert>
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
