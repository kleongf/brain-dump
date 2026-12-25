import { type PerspectiveCamera, Vector3 } from "three";

/** How much of each side is covered by something, in pixels. */
export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** An idea on screen. */
export interface Spot {
  id: string;
  x: number;
  y: number;
  /** From the camera. Zero or less is behind it. */
  depth: number;
  radius: number;
}

export interface Box {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Where the camera has to look, and from how far away, to have all of these
 * points in the part of the window that nothing covers.
 */
export function framing(
  points: Vector3[],
  camera: PerspectiveCamera,
  back: Vector3,
  size: { width: number; height: number },
  insets: Insets,
  /** Around each point, in pixels. */
  margin: { x: number; y: number },
  center?: Vector3,
): { target: Vector3; distance: number } {
  const low = new Vector3(Infinity, Infinity, Infinity);
  const high = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const point of points) {
    low.min(point);
    high.max(point);
  }
  const target = center ?? low.add(high).multiplyScalar(0.5);
  const right = new Vector3().crossVectors(camera.up, back).normalize();
  const up = new Vector3().crossVectors(back, right);
  const slope = Math.tan((camera.fov * Math.PI) / 360) / (size.height / 2);
  const slopeX = slope * Math.max(40, (size.width - insets.left - insets.right) / 2 - margin.x);
  const slopeY = slope * Math.max(40, (size.height - insets.top - insets.bottom) / 2 - margin.y);
  let distance = 0;
  for (const point of points) {
    const from = point.clone().sub(target);
    const x = Math.abs(from.dot(right)) / slopeX;
    const y = Math.abs(from.dot(up)) / slopeY;
    distance = Math.max(distance, from.dot(back) + Math.max(x, y));
  }
  return { target, distance };
}

/** The idea under the pointer: the closest one whose ball or label is there. */
export function pick(x: number, y: number, spots: Spot[], labels: Box[]): string | null {
  let best: Spot | null = null;
  for (const spot of spots) {
    if (spot.depth <= 0 || (best && best.depth < spot.depth)) continue;
    // Small ones far away would be hard to hit.
    if (Math.hypot(spot.x - x, spot.y - y) <= Math.max(spot.radius, 6) + 4) best = spot;
  }
  if (best) return best.id;
  const label = labels.find(
    ({ left, top, width, height }) =>
      x >= left && x <= left + width && y >= top && y <= top + height,
  );
  return label?.id ?? null;
}

/** Names may cover balls up to this size, in pixels. In a big graph, there would be no room otherwise. */
const SMALL = 6;

const touches = (one: Omit<Box, "id">, other: Omit<Box, "id">) =>
  one.left < other.left + other.width + 6 &&
  other.left < one.left + one.width + 6 &&
  one.top < other.top + other.height + 2 &&
  other.top < one.top + one.height + 2;

/**
 * Finds the ideas around a place without going through all of them, because
 * with thousands of ideas, every drawing would take too long.
 */
export class Neighbourhood {
  static readonly CELL = 64;
  private readonly cells = new Map<number, Spot[]>();
  /** They reach over many cells, so they are always looked at. */
  private readonly large: Spot[] = [];

  constructor(spots: Iterable<Spot>) {
    const { CELL } = Neighbourhood;
    for (const spot of spots) {
      if (spot.radius > CELL) {
        this.large.push(spot);
        continue;
      }
      const key = this.key(Math.floor(spot.x / CELL), Math.floor(spot.y / CELL));
      const cell = this.cells.get(key);
      if (cell) cell.push(spot);
      else this.cells.set(key, [spot]);
    }
  }

  private key(column: number, row: number): number {
    return row * 100_000 + column;
  }

  /** All that are no further away from the box than this, in pixels, and some more. */
  around({ left, top, width, height }: Omit<Box, "id">, distance: number): Spot[] {
    const { CELL } = Neighbourhood;
    const found = [...this.large];
    const [first, last] = [left - distance, left + width + distance].map((x) =>
      Math.floor(x / CELL),
    );
    const end = Math.floor((top + height + distance) / CELL);
    for (let row = Math.floor((top - distance) / CELL); row <= end; row++) {
      for (let column = first!; column <= last!; column++) {
        for (const spot of this.cells.get(this.key(column, row)) ?? []) found.push(spot);
      }
    }
    return found;
  }
}

/** Picks the names to show, most important first, so that none covers another or a closer ball. */
export function chooseLabels(boxes: Box[], spots: Spot[], most: number): Box[] {
  const depths = new Map(spots.map(({ id, depth }) => [id, depth]));
  const large = new Neighbourhood(spots.filter(({ radius, depth }) => radius > SMALL && depth > 0));
  const shown: Box[] = [];
  for (const box of boxes) {
    if (shown.length >= most) break;
    const { left, top, width, height } = box;
    const free = !shown.some((other) => touches(box, other));
    if (!free) continue;
    const covers = ({ id, x, y, depth, radius }: Spot) =>
      id !== box.id &&
      // Those of topics are in front of everything.
      depth < (depths.get(box.id) ?? 0) &&
      x + radius > left &&
      x - radius < left + width &&
      y + radius > top &&
      y - radius < top + height;
    // The first few are what the person asked for.
    if (!shown.length || !large.around(box, Neighbourhood.CELL).some(covers)) shown.push(box);
  }
  return shown;
}

