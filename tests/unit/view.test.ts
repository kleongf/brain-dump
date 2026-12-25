import type { Graph, GraphNode } from "@shared/types";
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, test } from "vitest";
import { Layout, type Place } from "../../src/renderer/src/graph/layout";
import {
  type Box,
  chooseLabels,
  framing,
  Neighbourhood,
  pick,
  placeName as placeAmong,
  type Spot,
} from "../../src/renderer/src/graph/view";

const node = (id: string, place: Place | null = null) => ({ id, place }) as GraphNode;
const graph = (nodes: GraphNode[], links: string[] = [], topics: string[] = []): Graph => ({
  nodes,
  edges: links.map((link) => ({ id: link, a: link[0]!, b: link[1]!, reason: "", by: "model" })),
  topics: topics.map((ids) => ({ id: ids, name: ids, nodeIds: ids.split("") })),
});
const apart = (layout: Layout, a: string, b: string) => {
  const [one, other] = [layout.bodies.get(a)!, layout.bodies.get(b)!];
  return Math.hypot(one.x - other.x, one.y - other.y, one.z - other.z);
};
function settle(layout: Layout): void {
  if (layout.moving) while (!layout.step());
}

const placeName = (
  size: { width: number; height: number },
  own: Spot[],
  others: Spot[],
  options: Parameters<typeof placeAmong>[3],
) => placeAmong(size, own, new Neighbourhood([...own, ...others]), options);

describe("where ideas go", () => {
  test("ideas of one topic are together, even without links, and topics are apart", () => {
    const layout = new Layout();
    const topics = ["abcdefgh", "ijklmnop", "qrstuvwx"];
    layout.update(
      graph(
        // Mixed, so that they do not start out together.
        [..."aiqbjrcksdlteumfvngwohxp"].map((id) => node(id)),
        ["ai", "jq"],
        topics,
      ),
    );
    settle(layout);
    const middles = topics.map((ids) => {
      const bodies = [...ids].map((id) => layout.bodies.get(id)!);
      const mean = (axis: "x" | "y" | "z") => bodies.reduce((sum, body) => sum + body[axis], 0) / 8;
      return new Vector3(mean("x"), mean("y"), mean("z"));
    });
    for (const [index, ids] of topics.entries()) {
      for (const id of ids) {
        const { x, y, z } = layout.bodies.get(id)!;
        const distances = middles.map((middle) => middle.distanceTo(new Vector3(x, y, z)));
        expect(distances.indexOf(Math.min(...distances)), id).toBe(index);
      }
    }
  });

  test("linked ones end up closer than others, and none in the same place", () => {
    const layout = new Layout();
    layout.update(
      graph(
        "abcdef".split("").map((id) => node(id)),
        ["ab", "bc", "de"],
      ),
    );
    settle(layout);
    expect(apart(layout, "a", "b")).toBeLessThan(apart(layout, "a", "d"));
    expect(apart(layout, "d", "e")).toBeLessThan(apart(layout, "c", "f"));
    for (const [a, b] of ["ab", "bc", "de", "ef", "af"]) {
      expect(apart(layout, a!, b!)).toBeGreaterThan(20);
    }
  });

  test("the same graph always looks the same", () => {
    const [one, other] = [new Layout(), new Layout()];
    for (const layout of [one, other]) {
      layout.update(
        graph(
          "abcd".split("").map((id) => node(id)),
          ["ab", "cd"],
        ),
      );
      settle(layout);
    }
    expect([...one.bodies.values()]).toEqual([...other.bodies.values()]);
  });

  test("nothing moves if every idea has a place, or if one is taken out", () => {
    const layout = new Layout();
    const places = [node("a", [0, 0, 0]), node("b", [300, 0, 0]), node("c", [0, 300, 0])];
    layout.update(graph(places, ["ab"]));
    expect(layout.moving).toBe(false);
    layout.update(graph(places.slice(1), ["bc"]));
    expect(layout.moving).toBe(false);
    expect([...layout.bodies.keys()]).toEqual(["b", "c"]);
  });

  test("a new idea starts beside the one it is linked to", () => {
    const layout = new Layout();
    const old = [node("a", [0, 0, 0]), node("b", [300, 0, 0])];
    layout.update(graph(old));
    layout.update(graph([...old, node("c")], ["bc"]));
    expect(layout.moving).toBe(true);
    expect(apart(layout, "b", "c")).toBeLessThan(30);
  });
});

