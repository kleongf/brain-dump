/** The few parts of d3-force-3d that layout.ts uses. It comes without types. */
declare module "d3-force-3d" {
  interface Force<Body> {
    (alpha: number): void;
    initialize?(bodies: Body[]): void;
  }
  interface Simulation<Body> {
    nodes(bodies: Body[]): this;
    force(name: string, force: Force<Body> | null): this;
    alpha(): number;
    alpha(alpha: number): this;
    alphaMin(): number;
    alphaDecay(decay: number): this;
    stop(): this;
    tick(count?: number): this;
  }
  interface LinkForce<Body> extends Force<Body> {
    id(id: (body: Body) => string): this;
    distance(distance: number): this;
    /** Once the simulation has them, links have bodies in place of IDs. */
    strength(strength: (link: { source: Body; target: Body }) => number): this;
  }
  interface ChargeForce<Body> extends Force<Body> {
    strength(strength: number): this;
    distanceMax(distance: number): this;
  }
  export function forceSimulation<Body>(bodies: Body[], dimensions: 3): Simulation<Body>;
  export function forceLink<Body>(links: { source: string; target: string }[]): LinkForce<Body>;
  export function forceManyBody<Body>(): ChargeForce<Body>;
  export function forceCollide<Body>(radius: number): Force<Body>;
}
