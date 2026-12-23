import { expect, it } from "vitest";
import { contentHash } from "./content-hash.ts";
import { monthRange, toInstant, toLocalTime } from "./time.ts";

const PARIS = "Europe/Paris";

it("keeps the same clock time across a daylight saving change", () => {
  expect(toInstant("2027-03-27T09:00", PARIS).toISOString()).toBe("2027-03-27T08:00:00.000Z");
  expect(toInstant("2027-03-28T09:00", PARIS).toISOString()).toBe("2027-03-28T07:00:00.000Z");
});

it("refuses a time that is skipped when clocks go forward", () => {
  expect(() => toInstant("2027-03-28T02:30", PARIS)).toThrow("clocks go forward");
});

it("uses the first of two equal times when clocks go back", () => {
  expect(toInstant("2027-10-31T02:30", PARIS).toISOString()).toBe("2027-10-31T00:30:00.000Z");
});

it("refuses a date that does not exist", () => {
  expect(() => toInstant("2027-02-30T09:00", PARIS)).toThrow("does not exist");
});

it("shows a stored time on the user's clock", () => {
  expect(toLocalTime(new Date("2027-07-01T22:30:00Z"), PARIS)).toBe("2027-07-02T00:30");
});

it("finds the limits of a month that contains a clock change", () => {
  const { from, to } = monthRange("2027-03", PARIS);
  expect([from.toISOString(), to.toISOString()]).toEqual(["2027-02-28T23:00:00.000Z", "2027-03-31T22:00:00.000Z"]);
});

it("gives a different fingerprint when text, media or account changes", () => {
  const base = { body: "Hello", media: ["a", "b"], provider: "mock", targetAccount: "x" };
  const variants = [
    base,
    { ...base, body: "Hello " },
    { ...base, media: ["b", "a"] },
    { ...base, media: ["ab"] },
    { ...base, provider: "official" },
    { ...base, targetAccount: "y" },
  ];
  expect(new Set(variants.map(contentHash)).size).toBe(variants.length);
  expect(contentHash({ ...base })).toBe(contentHash(base));
});
