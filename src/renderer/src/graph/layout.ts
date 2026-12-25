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
  /** Where it came in. */
  start: Place;
}

const TICKS = 160;
/** In a larger graph than this, only those around the new ideas make room for them. */
const FEWEST_MOVING = 400;
/** So many of them for each new idea, if that is more. */
const MOVING_PER_NEW = 4;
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
  /** Those that the simulation moves. The others stay where they are. */
  private active = new Set<Body>();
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
    this.active = this.chooseActive(added);
    const moves = (id: string) => this.active.has(this.bodies.get(id)!);
    this.simulation.nodes([...this.active]).force(
      "link",
      forceLink<Body>(links.filter(({ source, target }) => moves(source) && moves(target)))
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

  /**
   * All of them, unless a few new ones came into a large graph. To arrange
   * thousands again would take seconds, and nobody would find anything where it was.
   */
  private chooseActive(added: string[]): Set<Body> {
    const all = [...this.bodies.values()];
    const going = this.moving ? all.filter((body) => this.active.has(body)) : [];
    if (!added.length) return new Set(going);
    const most = Math.max(FEWEST_MOVING, added.length * MOVING_PER_NEW);
    if (all.length <= most) return new Set(all);
    const fresh = added.map((id) => this.bodies.get(id)!);
    const away = ({ x, y, z }: Body) =>
      fresh.reduce(
        (least, to) => Math.min(least, (x - to.x) ** 2 + (y - to.y) ** 2 + (z - to.z) ** 2),
        Infinity,
      );
    const nearest = all
      .map((body) => ({ body, distance: away(body) }))
      .sort((one, other) => one.distance - other.distance)
      .slice(0, most);
    return new Set([...nearest.map(({ body }) => body), ...going]);
  }

  private get areAllMoving(): boolean {
    return this.active.size === this.bodies.size;
  }

  get moving(): boolean {
    return this.simulation.alpha() > this.simulation.alphaMin();
  }

  /** One step. Returns true if it was the last one. */
  step(): boolean {
    if (!this.moving) return false;
    this.simulation.tick();
    if (this.moving) return false;
    for (const body of this.active) body.home = [body.x, body.y, body.z];
    return true;
  }

  private add(id: string, [x, y, z]: Place, home: Place | null): void {
    this.bodies.set(id, { id, x, y, z, vx: 0, vy: 0, vz: 0, home, start: [x, y, z] });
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
    // Where only a few ideas move, whole topics stay where they are.
    for (const [index, one] of this.areAllMoving ? groups.entries() : []) {
      for (const other of groups.slice(index + 1)) {
        const x = other.middle.x - one.middle.x;
        const y = other.middle.y - one.middle.y;
        const z = other.middle.z - one.middle.z;
        const distance = Math.hypot(x, y, z) || 1;
        const overlap = one.radius + other.radius + 30 - distance;
        if (overlap <= 0) continue;
        const both = one.bodies.length + other.bodies.length;
        // The smaller one gives way.
        for (const [group, share] of [
          [one, -other.bodies.length / both],
          [other, one.bodies.length / both],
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
        if (!this.active.has(body)) continue;
        // Topics change as ideas come in. Those that have a place only follow slowly.
        const strength = alpha * (body.home ? 0.4 : 1);
        body.vx += (push.x + (middle.x - body.x) * 0.2) * strength;
        body.vy += (push.y + (middle.y - body.y) * 0.2) * strength;
        body.vz += (push.z + (middle.z - body.z) * 0.2) * strength;
      }
    }
  }

  private pullHome(alpha: number): void {
    const all = this.areAllMoving;
    for (const body of this.active) {
      // Ideas without links would drift away for ever, so all are drawn to the middle a little.
      // Among a few, nothing further out holds them in, so they stay close to where they were.
      const [x, y, z] = body.home ?? (all ? [0, 0, 0] : body.start);
      const strength = alpha * (all ? (body.home ? 0.4 : 0.06) : body.home ? 1 : 0.3);
      body.vx += (x - body.x) * strength;
      body.vy += (y - body.y) * strength;
      body.vz += (z - body.z) * strength;
    }
  }
}
