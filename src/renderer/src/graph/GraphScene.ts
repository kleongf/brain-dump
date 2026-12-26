import type { Graph, GraphNode, Topic } from "@shared/types";
import {
  AdditiveBlending,
  Color,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { type Body, Layout, type Place } from "./layout";
import {
  type Colors,
  makeBalls,
  makeClouds,
  makeSky,
  makeStars,
  readColors,
  type Rgb,
} from "./look";
import { formOf, reachOf } from "./solids";
import {
  type Box,
  chooseLabels,
  framing,
  type Insets,
  type NamePlace,
  Neighbourhood,
  pick,
  placeName,
  type Spot,
} from "./view";

export interface Focus {
  /** The open idea. */
  nodeId: string | null;
  /** Ideas that a question found. */
  lit: string[];
  /** How much of the right side the idea's panel covers, in pixels. */
  covered: number;
}

interface Listeners {
  /** An idea was clicked, or null for the sky. */
  onPick(id: string | null): void;
  onHover(id: string | null): void;
  /** Ideas came to rest at new places. */
  onRest(places: Record<string, Place>): void;
}

/** An idea as it is drawn. */
interface Ball {
  node: GraphNode;
  body: Body;
  color: Rgb;
  radius: number;
  /** Which solid it is, and how it is turned. */
  form: number;
  /** From 0 to 1 while it appears. */
  grown: number;
  /** 1 is normal, less is dim, more glows. It moves towards `goal`. */
  light: number;
  goal: number;
  /** Made when its name could be shown for the first time, because thousands of them are slow. */
  label: HTMLElement | null;
  labelSize: { width: number; height: number };
  labelShown: boolean;
}

/** A topic as it is drawn: a cloud of color, with a name above it. */
interface Group {
  topic: Topic;
  hue: number;
  color: Rgb;
  /** Of the links inside it. */
  linkColor: Rgb;
  middle: Vector3;
  radius: number;
  label: HTMLButtonElement;
  labelSize: { width: number; height: number };
  /** Where its name was last. */
  place: NamePlace | null;
  /** Whether the last drawing had a place for its name. */
  isPlaced: boolean;
}

interface Flight {
  start: number;
  length: number;
  from: { target: Vector3; back: Vector3; distance: number; shift: [number, number] };
  to: { target: Vector3; back: Vector3; distance: number; shift: [number, number] };
}

const SMALLEST_BALL = 4.2;
const MOST_LABELS = 40;
/** Smaller balls than this, in pixels, have no name unless they matter. */
const SMALLEST_NAMED = 4.5;
const FLIGHT = 1100;
/** Room around a ball for its glow and name, in pixels. */
const MARGIN = { x: 80, y: 30 };
/** How long each drawing may look for new places for the names of topics while the view moves. */
const NAMING_MS = 2;
/** Of this many ideas, the largest in view, names are considered. Each new one takes time to make. */
const MOST_CONSIDERED = 5 * MOST_LABELS;
/** Smaller topics have no cloud and no name. */
const SMALLEST_TOPIC = 3;
/** How much of the view a topic may fill, from its middle, before its name makes room for those of its ideas. */
const TOPIC_FILLS = 0.42;
/** How far to turn on the way to an idea, so that one sees the depth. */
const TURN = 0.35;
const UP = new Vector3(0, 1, 0);

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const ease = (part: number) => (part < 0.5 ? 4 * part ** 3 : 1 - (2 - 2 * part) ** 3 / 2);

/** Always the same for an idea, so its topic keeps its color. */
function hueOf(id: string): number {
  let sum = 0;
  for (const letter of id) sum = (sum * 31 + letter.charCodeAt(0)) % 9973;
  return (sum * 137.5) % 360;
}

/** The hue itself, or one further around the circle that is not like those in use. */
function freeHue(wanted: number, used: number[]): number {
  const apart = 180 / (used.length + 2);
  const isFree = (hue: number) =>
    used.every((other) => Math.abs(((hue - other + 540) % 360) - 180) >= apart);
  const hues = Array.from({ length: 24 }, (_, step) => (wanted + step * 15) % 360);
  return hues.find(isFree) ?? wanted;
}

const mix = (from: number, to: number, part: number) => from + (to - from) * part;

/**
 * The 3D view. It draws only while something moves: the ideas, the camera, or
 * the light on them. Everything that can start a movement calls `wake`.
 */
export class GraphScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(50, 1, 1, 20_000);
  private readonly controls: OrbitControls;
  private readonly layout = new Layout();
  private readonly colors: Colors;
  private readonly balls = makeBalls();
  /** A cloud of color behind each topic. */
  private readonly clouds = makeClouds();
  private readonly links: LineSegments2;
  /** Links that belong to what is in focus. */
  private readonly brightLinks: LineSegments2;
  private readonly labels = document.createElement("div");
  /** The names of topics are buttons, so that the keyboard and screen readers get to them. */
  private readonly topicList = document.createElement("ul");
  private readonly watcher: ResizeObserver;
  /** Stops waiting for a screen that is sharper, or less sharp. */
  private forgetScreen = () => {};
  private readonly stars = makeStars();

  private readonly shown = new Map<string, Ball>();
  private edges: Graph["edges"] = [];
  private focus: Focus = { nodeId: null, lit: [], covered: 0 };
  private solids = false;
  private hovered: string | null = null;
  private groups = new Map<string, Group>();
  private hoveredGroup: string | null = null;
  private neighbours = new Map<string, Set<string>>();
  private size = { width: 1, height: 1 };
  private frame = 0;
  private lastDrawn = 0;
  /** How far the camera was from what it looks at. */
  private drawnFrom = 0;
  /** The last drawing was one of a row. */
  private wasMoving = false;
  private flight: Flight | null = null;
  /** How far the middle of the view is from the middle of the canvas. */
  private shift: [number, number] = [0, 0];
  /** The person has turned or zoomed since the camera last moved by itself. */
  private steered = false;
  /** The topic that each idea is in. */
  private groupOf = new Map<string, string>();
  private linksMoved = true;
  private spots: Spot[] = [];
  private labelBoxes: Box[] = [];
  private topicBoxes: Box[] = [];
  private pressed: { x: number; y: number } | null = null;

  constructor(
    private readonly host: HTMLElement,
    private readonly listeners: Listeners,
  ) {
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: "low-power" });
    const canvas = this.renderer.domElement;
    canvas.setAttribute("aria-hidden", "true");
    canvas.className = "absolute inset-0 outline-none";
    this.labels.setAttribute("aria-hidden", "true");
    this.labels.className = "pointer-events-none absolute inset-0 overflow-hidden";
    this.topicList.setAttribute("aria-label", "Topics");
    this.topicList.className = "pointer-events-none absolute inset-0 overflow-hidden";
    host.append(canvas, this.labels, this.topicList);

    this.colors = readColors(host);
    const line = { vertexColors: true, transparent: true, depthTest: false, depthWrite: false };
    const makeLinks = (linewidth: number, opacity: number) => {
      const material = new LineMaterial({
        ...line,
        linewidth,
        opacity,
        blending: AdditiveBlending,
      });
      const links = new LineSegments2(new LineSegmentsGeometry(), material);
      links.frustumCulled = false;
      links.renderOrder = 1;
      return links;
    };
    this.links = makeLinks(1.4, 0.5);
    this.brightLinks = makeLinks(2.6, 0.95);
    this.scene.add(
      makeSky(this.colors),
      this.stars,
      this.clouds,
      this.links,
      this.brightLinks,
      this.balls,
    );

    this.camera.position.set(0, 40, 400);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.rotateSpeed = 0.7;
    this.controls.zoomToCursor = true;
    this.controls.minDistance = 25;
    this.controls.addEventListener("start", () => {
      this.flight = null;
      this.steered = true;
      this.wake();
    });
    this.controls.addEventListener("change", () => this.wake());

    canvas.addEventListener("pointermove", (event) => this.pointAt(event));
    // Not pointerleave, which comes after the strip has heard that the pointer is on one of its marks.
    canvas.addEventListener("pointerout", () => {
      this.hover(null);
      this.hoverGroup(null);
    });
    canvas.addEventListener("pointerdown", ({ offsetX: x, offsetY: y }) => {
      this.pressed = { x, y };
    });
    canvas.addEventListener("pointerup", ({ offsetX: x, offsetY: y, button }) => {
      const { pressed } = this;
      this.pressed = null;
      // Otherwise the person turned the view.
      if (button !== 0 || !pressed || Math.hypot(x - pressed.x, y - pressed.y) > 4) return;
      const group = pick(x, y, [], this.topicBoxes);
      if (group) this.flyToGroup(group);
      else this.listeners.onPick(pick(x, y, this.spots, this.labelBoxes));
    });
    canvas.addEventListener("webglcontextrestored", () => this.wake());

    this.watcher = new ResizeObserver(() => this.resize());
    this.watcher.observe(host);
    this.fitScreen();
    this.resize();
    // Names are wider or narrower once the font is there.
    void document.fonts.ready.then(() => {
      for (const one of [...this.shown.values(), ...this.groups.values()]) this.measure(one);
      this.wake();
    });
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.frame = -1;
    this.watcher.disconnect();
    this.forgetScreen();
    this.controls.dispose();
    this.balls.geometry.dispose();
    this.clouds.geometry.dispose();
    this.renderer.dispose();
    // A window only gets a few of these, and each space makes a new one.
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.labels.remove();
    this.topicList.remove();
  }

  // ── what to show ────────────────────────────────────

  setGraph(graph: Graph): void {
    const first = this.shown.size === 0;
    this.edges = graph.edges;
    this.neighbours = new Map(graph.nodes.map(({ id }) => [id, new Set<string>()]));
    for (const { a, b } of graph.edges) {
      this.neighbours.get(a)?.add(b);
      this.neighbours.get(b)?.add(a);
    }
    this.setGroups(graph.topics.filter(({ nodeIds }) => nodeIds.length >= SMALLEST_TOPIC));
    this.layout.update(graph);
    if (this.layout.moving && (first || reducedMotion.matches)) {
      // A very large graph goes on in the drawings, so that the window does not freeze.
      if (this.settle(reducedMotion.matches ? Infinity : 150)) this.rest();
    }

    const left = new Set(this.shown.keys());
    const renamed: Ball[] = [];
    for (const node of graph.nodes) {
      left.delete(node.id);
      const links = this.neighbours.get(node.id)!.size;
      const look = {
        node,
        color: this.colors.kinds[node.kind],
        // A file is never mentioned.
        radius:
          SMALLEST_BALL + 1.5 * Math.sqrt(links) + 1.2 * Math.sqrt(Math.max(0, node.mentions - 1)),
      };
      const old = this.shown.get(node.id);
      const ball: Ball = old
        ? Object.assign(old, look)
        : {
            ...look,
            body: this.layout.bodies.get(node.id)!,
            form: formOf(node.id),
            grown: reducedMotion.matches ? 1 : 0,
            light: 1,
            goal: 1,
            label: null,
            labelSize: { width: 0, height: 0 },
            labelShown: false,
          };
      this.shown.set(node.id, ball);
      if (!ball.label) continue;
      if (ball.label.textContent !== node.title) renamed.push(ball);
      this.write(ball.label, node);
    }
    // After all of them have changed, or the browser would arrange the names again for each.
    for (const ball of renamed) this.measure(ball);
    for (const id of left) {
      this.shown.get(id)!.label?.remove();
      this.shown.delete(id);
    }
    this.balls.reserve(this.shown.size);
    this.clouds.reserve(this.groups.size);
    this.light();
    if (first) this.showAll(false);
  }

  private setGroups(topics: Topic[]): void {
    const before = this.groups;
    const hues = topics.flatMap(({ id }) => before.get(id)?.hue ?? []);
    this.groups = new Map(
      topics.map((topic) => {
        const old = before.get(topic.id);
        before.delete(topic.id);
        if (old) return [topic.id, Object.assign(old, { topic })];
        const hue = freeHue(hueOf(topic.id), hues);
        hues.push(hue);
        return [topic.id, this.makeGroup(topic, hue)];
      }),
    );
    for (const { label } of before.values()) label.parentElement!.remove();
    if (this.hoveredGroup && !this.groups.has(this.hoveredGroup)) this.hoveredGroup = null;
    // The largest first, for the keyboard and screen readers as well.
    [...this.groups.values()].forEach(({ label }, index) => {
      const item = label.parentElement!;
      const there = this.topicList.children[index]!;
      if (there !== item) there.before(item);
    });
    const changed = [...this.groups.values()].filter(({ topic, label }) => {
      // Larger topics have larger names.
      const size = `${Math.min(19, 13 + Math.sqrt(topic.nodeIds.length) * 0.7).toFixed(1)}px`;
      if (label.textContent === topic.name && label.style.fontSize === size) return false;
      label.textContent = topic.name;
      label.style.fontSize = size;
      return true;
    });
    for (const group of changed) this.measure(group);
    this.groupOf = new Map(topics.flatMap(({ id, nodeIds }) => nodeIds.map((node) => [node, id])));
  }

  private makeGroup(topic: Topic, hue: number): Group {
    const { cloud, link, name } = this.colors.topic(hue);
    const label = document.createElement("button");
    label.type = "button";
    label.className = "graph-label graph-topic";
    label.dataset.topic = topic.id;
    label.style.color = name;
    // The pointer goes through to the canvas, so that one can also turn and zoom from here.
    label.addEventListener("click", () => this.flyToGroup(topic.id));
    label.addEventListener("focus", () => {
      if (label.matches(":focus-visible")) this.hoverGroup(topic.id);
    });
    label.addEventListener("blur", () => this.hoverGroup(null));
    const item = document.createElement("li");
    item.append(label);
    this.topicList.append(item);
    const labelSize = { width: 0, height: 0 };
    return {
      topic,
      hue,
      color: cloud,
      linkColor: link,
      middle: new Vector3(),
      radius: 0,
      label,
      labelSize,
      place: null,
      isPlaced: false,
    };
  }

  /** Draws ideas as solids, or as balls. */
  setSolids(solids: boolean): void {
    this.solids = solids;
    this.wake();
  }

  setFocus(focus: Focus): void {
    const before = this.focus;
    this.focus = focus;
    this.light();
    const animate = this.lastDrawn > 0;
    const opened = focus.nodeId !== before.nodeId ? this.shown.get(focus.nodeId ?? "") : undefined;
    const found = focus.lit.join() !== before.lit.join() ? focus.lit : [];
    if (opened) {
      const near = [...this.neighbours.get(opened.node.id)!];
      this.fly([opened.node.id, ...near], animate, opened.body);
    } else if (found.length) {
      this.fly(found, animate);
    } else if (focus.covered !== before.covered) {
      this.move(
        this.controls.target.clone(),
        this.camera.position.distanceTo(this.controls.target),
        animate,
        0,
      );
    }
  }

  /** Shows an idea's name and brightens it, as if the pointer were on it. */
  hover(id: string | null): void {
    if (id === this.hovered) return;
    this.hovered = id;
    this.renderer.domElement.style.cursor = id ? "pointer" : "";
    this.listeners.onHover(id);
    this.light();
  }

  /** Shows which ideas are in a topic. */
  private hoverGroup(id: string | null): void {
    if (id === this.hoveredGroup) return;
    this.hoveredGroup = id;
    this.renderer.domElement.style.cursor = id ? "pointer" : "";
    this.light();
  }

  private flyToGroup(id: string): void {
    this.fly(this.groups.get(id)!.topic.nodeIds, true);
    // Otherwise the view would go back when the window changes its size.
    this.steered = true;
  }

  showAll(animate = true): void {
    this.fly([...this.shown.keys()], animate, undefined, 0);
  }

  // ── the camera ──────────────────────────────────────

  private get insets(): Insets {
    return { left: 44, right: this.focus.covered, top: 56, bottom: 56 };
  }

  /** Go where all of these can be seen, or close to `center` if there is one. */
  private fly(ids: string[], animate: boolean, center?: Body, turn = TURN): void {
    const points = ids.flatMap((id) => {
      const body = this.shown.get(id)?.body;
      return body ? [new Vector3(body.x, body.y, body.z)] : [];
    });
    if (!points.length) return;
    const back = this.back().applyAxisAngle(UP, animate && !reducedMotion.matches ? turn : 0);
    const place = center && new Vector3(center.x, center.y, center.z);
    const { target, distance } = framing(
      points,
      this.camera,
      back,
      this.size,
      this.insets,
      MARGIN,
      place,
    );
    // Neighbours can be far away. The idea itself matters more.
    this.move(target, Math.min(Math.max(distance, 140), place ? 420 : Infinity), animate, turn);
  }

  /** From what the camera looks at to the camera. */
  private back(): Vector3 {
    return this.camera.position.clone().sub(this.controls.target).normalize();
  }

  private move(target: Vector3, distance: number, animate: boolean, turn: number): void {
    const { left, right, top, bottom } = this.insets;
    const calm = !animate || reducedMotion.matches;
    const back = this.back();
    this.flight = {
      start: performance.now(),
      length: calm ? 0 : FLIGHT,
      from: {
        target: this.controls.target.clone(),
        back,
        distance: this.camera.position.distanceTo(this.controls.target),
        shift: this.shift,
      },
      to: {
        target,
        back: back.clone().applyAxisAngle(UP, calm ? 0 : turn),
        distance,
        shift: [(right - left) / 2, (bottom - top) / 2],
      },
    };
    this.steered = false;
    this.wake();
  }

  private advance(now: number): void {
    const { flight } = this;
    if (!flight) return;
    const { from, to } = flight;
    const part = flight.length ? Math.min(1, (now - flight.start) / flight.length) : 1;
    const eased = ease(part);
    this.controls.target.lerpVectors(from.target, to.target, eased);
    const distance = from.distance * (to.distance / from.distance) ** eased;
    const back = from.back.clone().lerp(to.back, eased).normalize();
    this.camera.position.copy(this.controls.target).addScaledVector(back, distance);
    this.shift = [mix(from.shift[0], to.shift[0], eased), mix(from.shift[1], to.shift[1], eased)];
    if (part === 1) this.flight = null;
  }

  /** The window can move to another screen, where the same size has more pixels. */
  private fitScreen(): void {
    this.renderer.setPixelRatio(devicePixelRatio);
    this.stars.material.uniforms.ratio!.value = devicePixelRatio;
    const screen = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    const change = () => {
      this.fitScreen();
      this.resize();
    };
    screen.addEventListener("change", change, { once: true });
    this.forgetScreen = () => screen.removeEventListener("change", change);
  }

  private resize(): void {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height) return;
    this.size = { width, height };
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    if (!this.steered && this.shown.size && !this.focus.nodeId && !this.focus.lit.length) {
      this.showAll(false);
    }
    // Resizing clears the canvas, so waiting for the next frame would flicker.
    this.draw(performance.now());
  }

  // ── light ───────────────────────────────────────────

  /** Decide how bright everything is. */
  private light(): void {
    const { nodeId, lit } = this.focus;
    const found = new Set(lit);
    const near = this.neighbours.get(nodeId ?? "");
    const calm = !near && !found.size;
    const inGroup = this.hoveredGroup && this.groups.get(this.hoveredGroup)?.topic.nodeIds;
    const members = calm && inGroup ? new Set(inGroup) : null;
    for (const [id, ball] of this.shown) {
      ball.goal =
        id === nodeId || id === this.hovered
          ? 1.6
          : found.has(id)
            ? 1.45
            : near?.has(id)
              ? 1.05
              : members
                ? members.has(id)
                  ? 1.15
                  : 0.3
                : calm
                  ? ball.node.done
                    ? 0.55
                    : 1
                  : 0.3;
      if (reducedMotion.matches) ball.light = ball.goal;
    }
    this.linksMoved = true;
    this.wake();
  }

  private isBright({ a, b }: { a: string; b: string }): boolean {
    const { nodeId, lit } = this.focus;
    const ends = [this.hovered, nodeId];
    return ends.includes(a) || ends.includes(b) || (lit.includes(a) && lit.includes(b));
  }

  // ── drawing ─────────────────────────────────────────

  /** Something is about to change on screen. */
  private wake(): void {
    if (this.frame !== 0) return;
    this.host.dataset.drawing = "true";
    this.frame = requestAnimationFrame((now) => {
      this.frame = 0;
      this.draw(now);
      if (!this.frame) this.host.dataset.drawing = "false";
    });
  }

  private draw(now: number): void {
    // After a pause, the first step should not be a jump.
    const passed = Math.min(50, now - this.lastDrawn);
    const sinceLast = this.wasMoving ? Math.min(1000, now - this.lastDrawn) : 16;
    this.lastDrawn = now;
    let more = false;
    if (this.layout.moving) {
      // As many steps as time has passed, so that it does not take longer where drawing is
      // slow. At most half of the time goes into them, or the window would stop answering.
      if (this.settle(Math.max(30, sinceLast / 2), sinceLast / 12)) this.rest();
      this.linksMoved = true;
      more = true;
    }
    const part = 1 - Math.exp(-passed / 110);
    for (const ball of this.shown.values()) {
      if (ball.light !== ball.goal) {
        ball.light = mix(ball.light, ball.goal, part);
        if (Math.abs(ball.light - ball.goal) < 0.01) ball.light = ball.goal;
        this.linksMoved = true;
        more = true;
      }
      if (ball.grown < 1) {
        ball.grown = Math.min(1, ball.grown + passed / 600);
        this.linksMoved = true;
        more = true;
      }
    }
    this.advance(now);
    if (this.flight) more = true;
    // The controls zoom before the drawing, and do not mention it here.
    const away = this.camera.position.distanceTo(this.controls.target);
    const isZooming = Math.abs(away - this.drawnFrom) > away / 1000;
    this.drawnFrom = away;
    // Turning asks for the next drawing by itself. It goes on for a little after the person lets go.
    const isMoving = this.controls.update() || isZooming;
    const { width, height } = this.size;
    this.camera.setViewOffset(width, height, ...this.shift, width, height);
    this.camera.updateMatrixWorld();
    if (this.linksMoved) this.placeLinks();
    this.placeClouds();
    this.placeBalls();
    this.renderer.render(this.scene, this.camera);
    this.placeLabels(more || isMoving);
    this.wasMoving = more;
    // Names find their final places in the first drawing in which nothing moves.
    if (more || isZooming) this.wake();
  }

  /** Move the ideas towards their places, for so many milliseconds or steps. Returns whether they rest. */
  private settle(milliseconds: number, steps = Infinity): boolean {
    const start = performance.now();
    for (let done = 0; ; done++) {
      if (this.layout.step()) return true;
      if (done + 1 >= steps || performance.now() - start > milliseconds) return false;
    }
  }

  /** The layout is done. */
  private rest(): void {
    const places: Record<string, Place> = {};
    const round = (number: number) => Math.round(number * 10) / 10;
    for (const { id, x, y, z } of this.layout.bodies.values()) {
      const place: Place = [round(x), round(y), round(z)];
      const old = this.shown.get(id)?.node.place;
      if (place.some((number, axis) => number !== old?.[axis])) places[id] = place;
    }
    if (Object.keys(places).length) this.listeners.onRest(places);
    const { nodeId, lit } = this.focus;
    if (!this.steered && !nodeId && !lit.length && this.lastDrawn) this.showAll();
  }

  private placeBalls(): void {
    const { width, height } = this.size;
    const scale = height / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    const point = new Vector3();
    const seen = [...this.shown.values()].map((ball) => {
      point.set(ball.body.x, ball.body.y, ball.body.z).applyMatrix4(this.camera.matrixWorldInverse);
      const depth = -point.z;
      const radius = ball.radius * (1 - (1 - ball.grown) ** 3);
      point.applyMatrix4(this.camera.projectionMatrix);
      const spot: Spot = {
        id: ball.node.id,
        x: ((point.x + 1) / 2) * width,
        y: ((1 - point.y) / 2) * height,
        depth,
        radius: depth > 0 ? (radius * (this.solids ? reachOf(ball.form) : 1) * scale) / depth : 0,
      };
      return { ball, spot, radius };
    });
    // From back to front, because each is painted over what is behind it.
    seen.sort((one, other) => other.spot.depth - one.spot.depth);
    const middle = this.camera.position.distanceTo(this.controls.target);
    seen.forEach(({ ball, spot, radius }, index) => {
      // What is far behind the middle fades into the sky.
      const far = Math.min(1, Math.max(0, (spot.depth / middle - 0.9) / 1.6));
      const light = ball.light * (1 - 0.55 * far);
      this.balls.set(index, ball.body, ball.color, radius, light, this.solids ? ball.form : 0);
    });
    this.balls.send(seen.length);
    this.spots = seen.map(({ spot }) => spot);
  }

  private placeClouds(): void {
    const { nodeId, lit } = this.focus;
    // With many topics, there are many clouds in front of each other.
    const strength =
      (nodeId || lit.length ? 0.2 : 0.42) / Math.sqrt(Math.max(1, this.groups.size / 5));
    [...this.groups.values()].forEach((group, index) => {
      const { topic, color, middle } = group;
      const balls = topic.nodeIds.map((id) => this.shown.get(id)!);
      middle.set(0, 0, 0);
      for (const { body } of balls) middle.add(body);
      middle.divideScalar(balls.length);
      let wide = 0;
      for (const { body } of balls) wide += middle.distanceTo(body);
      const radius = 14 + (0.7 * wide) / balls.length;
      group.radius = 14 + wide / balls.length;
      // It thins out as the camera comes close, instead of vanishing when it is inside.
      const depth = -middle.clone().applyMatrix4(this.camera.matrixWorldInverse).z;
      const near = Math.min(1, Math.max(0, depth / (radius * 4) - 0.2));
      this.clouds.set(index, middle, color, radius, strength * near);
    });
    this.clouds.send(this.groups.size);
  }

  private placeLinks(): void {
    this.linksMoved = false;
    const color = new Color();
    // Many links on top of each other would hide the ideas and their topics.
    this.links.material.opacity = 0.5 * Math.min(1, Math.sqrt(200 / this.edges.length));
    const room = this.edges.length * 6;
    const makeGroup = () => ({
      places: new Float32Array(room),
      colors: new Float32Array(room),
      used: 0,
    });
    const groups = { normal: makeGroup(), bright: makeGroup() };
    for (const edge of this.edges) {
      const one = this.shown.get(edge.a);
      const other = this.shown.get(edge.b);
      if (!one || !other) continue;
      const isBright = this.isBright(edge);
      const topic = this.groupOf.get(edge.a);
      const across = topic !== this.groupOf.get(edge.b) && !isBright;
      const inside = across || isBright ? undefined : this.groups.get(topic ?? "")?.linkColor;
      const strength =
        Math.min(one.light, other.light, 1) * Math.min(one.grown, other.grown) * (across ? 0.6 : 1);
      const group = groups[isBright ? "bright" : "normal"];
      for (const { body, color: tone } of [one, other]) {
        color.setRGB(...(inside ?? tone), SRGBColorSpace).multiplyScalar(strength ** 1.5);
        group.places.set([body.x, body.y, body.z], group.used);
        group.colors.set([color.r, color.g, color.b], group.used);
        group.used += 3;
      }
    }
    for (const [links, { places, colors, used }] of [
      [this.links, groups.normal],
      [this.brightLinks, groups.bright],
    ] as const) {
      links.visible = used > 0;
      if (!links.visible) continue;
      // The graphics card can keep its memory while there are as many as before.
      if (links.geometry.instanceCount !== used / 6) {
        links.geometry.dispose();
        links.geometry = new LineSegmentsGeometry();
      }
      links.geometry.setPositions(places.subarray(0, used)).setColors(colors.subarray(0, used));
    }
  }

  // ── names ───────────────────────────────────────────

  /** For those that have none yet. */
  private makeLabels(balls: Ball[]): void {
    const made = balls.filter((ball) => !ball.label);
    for (const ball of made) {
      const label = document.createElement("span");
      label.className = "graph-label";
      label.dataset.label = ball.node.id;
      this.write(label, ball.node);
      ball.label = label;
    }
    this.labels.append(...made.map(({ label }) => label!));
    for (const ball of made) this.measure(ball);
  }

  private write(label: HTMLElement, { title, done }: GraphNode): void {
    label.textContent = title;
    label.style.textDecoration = done ? "line-through" : "";
  }

  private measure({ label, labelSize }: Pick<Ball | Group, "label" | "labelSize">): void {
    if (!label) return;
    labelSize.width = label.offsetWidth;
    labelSize.height = label.offsetHeight;
  }

  private placeLabels(isMoving: boolean): void {
    const { nodeId, lit, covered } = this.focus;
    const near = this.neighbours.get(nodeId ?? "");
    const { height } = this.size;
    const width = this.size.width - covered;
    const seen = this.spots.filter(
      ({ x, y, depth }) => depth > 0 && x > 0 && x < width && y > 0 && y < height,
    );
    const nameable = seen.flatMap((spot) => {
      const { id, radius } = spot;
      const ball = this.shown.get(id)!;
      // Big and close ideas first. Names that are there already stay if they can.
      const rank =
        (id === this.hovered || id === nodeId ? 1000 : 0) +
        (lit.includes(id) ? 500 : 0) +
        (near?.has(id) ? 250 : 0) +
        radius * (ball.labelShown ? 1.3 : 1);
      return rank >= 250 || radius > SMALLEST_NAMED ? [{ spot, ball, rank }] : [];
    });
    const candidates = nameable
      .sort((one, other) => other.rank - one.rank)
      .slice(0, MOST_CONSIDERED);
    this.makeLabels(candidates.map(({ ball }) => ball));
    const ranked = candidates.map(({ spot, ball, rank }): Box & { rank: number } => {
      const size = ball.labelSize;
      return {
        rank,
        id: spot.id,
        left: Math.max(44, Math.min(width - size.width - 4, spot.x - size.width / 2)),
        top: spot.y + spot.radius + 4,
        ...size,
      };
    });
    const all = [...ranked, ...this.topicLabels(width, seen, isMoving)].sort(
      (one, other) => other.rank - one.rank,
    );
    const chosen = chooseLabels(all, this.spots, MOST_LABELS);
    this.labelBoxes = chosen.filter(({ id }) => this.shown.has(id));
    this.topicBoxes = chosen.filter(({ id }) => this.groups.has(id));
    const boxes = new Map(chosen.map((box) => [box.id, box]));
    for (const [id, { label }] of this.groups) {
      const box = boxes.get(id);
      const isDim = this.hoveredGroup && this.hoveredGroup !== id;
      label.style.opacity = box ? (isDim ? "0.4" : "1") : "0";
      if (box)
        label.style.transform = `translate(${box.left.toFixed(1)}px, ${box.top.toFixed(1)}px)`;
    }
    for (const [id, ball] of this.shown) {
      const box = boxes.get(id);
      if (!ball.label || (!box && !ball.labelShown)) continue;
      ball.labelShown = Boolean(box);
      const { style } = ball.label;
      style.opacity = box ? (ball.goal < 0.5 ? "0.4" : "1") : "0";
      if (box) style.transform = `translate(${box.left.toFixed(1)}px, ${box.top.toFixed(1)}px)`;
    }
  }

  /** Where the names of topics would be: next to their ideas, as long as most can be seen. */
  private topicLabels(right: number, seen: Spot[], isMoving: boolean): (Box & { rank: number })[] {
    // Next to an open idea, or those that were found, they would only be in the way.
    if (this.focus.nodeId || this.focus.lit.length) return [];
    const { width, height } = this.size;
    const scale = height / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    const point = new Vector3();
    const all = new Neighbourhood(seen);
    const spotsOf = new Map<string, Spot[]>();
    for (const spot of seen) {
      const group = this.groupOf.get(spot.id);
      if (group === undefined) continue;
      const spots = spotsOf.get(group);
      if (spots) spots.push(spot);
      else spotsOf.set(group, [spot]);
    }
    const ranked = [...this.groups]
      .map(([id, group]) => {
        const isHovered = id === this.hoveredGroup;
        return { id, group, isHovered, rank: isHovered ? 2000 : 100 + group.topic.nodeIds.length };
      })
      .sort((one, other) => other.rank - one.rank);
    const placed: (Box & { rank: number })[] = [];
    const start = performance.now();
    for (const { id, group, isHovered, rank } of ranked) {
      if (placed.length >= MOST_LABELS) break;
      const { middle, radius, labelSize } = group;
      point.copy(middle).applyMatrix4(this.camera.matrixWorldInverse);
      const depth = -point.z;
      const wide = (radius * scale) / depth;
      if (depth <= 0 || (wide > TOPIC_FILLS * Math.min(right, height) && !isHovered)) continue;
      point.applyMatrix4(this.camera.projectionMatrix);
      const x = ((point.x + 1) / 2) * width;
      const y = ((1 - point.y) / 2) * height;
      const own = spotsOf.get(id);
      if (!own || x < 0 || x > right || y < 0 || y > height) continue;
      const options = {
        inMiddle: (SMALLEST_BALL * scale) / depth < SMALLEST_NAMED,
        room: { left: 44, right: right - 4, top: 52, bottom: height - 4 },
        taken: placed,
        before: group.place,
        isWanted: isHovered,
      };
      // While the view moves, names mostly stay with their idea. To find new places
      // for all of them each time would make it stutter. The one that somebody points
      // at stays as well, or a click would miss it.
      const canStay =
        (isMoving || isHovered) && group.isPlaced
          ? placeName(labelSize, own, all, { ...options, onlyBefore: true })
          : null;
      const isLate = isMoving && !isHovered && performance.now() - start > NAMING_MS;
      const found = canStay ?? (isLate ? null : placeName(labelSize, own, all, options));
      group.isPlaced = Boolean(found);
      if (!found) continue;
      group.place = found.place;
      placed.push({ id, rank, left: found.left, top: found.top, ...labelSize });
    }
    return placed;
  }

  private pointAt({ offsetX: x, offsetY: y, buttons }: PointerEvent): void {
    // While turning, whatever passes under the pointer is not meant.
    if (buttons) return;
    const group = pick(x, y, [], this.topicBoxes);
    this.hover(group ? null : pick(x, y, this.spots, this.labelBoxes));
    this.hoverGroup(group);
  }
}
