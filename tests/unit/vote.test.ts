import { expect, test } from "vitest";
import { vote } from "../../src/main/make/vote";

const same = (answers: string[], idea = "") => vote(answers, idea)?.same;

test("what most answers say wins, however they say it", () => {
  const answers = [
    "You need 1056001 tiles.",
    "You need about 106 tiles.",
    "Floor: 8.64 square meters\nThat makes 106.0 tiles.",
    "It takes 106 tiles for 3.6 by 2.4 meters.",
  ];
  expect(same(answers, "The floor is 3.6 by 2.4 meters")).toEqual([1, 2, 3]);
});

test("a number that was in the idea is no agreement", () => {
  const answers = ["40 minutes a week take 111.58 GB.", "40 minutes a week take 1.86 GB."];
  expect(same(answers, "40 minutes a week")).toHaveLength(1);
  // Nor is a year that everybody repeats, if the months differ.
  const months = ["Done in August 2027.", "Done in July 2027.", "It ends in July 2027."];
  expect(same(months, "from January 2027 on")).toEqual([1, 2]);
});

test("a number ten times as large is another one, and rounding is not", () => {
  expect(same(["1,996.8 MB", "19968 MB"])).toHaveLength(1);
  expect(same(["341.18 km", "341.2 km"])).toHaveLength(2);
  expect(same(["-24 songs are missing", "24 songs are missing"])).toHaveLength(1);
});

test("of several numbers, most have to be the same", () => {
  const oven = [
    "163, 177, 191, 204, 218",
    "162.8, 176.7, 190.6, 204.4, 218.3",
    "149, 162, 176, 204, 212",
  ];
  expect(same(oven)).toEqual([0, 1]);
});

test("yes and no are not the same", () => {
  const answers = ["No, 341 km are not enough.", "Yes, 341 km are enough.", "Yes."];
  expect(same(answers)).toEqual([1, 2]);
});

test("a text without numbers has no vote", () => {
  expect(vote(["Call it Marigold.", "Call it Heron."], "Names for the boat")).toBeNull();
});
