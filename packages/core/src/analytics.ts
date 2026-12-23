import { type Db, system, type UserScope, userScope } from "@apex/db";
import { type MetricsProvider, utcDay } from "@apex/integrations";
import type { AnalyticsView, Metrics, PostFormat } from "@apex/shared";

const DAY = 86_400_000;
const METRICS_MAX_AGE_DAYS = 90;
const NOTHING: Metrics = { impressions: 0, reactions: 0, comments: 0, shares: 0 };

function add(a: Metrics, b: Metrics): Metrics {
  return {
    impressions: a.impressions + b.impressions,
    reactions: a.reactions + b.reactions,
    comments: a.comments + b.comments,
    shares: a.shares + b.shares,
  };
}

/** Runs in the worker. Fetches today's numbers for published posts that do not have them yet. */
export async function refreshMetrics(deps: { db: Db; metrics: MetricsProvider }, now = new Date()): Promise<number> {
  const since = new Date(now.getTime() - METRICS_MAX_AGE_DAYS * DAY);
  const ids = await system.postIdsWithoutMetrics(deps.db, utcDay(now), since);
  for (const postId of ids) {
    const owner = await system.postOwner(deps.db, postId);
    if (!owner) continue;
    const scope = userScope(deps.db, owner.userId);
    const post = await scope.posts.get(postId);
    const publishedAt = (await scope.publications.latest(postId))?.publishedAt;
    if (!post || !publishedAt) continue;
    const days = await deps.metrics.fetch({ id: postId, publishedAt, hasMedia: post.media !== null }, now);
    const rows = days.map((day) => ({ ...day, postId, source: deps.metrics.source }));
    // An older post no longer changes. Repeating its last totals says that nothing new happened today.
    const last = rows.at(-1);
    if (last && last.day < utcDay(now)) rows.push({ ...last, day: utcDay(now) });
    await scope.analytics.save(rows);
  }
  return ids.length;
}

/** What happened in the last `days` days, counted in UTC days. Today is the last one. */
export async function analyticsView(scope: UserScope, days: number, now = new Date()): Promise<AnalyticsView> {
  const today = Date.parse(utcDay(now));
  const dates = Array.from({ length: days }, (_, index) => utcDay(new Date(today - (days - 1 - index) * DAY)));
  const first = dates[0]!;
  const [active, posts, published] = await Promise.all([
    scope.analytics.daily(first),
    scope.analytics.byPost(first),
    scope.analytics.published(new Date(first)),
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
    source: "mock",
    published: { real: published.official, mock: published.mock },
    totals: active.reduce<Metrics>(add, NOTHING),
    daily,
    best: top.flatMap((post) => {
      const found = details.get(post.id);
      return found?.publishedAt ? [{ ...post, body: found.body, publishedAt: found.publishedAt.toISOString() }] : [];
    }),
    formats: [...formats].map(([format, sum]) => ({ format, ...sum })),
  };
}
