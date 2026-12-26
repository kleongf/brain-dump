import { expect, test } from "vitest";
import type { OldLink } from "../../src/main/db";
import { chooseOld } from "../../src/main/graph/back";

const link = (id: string, beside: string): OldLink => ({ id, beside, reason: "" });
const by = (likeness: Record<string, number>) => (one: OldLink) =>
  likeness[`${one.id}-${one.beside}`] ?? null;
const pairs = (links: OldLink[]) => links.map(({ id, beside }) => `${id}-${beside}`);

test("the best fit comes first, and only so many", () => {
  const links = [link("a", "x"), link("b", "y"), link("c", "z")];
  const likeness = by({ "a-x": 0.4, "b-y": 0.7, "c-z": 0.6 });
  expect(pairs(chooseOld(links, likeness, 2))).toEqual(["b-y", "c-z"]);
});

test("an idea that fits several recent ones comes once, beside the one it is most alike to", () => {
  const links = [link("a", "x"), link("a", "y"), link("b", "z")];
  const likeness = by({ "a-x": 0.5, "a-y": 0.55, "b-z": 0.7 });
  expect(pairs(chooseOld(links, likeness, 3))).toEqual(["a-y", "b-z"]);
});

test("different recent ideas go before a second one for the same", () => {
  const links = [link("a", "x"), link("b", "x"), link("c", "y")];
  const likeness = by({ "a-x": 0.8, "b-x": 0.7, "c-y": 0.3 });
  expect(pairs(chooseOld(links, likeness, 2))).toEqual(["a-x", "c-y"]);
  expect(pairs(chooseOld(links, likeness, 3))).toEqual(["a-x", "c-y", "b-x"]);
});

test("ideas whose meaning is not known are taken as somewhat alike", () => {
  const links = [link("a", "x"), link("b", "y"), link("c", "z")];
  expect(pairs(chooseOld(links, by({ "a-x": 0.2, "c-z": 0.6 }), 3))).toEqual(["c-z", "b-y", "a-x"]);
});
