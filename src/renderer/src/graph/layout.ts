import type { Graph } from "@shared/types";
import { forceCollide, forceLink, forceManyBody, forceSimulation } from "d3-force-3d";

export type Place = [number, number, number];

/** An idea as something with a place, which links pull and other ideas push. */
export interface Body {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Where it was last at rest. It is drawn back there, so the graph stays familiar. */
  home: Place | null;
}

const TICKS = 160;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** The point with this number on a ball, so that no two are close. Not random, so a test can rely on it. */
function onBall(index: number, radius: number): Place {
  const z = 1 - ((index * 0.618034) % 1) * 2;
  const across = Math.sqrt(1 - z * z);
  const angle = index * GOLDEN_ANGLE;
  return [Math.cos(angle) * across * radius, Math.sin(angle) * across * radius, z * radius];
}

/** Decides where ideas are. Linked ones end up close to each other. */
export class Layout {
  readonly bodies = new Map<string, Body>();
  private topics: Body[][] = [];
  private readonly simulation = forceSimulation<Body>([], 3)
    .stop()
    .alpha(0)
    .alphaDecay(1 - 0.001 ** (1 / TICKS))
    .force("charge", forceManyBody<Body>().strength(-150).distanceMax(420))
    .force("collide", forceCollide<Body>(15))
    .force("topics", (alpha) => this.gather(alpha))
    .force("home", (alpha) => this.pullHome(alpha));

  /** Takes over a changed graph. Only ideas that are new start to move the others. */
  update({ nodes, edges, topics }: Graph): void {
    const linked = new Map<string, string[]>();
    for (const { a, b } of edges) {
      linked.set(a, [...(linked.get(a) ?? []), b]);
      linked.set(b, [...(linked.get(b) ?? []), a]);
    }
    const matesOf = new Map(topics.flatMap(({ nodeIds }) => nodeIds.map((id) => [id, nodeIds])));
    const left = new Set(this.bodies.keys());
    const added: string[] = [];
    for (const { id, place } of nodes) {
      left.delete(id);
      if (this.bodies.has(id)) continue;
      if (place) this.add(id, place, place);
      else added.push(id);
    }
    for (const id of left) this.bodies.delete(id);
    added.forEach((id, index) => {
      const near = [...(linked.get(id) ?? []), ...(matesOf.get(id) ?? [])].flatMap(
        (other) => this.bodies.get(other) ?? [],
      )[0];
      const [x, y, z] = onBall(index + 1, near ? 24 : 40 + 14 * Math.cbrt(this.bodies.size));
      this.add(id, near ? [near.x + x, near.y + y, near.z + z] : [x, y, z], null);
    });
    this.topics = topics.map(({ nodeIds }) => nodeIds.flatMap((id) => this.bodies.get(id) ?? []));
    // IDs are random, so the order of a link's ends says nothing. Going by age
    // instead makes the same graph look the same every time.
    const age = new Map(nodes.map(({ id }, index) => [id, index]));
    const older = (one: string, other: string) => age.get(one)! - age.get(other)!;
    const links = edges
      .map(({ a, b }) => (older(a, b) < 0 ? { source: a, target: b } : { source: b, target: a }))
      .sort((one, other) => older(one.source, other.source) || older(one.target, other.target));
    this.simulation.nodes([...this.bodies.values()]).force(
      "link",
      forceLink<Body>(links)
        .id(({ id }) => id)
        .distance(46)
        // Links between topics must not pull them into each other.
        .strength(({ source, target }) => {
          const count = Math.min(linked.get(source.id)!.length, linked.get(target.id)!.length);
          return (matesOf.get(source.id) === matesOf.get(target.id) ? 1 : 0.15) / count;
        }),
    );
    if (added.length) this.simulation.alpha(1);
  }

  get moving(): boolean {
    return this.simulation.alpha() > this.simulation.alphaMin();
  }

  /** One step. Returns true if it was the last one. */
  step(): boolean {
    if (!this.moving) return false;
    this.simulation.tick();
    if (this.moving) return false;
    for (const body of this.bodies.values()) body.home = [body.x, body.y, body.z];
    return true;
  }

  private add(id: string, [x, y, z]: Place, home: Place | null): void {
    this.bodies.set(id, { id, x, y, z, vx: 0, vy: 0, vz: 0, home });
  }

  /** Draw each topic together, and topics that overlap apart. */
  private gather(alpha: number): void {
    const groups = this.topics.map((bodies) => {
      const middle = { x: 0, y: 0, z: 0 };
      for (const { x, y, z } of bodies) {
        middle.x += x / bodies.length;
        middle.y += y / bodies.length;
        middle.z += z / bodies.length;
      }
      return { bodies, middle, radius: 26 * Math.cbrt(bodies.length), push: { x: 0, y: 0, z: 0 } };
    });
    for (const [index, one] of groups.entries()) {
      for (const other of groups.slice(index + 1)) {
        const x = other.middle.x - one.middle.x;
        const y = other.middle.y - one.middle.y;
        const z = other.middle.z - one.middle.z;
        const distance = Math.hypot(x, y, z) || 1;
        const overlap = one.radius + other.radius + 30 - distance;
        if (overlap <= 0) continue;
        const all = one.bodies.length + other.bodies.length;
        // The smaller one gives way.
        for (const [group, share] of [
          [one, -other.bodies.length / all],
          [other, one.bodies.length / all],
        ] as const) {
          const push = (0.25 * overlap * share) / distance;
          group.push.x += x * push;
          group.push.y += y * push;
          group.push.z += z * push;
        }
      }
    }
    for (const { bodies, middle, push } of groups) {
      for (const body of bodies) {
        // Topics change as ideas come in. Those that have a place only follow slowly.
        const strength = alpha * (body.home ? 0.4 : 1);
        body.vx += (push.x + (middle.x - body.x) * 0.2) * strength;
        body.vy += (push.y + (middle.y - body.y) * 0.2) * strength;
        body.vz += (push.z + (middle.z - body.z) * 0.2) * strength;
      }
    }
  }

  private pullHome(alpha: number): void {
    for (const body of this.bodies.values()) {
      // Ideas without links would drift away for ever, so all are drawn to the middle a little.
      const [x, y, z] = body.home ?? [0, 0, 0];
      const strength = alpha * (body.home ? 0.4 : 0.06);
      body.vx += (x - body.x) * strength;
      body.vy += (y - body.y) * strength;
      body.vz += (z - body.z) * strength;
    }
  }
}