/** Where the name of a topic is: at one of its ideas, or in the middle of them. */
export interface NamePlace {
  side: "above" | "below" | "left" | "right" | "middle";
  /** The idea. None for the middle. */
  id: string | null;
}

/** How far around a name others count, in pixels. */
const AROUND = 24;
/** Further away than this, they count so little that they are left out. */
const FAR = 3 * AROUND;
/** From -1, where everything around is from other topics, to 1. This is clear enough. */
const CLEAR = 0.5;
/** In the middle, it is enough that most of what is around belongs to it. */
const CLEAR_IN_MIDDLE = 0.1;
/** How many ideas of a topic are tried, so that this stays quick with many. */
const MOST_TRIED = 12;

/**
 * Puts the name of a topic where it is plain that it belongs to its own ideas:
 * the first place that is clear, or else the best one. There is none if it
 * would always be closer to an idea of another topic, because that misleads.
 */
export function placeName(
  { width, height }: { width: number; height: number },
  own: Spot[],
  /** All ideas in view, its own and those of other topics. */
  all: Neighbourhood,
  options: {
    /** From far away, a name in the middle says best what it belongs to. */
    inMiddle: boolean;
    /** The part of the view that names may be in. */
    room: { left: number; right: number; top: number; bottom: number };
    /** Names that are there already. */
    taken: Box[];
    /** It stays with this idea while that is clear, so that it does not jump while turning. */
    before: NamePlace | null;
    /** The person points at it, so it is shown in any case. */
    isWanted?: boolean;
    /** Only look whether it can stay where it was, which is quick. */
    onlyBefore?: boolean;
  },
): { place: NamePlace; left: number; top: number } | null {
  const { inMiddle, room, taken, before, isWanted = false, onlyBefore = false } = options;
  const ids = new Set(own.map(({ id }) => id));
  const most = (value: (spot: Spot) => number) =>
    own.reduce((best, spot) => (value(spot) > value(best) ? spot : best)).id;
  const middle = {
    x: own.reduce((sum, { x }) => sum + x, 0) / own.length,
    y: own.reduce((sum, { y }) => sum + y, 0) / own.length,
  };
  const central = most(({ x, y }) => -Math.hypot(x - middle.x, y - middle.y));
  const places: NamePlace[] = [
    { side: "above", id: most(({ y, radius }) => radius - y) },
    { side: "above", id: central },
    { side: "below", id: most(({ y, radius }) => y + radius) },
    { side: "left", id: most(({ x, radius }) => radius - x) },
    { side: "right", id: most(({ x, radius }) => x + radius) },
    // In a crowded view, some other idea may have room.
    ...own.slice(0, MOST_TRIED).flatMap(({ id }): NamePlace[] => [
      { side: "above", id },
      { side: "below", id },
    ]),
  ];
  const isStill =
    before && (before.id ? !inMiddle && own.some(({ id }) => id === before.id) : inMiddle);
  if (inMiddle) places.unshift({ side: "middle", id: null });
  if (isStill) places.unshift(before);
  if (onlyBefore) places.splice(isStill ? 1 : 0);

  const centerOf = ({ side, id }: NamePlace): { x: number; y: number } => {
    const spot = own.find((one) => one.id === id);
    if (!spot) return middle;
    const { x, y, radius } = spot;
    if (side === "above") return { x, y: y - radius - 5 - height / 2 };
    // The name of the idea itself is between them.
    if (side === "below") return { x, y: y + radius + 22 + height / 2 };
    const beside = radius + 8 + width / 2;
    return { x: side === "left" ? x - beside : x + beside, y };
  };
  /** Null if the name may not be there. */
  const rate = (place: NamePlace) => {
    const { x, y } = centerOf(place);
    const left = Math.max(room.left, Math.min(room.right - width, x - width / 2));
    const top = Math.max(room.top, Math.min(room.bottom - height, y - height / 2));
    const distance = (spot: Spot) => {
      const across = Math.max(left - spot.x, 0, spot.x - left - width);
      const down = Math.max(top - spot.y, 0, spot.y - top - height);
      return Math.hypot(across, down);
    };
    const box = { left, top, width, height };
    const isTaken = taken.some((other) => touches(box, other));
    if (isTaken && !isWanted) return null;
    const closest = own.reduce((least, spot) => Math.min(least, distance(spot)), Infinity);
    let [mine, theirs, covered] = [0, 0, 0];
    // Whether it may stay depends only on what is closer than its own ideas.
    for (const spot of all.around(box, onlyBefore ? closest : Math.max(FAR, closest))) {
      const away = distance(spot);
      const isOwn = ids.has(spot.id);
      if (!isOwn && away < closest && !isWanted) return null;
      const nearness = Math.exp(-Math.max(0, away - spot.radius) / AROUND);
      if (isOwn) {
        mine += nearness;
        if (spot.radius > SMALL && nearness === 1) covered++;
      } else {
        theirs += nearness;
      }
    }
    const clear = (mine - theirs) / (mine + theirs || 1) - covered * 0.3 - (isTaken ? 2 : 0);
    return { place, left, top, clear };
  };
  let best: ReturnType<typeof rate> | null = null;
  for (const place of places) {
    const next = rate(place);
    if (next && (!best || next.clear > best.clear)) best = next;
    if (best && best.clear >= (best.place.id ? CLEAR : CLEAR_IN_MIDDLE)) break;
  }
  return best && { place: best.place, left: best.left, top: best.top };
}