describe("a new idea in a large graph", () => {
  const large = (): Layout => {
    const layout = new Layout();
    // Ten by ten by ten, with room between them.
    const places = Array.from({ length: 1000 }, (_, index) =>
      node(`${index}`, [
        (index % 10) * 60,
        (Math.floor(index / 10) % 10) * 60,
        Math.floor(index / 100) * 60,
      ]),
    );
    layout.update(graph(places));
    expect(layout.moving).toBe(false);
    return layout;
  };
  const withNew = (layout: Layout, link: string) => {
    const old = [...layout.bodies.values()].map(({ id, home }) => node(id, home));
    layout.update({
      nodes: [...old, node("new")],
      edges: [{ id: "link", a: link, b: "new", reason: "", by: "model" }],
      topics: [],
    });
    expect(layout.moving).toBe(true);
  };
  const placesOf = (layout: Layout) =>
    new Map([...layout.bodies.values()].map(({ id, x, y, z }) => [id, [x, y, z]]));

  test("only moves those around it, and stays close to what it is linked to", () => {
    const layout = large();
    const before = placesOf(layout);
    withNew(layout, "0");
    settle(layout);
    const after = placesOf(layout);
    const moved = [...before].filter(([id, place]) =>
      place.some((from, axis) => after.get(id)![axis] !== from),
    );
    expect(moved.length).toBeGreaterThan(0);
    expect(moved.length).toBeLessThan(400);
    // At the other end.
    expect(after.get("999")).toEqual(before.get("999"));
    expect(apart(layout, "new", "0")).toBeLessThan(120);
  });

  test("goes on moving when the graph changes again meanwhile", () => {
    const layout = large();
    withNew(layout, "0");
    layout.step();
    const nodes = [...layout.bodies.values()].map(({ id, home }) => node(id, home));
    layout.update(graph(nodes));
    const before = placesOf(layout).get("new");
    expect(layout.moving).toBe(true);
    layout.step();
    expect(placesOf(layout).get("new")).not.toEqual(before);
    settle(layout);
    expect(layout.bodies.get("new")!.home).not.toBeNull();
    expect(placesOf(layout).get("999")).toEqual([540, 540, 540]);
  });
});

describe("where the camera goes", () => {
  const size = { width: 800, height: 600 };
  const insets = { left: 40, right: 300, top: 50, bottom: 50 };
  const margin = { x: 60, y: 30 };

  test("everything fits into what the panel leaves free", () => {
    const camera = new PerspectiveCamera(50, size.width / size.height);
    const back = new Vector3(0.3, 0.2, 1).normalize();
    const points = [
      new Vector3(-200, 0, 50),
      new Vector3(150, 90, -80),
      new Vector3(10, -160, 120),
    ];
    const { target, distance } = framing(points, camera, back, size, insets, margin);
    camera.position.copy(target).addScaledVector(back, distance);
    camera.lookAt(target);
    camera.setViewOffset(
      size.width,
      size.height,
      (insets.right - insets.left) / 2,
      (insets.bottom - insets.top) / 2,
      size.width,
      size.height,
    );
    camera.updateMatrixWorld();
    for (const point of points) {
      const seen = point.clone().project(camera);
      const x = ((seen.x + 1) / 2) * size.width;
      const y = ((1 - seen.y) / 2) * size.height;
      expect(x).toBeGreaterThanOrEqual(insets.left + margin.x - 1);
      expect(x).toBeLessThanOrEqual(size.width - insets.right - margin.x + 1);
      expect(y).toBeGreaterThanOrEqual(insets.top + margin.y - 1);
      expect(y).toBeLessThanOrEqual(size.height - insets.bottom - margin.y + 1);
    }
  });
});

