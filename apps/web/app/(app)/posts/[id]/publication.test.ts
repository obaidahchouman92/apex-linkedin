import type { PublicationView } from "@apex/shared";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { PublishingCard } from "./publication.tsx";

const render = (late: boolean, provider: "mock" | "official", publication: PublicationView | null = null) =>
  renderToStaticMarkup(createElement(PublishingCard, { late, provider, publication, busy: false, onCancel: () => {} }));

it("says that the post is on its way, and never that it is scheduled", () => {
  const text = render(false, "official");
  expect(text).toContain("Publishing now");
  expect(text).toContain("on its way to LinkedIn");
  expect(text).not.toContain("Scheduled");
  expect(render(false, "mock")).toContain("simulat");
});

it("says so when it takes too long, and when it will be tried again", () => {
  expect(render(true, "official")).toContain("longer than usual");
  const retry: PublicationView = { state: "pending", attempts: 1, error: "LinkedIn could not be reached.", nextAttemptLocal: "2027-06-10T09:00", url: null };
  expect(render(true, "official", retry)).toContain("We will try again");
  expect(render(true, "official", retry)).not.toContain("longer than usual");
});
