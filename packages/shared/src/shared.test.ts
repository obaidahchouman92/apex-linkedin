import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { findRestricted, THEME } from "./index.ts";

it("draws images with the same colours as the brand file", () => {
  const css = readFileSync("docs/brand/tokens.css", "utf8");
  for (const [name, value] of Object.entries(THEME)) expect(css).toMatch(new RegExp(`--apex-${name}:\\s*${value};`));
});

it("finds restricted topics as whole words", () => {
  const topics = ["Politics", "client names", "war", " ", "Çevre"];
  expect(findRestricted("Our software has no POLITICS. Client-names? Never. çevre", topics)).toEqual(["Politics", "client names", "Çevre"]);
  expect(findRestricted("Software for warehouses", topics)).toEqual([]);
});
