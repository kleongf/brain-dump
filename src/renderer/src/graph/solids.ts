/** The five Platonic solids, as the graphics card needs them: flat faces at the same distance from the middle. */
type Direction = [number, number, number];

interface Solid {
  name: string;
  /** Where its faces look. The opposite faces are left out where every face has one. */
  faces: Direction[];
  hasOpposites: boolean;
  /** From the middle to a face, if it is 1 to a corner. */
  depth: number;
  /** From the middle to a corner, if a ball that looks as large has a radius of 1. */
  reach: number;
}

const GOLDEN = (1 + Math.sqrt(5)) / 2;
/** The same with x, y, and z in each other's place. */
const turned = (all: Direction[]): Direction[] =>
  all.flatMap(([x, y, z]): Direction[] => [
    [x, y, z],
    [y, z, x],
    [z, x, y],
  ]);
const CORNERS: Direction[] = [
  [1, 1, 1],
  [1, -1, -1],
  [-1, 1, -1],
  [-1, -1, 1],
];

export const SOLIDS: Solid[] = [
  { name: "tetrahedron", faces: CORNERS, hasOpposites: false, depth: 1 / 3, reach: 1.6 },
  {
    name: "cube",
    faces: turned([[1, 0, 0]]),
    hasOpposites: true,
    depth: Math.sqrt(1 / 3),
    reach: 1.3,
  },
  { name: "octahedron", faces: CORNERS, hasOpposites: true, depth: Math.sqrt(1 / 3), reach: 1.35 },
  {
    name: "dodecahedron",
    faces: turned([
      [0, 1, GOLDEN],
      [0, 1, -GOLDEN],
    ]),
    hasOpposites: true,
    depth: 0.794654,
    reach: 1.12,
  },
  {
    name: "icosahedron",
    faces: [
      ...CORNERS,
      ...turned([
        [0, 1 / GOLDEN, GOLDEN],
        [0, 1 / GOLDEN, -GOLDEN],
      ]),
    ],
    hasOpposites: true,
    depth: 0.794654,
    reach: 1.14,
  },
];

/**
 * How an idea looks as a solid, always the same for the same idea. The whole
 * part says which solid it is, from 1, and the rest how it is turned. 0 is a ball.
 */
export function formOf(id: string): number {
  let sum = 2166136261;
  for (const letter of id) sum = Math.imul(sum ^ letter.charCodeAt(0), 16777619);
  // Ids that differ in one letter should not look alike.
  sum = Math.imul(sum ^ (sum >>> 15), 2246822507);
  const mixed = (sum ^ (sum >>> 13)) >>> 0;
  return 1 + (mixed % SOLIDS.length) + (Math.floor(mixed / SOLIDS.length) % 1000) / 1000;
}

/** How far it reaches, compared to a ball of the same size. */
export const reachOf = (form: number) => SOLIDS[Math.floor(form) - 1]?.reach ?? 1;

const decimal = (value: number) => value.toFixed(6);
const list = (type: string, name: string, values: string[]) =>
  `const ${type} ${name}[${values.length}] = ${type}[${values.length}](${values.join(", ")});`;
const starts = SOLIDS.map((_, at) =>
  SOLIDS.slice(0, at).reduce((sum, { faces }) => sum + faces.length, 0),
);

/** The same for the graphics card. The first of each list is the ball. */
export const SOLIDS_IN_SHADER = [
  list(
    "vec3",
    "FACES",
    SOLIDS.flatMap(({ faces }) =>
      faces.map(
        (face) => `vec3(${face.map((part) => decimal(part / Math.hypot(...face))).join()})`,
      ),
    ),
  ),
  list("int", "FIRST", ["0", ...starts.map(String)]),
  list("int", "COUNT", ["0", ...SOLIDS.map(({ faces }) => String(faces.length))]),
  list("float", "DEPTH", ["1.0", ...SOLIDS.map(({ depth }) => decimal(depth))]),
  list("float", "REACH", ["1.0", ...SOLIDS.map(({ reach }) => decimal(reach))]),
  list("bool", "OPPOSITES", ["true", ...SOLIDS.map(({ hasOpposites }) => String(hasOpposites))]),
].join("\n");
