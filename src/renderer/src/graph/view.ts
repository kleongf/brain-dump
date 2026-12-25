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

/** Picks the names to show, most important first, so that none covers another or a closer ball. */
export function chooseLabels(boxes: Box[], spots: Spot[], most: number): Box[] {
  const depths = new Map(spots.map(({ id, depth }) => [id, depth]));
  const shown: Box[] = [];
  for (const box of boxes) {
    if (shown.length >= most) break;
    const { left, top, width, height } = box;
    const free = shown.every(
      (other) =>
        left >= other.left + other.width + 6 ||
        other.left >= left + width + 6 ||
        top >= other.top + other.height + 2 ||
        other.top >= top + height + 2,
    );
    const covers = ({ id, x, y, depth, radius }: Spot) =>
      id !== box.id &&
      radius > SMALL &&
      depth > 0 &&
      // Those of topics are in front of everything.
      depth < (depths.get(box.id) ?? 0) &&
      x + radius > left &&
      x - radius < left + width &&
      y + radius > top &&
      y - radius < top + height;
    // The first few are what the person asked for.
    if (free && (!shown.length || !spots.some(covers))) shown.push(box);
  }
  return shown;
}
