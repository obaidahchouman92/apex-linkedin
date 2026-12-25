import { expect, it } from "vitest";
import { otherVersions } from "./versions.ts";

const list = (...bodies: string[]) => bodies.map((body, index) => ({ id: String(index), body }));
const texts = (versions: { body: string }[]) => versions.map(({ body }) => body);

it("offers the other variation, before and after loading it", () => {
  const versions = list("First", "Second");
  expect(texts(otherVersions(versions, "First"))).toEqual(["Second"]);
  expect(texts(otherVersions(versions, "Second"))).toEqual(["First"]);
});

it("does not offer the current text again after a loaded version was saved", () => {
  expect(texts(otherVersions(list("Second", "First", "Second"), "Second"))).toEqual(["First"]);
});

it("shows a text that was saved twice only once", () => {
  expect(texts(otherVersions(list("New", "A", "B", "A"), "New"))).toEqual(["A", "B"]);
});

it("is empty when there is only one text", () => {
  expect(otherVersions(list("Only"), "Only")).toEqual([]);
});
