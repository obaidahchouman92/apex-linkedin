import { type Db, system, type UserScope, userScope } from "@apex/db";
import type { MetricsProvider } from "@apex/integrations";
import type { AnalyticsView, Metrics, PostFormat } from "@apex/shared";
import { lastDays, localDay, toLocalTime } from "./time.ts";

const DAY = 86_400_000;
const METRICS_MAX_AGE_DAYS = 90;
const POSTS_PER_RUN = 100;
const NOTHING: Metrics = { impressions: 0, reactions: 0, comments: 0, shares: 0 };

function add(a: Metrics, b: Metrics): Metrics {
  return {
    impressions: a.impressions + b.impressions,
    reactions: a.reactions + b.reactions,
    comments: a.comments + b.comments,
    shares: a.shares + b.shares,
  };
}

/**
 * Runs in the worker, for simulated posts only. A post on LinkedIn never gets sample numbers. Days follow the owner's time zone. A post needs new numbers when today is missing,
 * or when its days no longer match, because the owner changed the time zone.
 */
export async function refreshMetrics(deps: { db: Db; metrics: MetricsProvider }, now = new Date()): Promise<number> {
  const since = new Date(now.getTime() - METRICS_MAX_AGE_DAYS * DAY);
  const due = (await system.metricDays(deps.db, since))
    .flatMap(({ postId, publishedAt, timeZone, first, last }) => {
      if (!publishedAt) return [];
      const publishedOn = localDay(publishedAt, timeZone);
      const today = localDay(now, timeZone);
      return first === publishedOn && last === today ? [] : [{ postId, publishedOn, today }];
    })
    .slice(0, POSTS_PER_RUN);
  for (const { postId, publishedOn, today } of due) {
    const owner = await system.postOwner(deps.db, postId);
    if (!owner) continue;
    const scope = userScope(deps.db, owner.userId);
    const post = await scope.posts.get(postId);
    if (!post) continue;
    const days = await deps.metrics.fetch({ id: postId, publishedOn, hasMedia: post.media !== null }, today);
    const rows = days.map((day) => ({ ...day, source: deps.metrics.source }));
    // An older post no longer changes. Repeating its last totals says that nothing new happened today.
    const last = rows.at(-1);
    if (last && last.day < today) rows.push({ ...last, day: today });
    await scope.analytics.replace(postId, rows);
  }
  return due.length;
}

/** What happened in the last `days` days on the user's calendar. Today is the last one. */
export async function analyticsView(scope: UserScope, days: number, now = new Date()): Promise<AnalyticsView> {
  const timeZone = await scope.account.timeZone();
  const { dates, since } = lastDays(days, timeZone, now);
  const first = dates[0]!;
  const [active, posts, published] = await Promise.all([
    scope.analytics.daily(first),
    scope.analytics.byPost(first),
    scope.analytics.published(since),
  ]);

  const byDay = new Map(active.map((row) => [row.day, row]));
  const daily = dates.map((day) => byDay.get(day) ?? { day, ...NOTHING });
  const top = posts.slice(0, 5);
  const details = new Map((await scope.analytics.details(top.map((post) => post.id))).map((row) => [row.id, row]));
  const formats = new Map<PostFormat, Metrics & { posts: number }>();
  for (const post of posts) {
    const sum = formats.get(post.format) ?? { ...NOTHING, posts: 0 };
    formats.set(post.format, { ...add(sum, post), posts: sum.posts + 1 });
  }

  return {
    days,
    timeZone,
    source: "mock",
    published: { real: published.official, mock: published.mock },
    totals: active.reduce<Metrics>(add, NOTHING),
    daily,
    best: top.flatMap((post) => {
      const found = details.get(post.id);
      return found?.publishedAt ? [{ ...post, body: found.body, publishedLocal: toLocalTime(found.publishedAt, timeZone) }] : [];
    }),
    formats: [...formats].map(([format, sum]) => ({ format, ...sum })),
  };
}
