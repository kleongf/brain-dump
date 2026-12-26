import { randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import { formOf, reachOf, SOLIDS } from "../../src/renderer/src/graph/solids";

describe("ideas as solids", () => {
  test("they have the faces of the five Platonic solids", () => {
    const faces = SOLIDS.map(({ name, faces, hasOpposites }) => [
      name,
      faces.length * (hasOpposites ? 2 : 1),
    ]);
    expect(Object.fromEntries(faces)).toEqual({
      tetrahedron: 4,
      cube: 6,
      octahedron: 8,
      dodecahedron: 12,
      icosahedron: 20,
    });
  });

  test("every face touches the same number of its neighbours, at the same angle", () => {
    for (const { name, faces, hasOpposites } of SOLIDS) {
      const all = [...faces, ...(hasOpposites ? faces.map((face) => face.map((at) => -at)) : [])];
      const angles = all.map((one) => {
        const cosines = all
          .filter((other) => other !== one)
          .map((other) => {
            const dot = one.reduce((sum, at, axis) => sum + at * other[axis]!, 0);
            return Number((dot / Math.hypot(...one) / Math.hypot(...other)).toFixed(3));
          });
        const closest = Math.max(...cosines);
        return [closest, cosines.filter((cosine) => cosine === closest).length].join();
      });
      expect(new Set(angles).size, name).toBe(1);
    }
  });

  test("an idea keeps its shape, and all five are about as common", () => {
    const counts = new Map<number, number>();
    for (let index = 0; index < 5000; index++) {
      const id = randomUUID();
      const form = formOf(id);
      expect(formOf(id)).toBe(form);
      const shape = Math.floor(form);
      counts.set(shape, (counts.get(shape) ?? 0) + 1);
    }
    expect([...counts.keys()].toSorted()).toEqual([1, 2, 3, 4, 5]);
    for (const count of counts.values()) expect(count).toBeGreaterThan(800);
    expect(reachOf(0)).toBe(1);
    expect(reachOf(1.5)).toBeGreaterThan(1);
  });
});
