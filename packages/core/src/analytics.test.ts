import { type DbHandle, type UserScope } from "@apex/db";
import { openLocalDb } from "@apex/db/local";
import { type DailyMetrics, type MetricsProvider, mockLinkedIn, mockMetrics } from "@apex/integrations";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { analyticsView, refreshMetrics } from "./analytics.ts";
import { publishDuePost } from "./publishing.ts";
import { addUser, approvedPost } from "./test-users.ts";

let handle: DbHandle;
let scope: UserScope;
const NOW = new Date("2027-03-10T12:00:00Z");
const PUBLISHED = new Date("2027-03-08T12:00:00Z");

beforeAll(async () => void (handle = await openLocalDb()), 30_000);
afterAll(() => handle.close());
beforeEach(async () => void (scope = await addUser(handle.db)));

const publish = async (owner = scope, body = "Hello", at = PUBLISHED) => {
  const post = await approvedPost(owner, body, at);
  await publishDuePost({ db: handle.db, publishers: { mock: mockLinkedIn() }, now: () => at }, post.id);
  return post.id;
};
/** Fixed running totals per post. */
const fixed = (numbers: Record<string, DailyMetrics[]>): MetricsProvider => ({ source: "mock", fetch: async ({ id }) => numbers[id] ?? [] });
const day = (date: string, impressions: number, reactions: number, comments = 0, shares = 0) => ({ day: date, impressions, reactions, comments, shares });

it("adds up daily gains, not running totals", async () => {
  const a = await publish(scope, "Post A");
  const b = await publish(scope, "Post B");
  const metrics = fixed({
    [a]: [day("2027-03-08", 100, 5), day("2027-03-09", 150, 9, 2), day("2027-03-10", 160, 10, 2, 1)],
    [b]: [day("2027-03-09", 40, 20), day("2027-03-10", 40, 20)],
  });
  await refreshMetrics({ db: handle.db, metrics }, NOW);
  const view = await analyticsView(scope, 7, NOW);
  expect(view.published).toEqual({ real: 0, mock: 2 });
  expect(view.totals).toEqual({ impressions: 200, reactions: 30, comments: 2, shares: 1 });
  expect(view.daily).toHaveLength(7);
  expect(view.daily.slice(-3)).toEqual([day("2027-03-08", 100, 5), day("2027-03-09", 90, 24, 2), day("2027-03-10", 10, 1, 0, 1)]);
  expect(view.best.map((post) => [post.body, post.reactions + post.comments + post.shares])).toEqual([["Post B", 20], ["Post A", 13]]);
  expect(view.formats).toEqual([{ format: "text", posts: 2, impressions: 200, reactions: 30, comments: 2, shares: 1 }]);
});

it("counts only what happened inside the period", async () => {
  const id = await publish(scope, "Old post", new Date("2027-02-20T12:00:00Z"));
  await refreshMetrics({ db: handle.db, metrics: fixed({ [id]: [day("2027-02-20", 500, 50), day("2027-03-09", 520, 51)] }) }, NOW);
  expect((await analyticsView(scope, 7, NOW)).totals).toEqual({ impressions: 20, reactions: 1, comments: 0, shares: 0 });
  expect((await analyticsView(scope, 7, NOW)).published.mock).toBe(0);
  expect((await analyticsView(scope, 30, NOW)).totals.impressions).toBe(520);
});

it("fetches each post once a day and never shows it to another user", async () => {
  await publish();
  const metrics = mockMetrics();
  expect(await refreshMetrics({ db: handle.db, metrics }, NOW)).toBeGreaterThan(0);
  expect(await refreshMetrics({ db: handle.db, metrics }, NOW)).toBe(0);
  expect(await refreshMetrics({ db: handle.db, metrics }, new Date("2027-03-11T01:00:00Z"))).toBeGreaterThan(0);
  expect((await analyticsView(scope, 7, NOW)).totals.impressions).toBeGreaterThan(0);
  const other = await analyticsView(await addUser(handle.db), 7, NOW);
  expect(other).toMatchObject({ best: [], formats: [], totals: { impressions: 0 }, published: { real: 0, mock: 0 } });
});

it("makes up running totals that never fall", async () => {
  const days = await mockMetrics().fetch({ id: crypto.randomUUID(), publishedAt: PUBLISHED, hasMedia: true }, new Date("2027-05-01T00:00:00Z"));
  expect(days).toHaveLength(30);
  for (const [index, today] of days.entries()) {
    const before = days[index - 1];
    if (before) expect(today.impressions >= before.impressions && today.reactions >= before.reactions).toBe(true);
  }
});
