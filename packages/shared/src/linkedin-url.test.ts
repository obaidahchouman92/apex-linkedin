import { expect, it } from "vitest";
import { linkedInPostUrl } from "./index.ts";

it("links only to real LinkedIn posts", () => {
  expect(linkedInPostUrl("urn:li:share:7012")).toBe("https://www.linkedin.com/feed/update/urn:li:share:7012/");
  expect(linkedInPostUrl("urn:li:ugcPost:7012")).toBe("https://www.linkedin.com/feed/update/urn:li:ugcPost:7012/");
  for (const id of [null, "not returned", "mock-1", "urn:li:share:1/../../evil", "javascript:alert(1)", "urn:li:share:1\n"]) {
    expect(linkedInPostUrl(id)).toBeNull();
  }
});
