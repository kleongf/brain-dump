import { expect, test } from "vitest";
import { vote } from "../../src/main/make/vote";

test("what most programs say wins, however they say it", () => {
  const outputs = [
    "You need 1056001 tiles.",
    "You need about 106 tiles.",
    "Floor: 8.64 square meters\nThat makes 106.0 tiles.",
    "It takes 106 tiles for 3.6 by 2.4 meters.",
  ];
  expect(vote(outputs, "The floor is 3.6 by 2.4 meters")).toEqual({ winner: 1, same: 3 });
});

test("a number that was in the idea is no agreement", () => {
  const outputs = ["40 minutes a week take 111.58 GB.", "40 minutes a week take 1.86 GB."];
  expect(vote(outputs, "40 minutes a week")?.same).toBe(1);
  // Unless there is nothing else.
  expect(vote(["You need 40.", "It is 40."], "40 minutes")?.same).toBe(2);
});

test("a number ten times as large is another one, and rounding is not", () => {
  expect(vote(["1,996.8 MB", "19968 MB"], "")?.same).toBe(1);
  expect(vote(["341.18 km", "341.2 km"], "")?.same).toBe(2);
});

test("a text without numbers has no vote", () => {
  expect(vote(["Call it Marigold.", "Call it Heron."], "Names for the boat")).toBeNull();
});