describe("names and clicks", () => {
  const spot = (id: string, x: number, depth: number): Spot => ({
    id,
    x,
    y: 100,
    depth,
    radius: 10,
  });
  const box = (id: string, left: number, top = 114): Box => ({
    id,
    left,
    top,
    width: 80,
    height: 16,
  });

  test("a click takes the closest ball, then a name, and nothing behind the camera", () => {
    const spots = [spot("far", 100, 500), spot("near", 105, 200), spot("behind", 300, -5)];
    expect(pick(102, 100, spots, [])).toBe("near");
    expect(pick(300, 100, spots, [])).toBe(null);
    expect(pick(65, 120, spots, [box("far", 60)])).toBe("far");
  });

  test("the more important name wins, and none covers a closer ball", () => {
    const spots = [spot("a", 100, 300), spot("b", 130, 400), spot("c", 400, 400)];
    const boxes = [box("a", 60), box("b", 90), box("c", 360)];
    expect(chooseLabels(boxes, spots, 10).map(({ id }) => id)).toEqual(["a", "c"]);
    expect(chooseLabels(boxes, spots, 1).map(({ id }) => id)).toEqual(["a"]);
    const inFront = { ...spot("d", 400, 100), y: 120 };
    expect(chooseLabels(boxes, [...spots, inFront], 10).map(({ id }) => id)).toEqual(["a"]);
  });

  test("the ideas around a place are found without the others", () => {
    const spots = Array.from({ length: 900 }, (_, index) => ({
      ...spot(`${index}`, (index % 30) * 40, 100),
      y: Math.floor(index / 30) * 40,
    }));
    const huge = { ...spot("huge", -500, 50), radius: 700 };
    const all = new Neighbourhood([...spots, huge]);
    const found = all.around({ left: 400, top: 400, width: 80, height: 16 }, 50);
    const ids = new Set(found.map(({ id }) => id));
    expect(ids.has("huge")).toBe(true);
    expect(found.length).toBeLessThan(60);
    for (const { id, x, y } of spots) {
      if (x >= 350 && x <= 530 && y >= 350 && y <= 466) expect(ids.has(id), id).toBe(true);
    }
  });

  describe("the name of a topic", () => {
    const at = (id: string, x: number, y: number, radius = 10): Spot => ({
      id,
      x,
      y,
      depth: 100,
      radius,
    });
    const size = { width: 100, height: 20 };
    const options = {
      inMiddle: false,
      room: { left: 0, right: 1000, top: 0, bottom: 800 },
      taken: [],
      before: null,
    };
    const own = [at("a", 500, 400), at("b", 460, 480), at("c", 540, 480)];

    test("is above its ideas, or in the middle of them from far away", () => {
      const above = placeName(size, own, [], options);
      expect(above).toEqual({ place: { side: "above", id: "a" }, left: 450, top: 365 });
      const middle = placeName(size, own, [], { ...options, inMiddle: true })!;
      expect(middle.place).toEqual({ side: "middle", id: null });
    });

    test("is not next to an idea of another topic, or on another name", () => {
      const others = [at("x", 500, 360), at("y", 520, 340)];
      const { place, top } = placeName(size, own, others, options)!;
      expect(place.id).not.toBe("a");
      expect(top).toBeGreaterThan(400);
      const taken = [{ id: "x", left: 420, top: 360, width: 160, height: 20 }];
      expect(placeName(size, own, [], { ...options, taken })!.place.id).not.toBe("a");
    });

    test("stays with its idea while that is clear, and moves away when it is not", () => {
      const before = { side: "below", id: "c" } as const;
      expect(placeName(size, own, [], { ...options, before })!.place).toEqual(before);
      const others = [at("x", 540, 530), at("y", 560, 520)];
      expect(placeName(size, own, others, { ...options, before })!.place).not.toEqual(before);
      const gone = { side: "above", id: "gone" } as const;
      expect(placeName(size, own, [], { ...options, before: gone })!.place.id).toBe("a");
    });

    test("stays where it is while somebody points at it, even if that is not clear", () => {
      const before = { side: "above", id: "a" } as const;
      const others = [at("x", 480, 372), at("y", 520, 372)];
      expect(placeName(size, own, others, { ...options, before })?.place).not.toEqual(before);
      const pointedAt = { ...options, before, isWanted: true, onlyBefore: true };
      expect(placeName(size, own, others, pointedAt)!.place).toEqual(before);
      // Its idea is no longer in view.
      const gone = { side: "above", id: "gone" } as const;
      expect(placeName(size, own, others, { ...pointedAt, before: gone })).toBeNull();
    });

    test("is never closer to an idea of another topic, and else is not shown", () => {
      // The same numbers each time.
      let last = 7;
      const random = (most: number) => (last = (last * 48271) % 2147483647) % most;
      const crowd = (name: string, count: number, middle: [number, number], wide: number) =>
        Array.from({ length: count }, (_, at) => ({
          ...spot(`${name}${at}`, middle[0] + random(wide), 100),
          y: middle[1] + random(wide),
          radius: 5 + random(9),
        }));
      for (let round = 0; round < 500; round++) {
        const wide = 40 + random(300);
        const own = crowd("own", 3 + random(8), [300 + random(200), 300], wide);
        const others = crowd("other", 5 + random(40), [250, 200], 400);
        const inMiddle = round % 3 === 0;
        const found = placeName(size, own, others, { ...options, inMiddle });
        const away = ({ x, y }: Spot, { left, top } = found!) =>
          Math.hypot(
            Math.max(left - x, 0, x - left - size.width),
            Math.max(top - y, 0, y - top - size.height),
          );
        if (found) {
          const least = (spots: Spot[]) => Math.min(...spots.map((spot) => away(spot)));
          expect(least(own)).toBeLessThanOrEqual(least(others));
        }
        // Whoever points at it still gets to see it.
        const wanted = { ...options, inMiddle, isWanted: true };
        expect(placeName(size, own, others, wanted)).not.toBeNull();
      }

      const alone = [at("a", 500, 400)];
      const around = [-1, 0, 1].flatMap((across) =>
        [-1, 0, 1].map((down) => at(`${across}${down}`, 500 + across * 60, 400 + down * 25)),
      );
      const others = around.filter(({ id }) => id !== "00");
      expect(placeName(size, alone, others, options)).toBeNull();
    });

    test("stays inside the view", () => {
      const { left, top } = placeName(size, [at("a", 5, 5)], [], options)!;
      expect(left).toBeGreaterThanOrEqual(0);
      expect(top).toBeGreaterThanOrEqual(0);
    });
  });
});
