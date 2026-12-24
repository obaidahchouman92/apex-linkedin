import type { PostView } from "@apex/shared";
import { statusLabel } from "@apex/shared";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MonthGrid, PostList } from "./calendar.tsx";

const post = (status: PostView["status"], provider: PostView["provider"]): PostView => ({
  id: `${status}-${provider}`, body: "Hello", status, provider, statusLabel: statusLabel(status, provider), publishing: null, origin: "manual",
  revision: 1, contentHash: "x", scheduledLocal: "2027-06-10T09:00", media: null, rejectionReason: null, updatedAt: "",
});
const views = {
  month: (posts: PostView[]) => renderToStaticMarkup(createElement(MonthGrid, { month: "2027-06", today: "2027-06-01", posts })),
  list: (posts: PostView[]) => renderToStaticMarkup(createElement(PostList, { posts, className: "" })),
};

describe.each(Object.entries(views))("the calendar as a %s", (_, render) => {
  it("marks simulated posts, whatever their status", () => {
    for (const status of ["scheduled", "published", "failed"] as const) expect(render([post(status, "mock")])).toContain("Mock");
  });
  it("does not mark real posts", () => {
    for (const status of ["scheduled", "published", "failed"] as const) expect(render([post(status, "official")])).not.toContain("Mock");
  });
});
