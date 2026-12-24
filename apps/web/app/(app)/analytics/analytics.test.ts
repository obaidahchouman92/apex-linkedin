import type { AnalyticsView } from "@apex/shared";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Report } from "./analytics.tsx";

const nothing = { impressions: 0, reactions: 0, comments: 0, shares: 0 };
const gained = { impressions: 40, reactions: 4, comments: 0, shares: 0 };
const view: AnalyticsView = {
  days: 7, timeZone: "America/Vancouver", source: "mock", published: { real: 0, mock: 1 }, totals: gained,
  daily: [{ day: "2026-12-21", ...nothing }, { day: "2026-12-22", ...gained }, { day: "2026-12-23", ...nothing }],
  best: [{ id: "a", body: "Evening post", format: "text", publishedLocal: "2026-12-22T17:37", ...gained }],
  formats: [{ format: "text", posts: 1, ...gained }],
};

it("explains why posts on LinkedIn have no numbers, instead of asking the user to wait", () => {
  const empty = { ...view, totals: nothing, daily: [{ day: "2026-12-23", ...nothing }], best: [], formats: [] };
  const render = (published: AnalyticsView["published"]) => renderToStaticMarkup(createElement(Report, { view: { ...empty, published } }));
  expect(render({ real: 2, mock: 0 })).toContain("LinkedIn does not share their statistics with this app");
  expect(render({ real: 2, mock: 0 })).not.toContain("30 seconds");
  expect(render({ real: 2, mock: 1 })).toContain("30 seconds");
  expect(render({ real: 0, mock: 0 })).toContain("30 seconds");
});

it("names the user's time zone, and shows the same days in the best day, the range and the table", () => {
  const html = renderToStaticMarkup(createElement(Report, { view }));
  expect(html).toContain("in your time zone (America/Vancouver)");
  expect(html).not.toContain("UTC");
  expect(html).toContain("on the best day, 22 Dec");
  expect(html).toContain("<span>21 Dec</span><span>23 Dec</span>");
  expect(html).toContain("2026-12-22</th>");
});
