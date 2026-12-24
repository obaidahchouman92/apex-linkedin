"use client";

import type { PostView } from "@apex/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { InlineForm } from "../../../components/inline-form.tsx";
import { Alert, Button, Card, Empty, Loading, MockTag, PageHeader, Select, StatusBadge } from "../../../components/ui.tsx";
import { api } from "../../../lib/api.ts";
import { formatLocal } from "../../../lib/format.ts";
import { useApi } from "../../../lib/use-api.ts";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function shiftMonth(month: string, by: number) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year!, number! - 1 + by, 1)).toISOString().slice(0, 7);
}

/** All days of the month, after empty cells for the days before the 1st. Weeks start on Monday. */
function monthCells(month: string): (string | null)[] {
  const first = new Date(`${month}-01T00:00:00Z`);
  const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const days = Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
  return [...Array.from({ length: (first.getUTCDay() + 6) % 7 }, () => null), ...days];
}

export function Calendar({ today, timeZone }: { today: string; timeZone: string }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [view, setView] = useState<"month" | "list">("month");
  const { data, error, reload } = useApi<{ posts: PostView[] }>(`calendar?month=${month}`);
  const posts = data?.posts.filter((post) => post.scheduledLocal?.startsWith(month)) ?? [];

  return (
    <>
      <PageHeader title="Calendar">
        <div className="flex gap-2">
          <Button variant={view === "month" ? "primary" : "secondary"} aria-pressed={view === "month"} onClick={() => setView("month")}>
            Month
          </Button>
          <Button variant={view === "list" ? "primary" : "secondary"} aria-pressed={view === "list"} onClick={() => setView("list")}>
            List
          </Button>
        </div>
      </PageHeader>
      <div className="flex items-center justify-between gap-3">
        <Button variant="secondary" onClick={() => setMonth(shiftMonth(month, -1))}>
          Previous
        </Button>
        <h2 aria-live="polite" className="font-heading text-xl">
          {formatLocal(`${month}-01T00:00`, { month: "long", year: "numeric" })}
        </h2>
        <Button variant="secondary" onClick={() => setMonth(shiftMonth(month, 1))}>
          Next
        </Button>
      </div>
      {error && <Alert kind="error">{error}</Alert>}
      {!data && !error && <Loading label="Loading calendar" />}
      {data && view === "month" && <MonthGrid month={month} today={today} posts={posts} />}
      {/* Seven columns do not fit on a phone, so the list is always shown there. */}
      {data && <PostList posts={posts} className={view === "month" ? "md:hidden" : ""} />}
      {posts.some((post) => post.provider === "mock") && (
        <p className="text-sm text-muted">Posts marked “Mock” are only simulated. They never go to LinkedIn.</p>
      )}
      <TimeZoneCard timeZone={timeZone} onSaved={reload} />
    </>
  );
}

/** A published post already says "Published (Mock)". */
const needsTag = (post: PostView) => post.provider === "mock" && post.status !== "published";
const fullLabel = (post: PostView) => (needsTag(post) ? `${post.statusLabel} (Mock)` : post.statusLabel);

export function MonthGrid({ month, today, posts }: { month: string; today: string; posts: PostView[] }) {
  return (
    <div className="hidden overflow-hidden rounded-card border border-line bg-surface md:block">
      <div aria-hidden className="grid grid-cols-7 border-b border-line text-center text-xs font-medium text-muted">
        {WEEKDAYS.map((day) => (
          <span key={day} className="py-2">
            {day}
          </span>
        ))}
      </div>
      <ol className="grid grid-cols-7">
        {monthCells(month).map((day, index) =>
          day === null ? (
            <li key={`empty-${index}`} aria-hidden className="border-r border-b border-line bg-tint" />
          ) : (
            <li key={day} className="flex min-h-24 min-w-0 flex-col gap-1 border-r border-b border-line p-1.5">
              <time
                dateTime={day}
                aria-current={day === today ? "date" : undefined}
                className={`self-start rounded-pill px-2 text-xs ${day === today ? "bg-ink text-white" : "text-muted"}`}
              >
                {Number(day.slice(8))}
              </time>
              {posts
                .filter((post) => post.scheduledLocal?.startsWith(day))
                .map((post) => (
                  <Link
                    key={post.id}
                    href={`/posts/${post.id}`}
                    title={`${fullLabel(post)}: ${post.body.slice(0, 100)}`}
                    className="truncate rounded-md bg-line px-1.5 py-1 text-xs hover:bg-accent focus-visible:outline-2 focus-visible:outline-link"
                  >
                    {post.scheduledLocal?.slice(11)} <span className="sr-only">{fullLabel(post)}: </span>
                    {post.provider === "mock" && (
                      <span aria-hidden>
                        <MockTag />{" "}
                      </span>
                    )}
                    {post.body}
                  </Link>
                ))}
            </li>
          ),
        )}
      </ol>
    </div>
  );
}

export function PostList({ posts, className }: { posts: PostView[]; className: string }) {
  if (posts.length === 0) {
    return (
      <div className={className}>
        <Empty>Nothing is scheduled this month.</Empty>
      </div>
    );
  }
  return (
    <ul className={`flex flex-col gap-3 ${className}`}>
      {posts.map((post) => (
        <li key={post.id}>
          <Link
            href={`/posts/${post.id}`}
            className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4 hover:border-link focus-visible:outline-2 focus-visible:outline-link"
          >
            <span className="flex flex-wrap items-center gap-3 text-sm">
              <StatusBadge status={post.status} provider={post.provider} />
              {needsTag(post) && <MockTag />}
              {post.scheduledLocal && formatLocal(post.scheduledLocal)}
            </span>
            <span className="line-clamp-2 text-sm break-words">{post.body}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function TimeZoneCard({ timeZone, onSaved }: { timeZone: string; onSaved: () => void }) {
  const router = useRouter();
  const [zones, setZones] = useState<string[]>([timeZone]);
  const [detected, setDetected] = useState<string>();
  useEffect(() => {
    setZones([...new Set([timeZone, "UTC", ...Intl.supportedValuesOf("timeZone")])]);
    setDetected(Intl.DateTimeFormat().resolvedOptions().timeZone);
  }, [timeZone]);

  async function save(value: string) {
    const result = await api("me/time-zone", { method: "PUT", body: { timeZone: value } });
    if (!result.ok) return result.error;
    router.refresh();
    onSaved();
  }

  return (
    <Card title="Time zone" description="Scheduled posts keep their exact moment. Only the time you see changes.">
      {detected && detected !== timeZone && (
        <Alert kind="info">
          Your device uses {detected}.{" "}
          <button type="button" className="font-medium text-link underline" onClick={() => void save(detected)}>
            Use it
          </button>
        </Alert>
      )}
      <InlineForm key={`${timeZone}-${zones.length}`} submit="Save time zone" onSubmit={(values) => save(values.timeZone ?? "")}>
        <Select label="Your time zone" name="timeZone" defaultValue={timeZone}>
          {zones.map((zone) => (
            <option key={zone}>{zone}</option>
          ))}
        </Select>
      </InlineForm>
    </Card>
  );
}
