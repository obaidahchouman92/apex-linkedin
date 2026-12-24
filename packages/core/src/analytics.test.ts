import { type DbHandle, type UserScope } from "@apex/db";
import { openLocalDb } from "@apex/db/local";
import { type DailyMetrics, type MetricsProvider, mockLinkedIn, mockMetrics } from "@apex/integrations";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { analyticsView, refreshMetrics } from "./analytics.ts";
import { approvePost, createPost, postHash, setPostTarget, submitPost } from "./posts.ts";
import { publishDuePost } from "./publishing.ts";
import { toInstant } from "./time.ts";
import { addConnection, addUser, approvedPost } from "./test-users.ts";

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
/** A post that a pretend LinkedIn accepted as a real one. */
const publishForReal = async (body: string, at = PUBLISHED) => {
  await addConnection(scope, "member-1", at);
  const draft = await createPost(scope, body);
  const target = await setPostTarget(scope, draft.id, draft.revision, "official");
  const pending = await submitPost(scope, draft.id, target.revision);
  await approvePost(scope, draft.id, { contentHash: postHash(pending), localTime: null }, at);
  const official = { publish: async () => ({ kind: "published" as const, externalId: "urn:li:share:1" }) };
  await publishDuePost({ db: handle.db, publishers: { official }, realPublishing: { enabled: true, allowlist: ["*"] }, now: () => at }, draft.id);
  return draft.id;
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

it("never invents numbers for a post that is really on LinkedIn, and leaves it out of totals and rankings", async () => {
  const real = await publishForReal("Real post");
  const mock = await publish(scope, "Simulated post");
  const asked: string[] = [];
  const metrics: MetricsProvider = {
    source: "mock",
    fetch: async ({ id }) => (asked.push(id), [day("2027-03-08", 100, 5), day("2027-03-10", 100, 5)]),
  };
  await refreshMetrics({ db: handle.db, metrics }, NOW);
  expect(asked).toContain(mock);
  expect(asked).not.toContain(real);

  // Numbers that an earlier version saved for a real post do not count either.
  await scope.analytics.replace(real, [{ ...day("2027-03-09", 9_000, 900), source: "mock" }]);
  const view = await analyticsView(scope, 7, NOW);
  expect(view.published).toEqual({ real: 1, mock: 1 });
  expect(view.totals).toEqual({ impressions: 100, reactions: 5, comments: 0, shares: 0 });
  expect(view.daily.find((row) => row.day === "2027-03-09")).toEqual(day("2027-03-09", 0, 0));
  expect(view.best.map((post) => post.id)).toEqual([mock]);
  expect(view.formats).toMatchObject([{ format: "text", posts: 1, impressions: 100 }]);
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

it("counts a post published at 17:37 in Vancouver on that day, although it is already the next day in UTC", async () => {
  const VANCOUVER = "America/Vancouver";
  const published = toInstant("2027-12-22T17:37", VANCOUVER);
  const now = toInstant("2027-12-23T18:00", VANCOUVER);
  expect([published.toISOString().slice(0, 10), now.toISOString().slice(0, 10)]).toEqual(["2027-12-23", "2027-12-24"]);
  await scope.account.setTimeZone(VANCOUVER);
  await publish(scope, "Evening post", published);
  await refreshMetrics({ db: handle.db, metrics: mockMetrics() }, now);

  const view = await analyticsView(scope, 7, now);
  expect(view.timeZone).toBe(VANCOUVER);
  expect([view.daily[0]!.day, view.daily.at(-1)!.day]).toEqual(["2027-12-17", "2027-12-23"]);
  expect(view.daily.filter((row) => row.impressions > 0).map((row) => row.day)).toEqual(["2027-12-22", "2027-12-23"]);

  // On the evening itself, it is the last day of the range and the best one.
  const evening = toInstant("2027-12-22T18:00", VANCOUVER);
  await refreshMetrics({ db: handle.db, metrics: mockMetrics() }, evening);
  const { daily } = await analyticsView(scope, 7, evening);
  expect(daily.at(-1)!.day).toBe("2027-12-22");
  expect(daily.reduce((a, b) => (b.impressions > a.impressions ? b : a)).day).toBe("2027-12-22");

  // The period starts at midnight in Vancouver, so on its last evening the post still counts.
  expect((await analyticsView(scope, 7, toInstant("2027-12-28T23:00", VANCOUVER))).published.mock).toBe(1);
  expect((await analyticsView(scope, 7, toInstant("2027-12-29T00:30", VANCOUVER))).published.mock).toBe(0);
});

it("moves saved numbers to the right days after the user changes the time zone", async () => {
  const published = toInstant("2027-12-22T17:37", "America/Vancouver");
  const now = toInstant("2027-12-22T18:00", "America/Vancouver");
  await publish(scope, "Evening post", published);
  const refresh = () => refreshMetrics({ db: handle.db, metrics: mockMetrics() }, now);
  const active = async () => (await analyticsView(scope, 7, now)).daily.filter((row) => row.impressions > 0).map((row) => row.day);
  await refresh();
  expect(await active()).toEqual(["2027-12-23"]);
  for (const [timeZone, day] of [["America/Vancouver", "2027-12-22"], ["Asia/Tokyo", "2027-12-23"], ["America/Vancouver", "2027-12-22"]] as const) {
    await scope.account.setTimeZone(timeZone);
    await refresh();
    expect(await active()).toEqual([day]);
    expect(await refresh()).toBe(0);
  }
});

it("makes up running totals that never fall", async () => {
  const days = await mockMetrics().fetch({ id: crypto.randomUUID(), publishedOn: "2027-03-08", hasMedia: true }, "2027-05-01");
  expect(days).toHaveLength(30);
  for (const [index, today] of days.entries()) {
    const before = days[index - 1];
    if (before) expect(today.impressions >= before.impressions && today.reactions >= before.reactions).toBe(true);
  }
});
