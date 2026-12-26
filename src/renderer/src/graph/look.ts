import type { NodeKind } from "@shared/types";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  Points,
  ShaderMaterial,
} from "three";
import { SOLIDS_IN_SHADER } from "./solids";

export type Rgb = [number, number, number];

/** Reads a CSS color, such as an oklch() mixed from tokens, as three numbers from 0 to 1. */
function colorReader(): (css: string) => Rgb {
  const canvas = new OffscreenCanvas(1, 1);
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  return (css) => {
    context.fillStyle = css;
    context.fillRect(0, 0, 1, 1);
    const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
    return [red / 255, green / 255, blue / 255];
  };
}

export interface Colors {
  /** The colors of a topic, whose hue is any number from 0 to 360. */
  topic(hue: number): { cloud: Rgb; link: Rgb; name: string };
  kinds: Record<NodeKind, Rgb>;
  sky: Rgb;
  /** The two lights in the sky. */
  lights: [Rgb, Rgb];
}

/** The colors of styles.css, for the graphics card. */
export function readColors(element: Element): Colors {
  const read = colorReader();
  const style = getComputedStyle(element);
  const token = (name: string) => Number(style.getPropertyValue(name));
  const tint = token("--tint");
  const color = (light: number, strength: number, hue: string) =>
    read(`oklch(${light} ${strength * tint} ${token(hue)})`);
  const kind = (name: NodeKind) => color(0.74, 0.19, `--kind-${name}`);
  return {
    topic: (hue) => ({
      cloud: read(`oklch(0.52 ${0.19 * tint} ${hue})`),
      link: read(`oklch(0.68 ${0.17 * tint} ${hue})`),
      name: `oklch(0.87 ${0.1 * tint} ${hue})`,
    }),
    kinds: {
      idea: kind("idea"),
      question: kind("question"),
      todo: kind("todo"),
      source: kind("source"),
      made: kind("made"),
    },
    // The same numbers as .sky.
    sky: color(0.15, 0.025, "--hue"),
    lights: [color(0.27, 0.07, "--hue"), color(0.24, 0.06, "--hue-2")],
  };
}

/** How far the glow reaches, as a multiple of the ball's radius. */
const GLOW = 4;

/**
 * Paints a matte ball or solid with a faint glow around it, which stays sharp
 * at any size. A solid is what is in front of none of its faces, so it takes
 * no more corners than a ball, and thousands can be drawn at once.
 */
const BALL = `
    ${SOLIDS_IN_SHADER}
    varying vec2 at;
    varying vec3 color;
    varying float bright;
    flat varying int shape;
    flat varying mat3 pose;

    /** How much of this pixel the solid covers. Its normal goes into the last one. */
    float solid(float pixel, out vec3 normal) {
      vec3 from = vec3(at, 0.0) / REACH[shape] * pose;
      vec3 ahead = vec3(0.0, 0.0, -1.0) * pose;
      float enter = -10.0;
      float leave = 10.0;
      float enters[10];
      vec3 faces[10];
      for (int index = 0; index < COUNT[shape]; index++) {
        vec3 face = FACES[FIRST[shape] + index];
        float slope = dot(face, ahead);
        if (OPPOSITES[shape] && slope > 0.0) {
          face = -face;
          slope = -slope;
        }
        slope = slope < 0.0 ? min(slope, -0.0001) : max(slope, 0.0001);
        float reached = (DEPTH[shape] - dot(face, from)) / slope;
        faces[index] = face;
        enters[index] = slope < 0.0 ? reached : -1000.0;
        if (slope < 0.0) enter = max(enter, reached);
        else leave = min(leave, reached);
        if (OPPOSITES[shape]) leave = min(leave, (-DEPTH[shape] - dot(face, from)) / slope);
      }
      // Edges are a little round, and at least as wide as a pixel, so that they are smooth.
      float edge = max(0.03, 1.5 * pixel / REACH[shape]);
      vec3 sum = vec3(0.0);
      for (int index = 0; index < COUNT[shape]; index++)
        sum += faces[index] * max(0.0, 1.0 - (enter - enters[index]) / edge);
      normal = normalize(pose * sum);
      // Further out it can jump, where a face is seen from its side. That would leave specks.
      float inside = max(leave - enter, -0.2);
      return clamp(0.5 + inside / max(fwidth(inside), 0.00001), 0.0, 1.0);
    }

    void main() {
      float away = length(at);
      float edge = fwidth(away);
      float ball = 1.0 - smoothstep(1.0 - edge, 1.0 + edge, away);
      vec3 normal = vec3(at, sqrt(max(0.0, 1.0 - away * away)));
      // Most of the square is glow, where there is no need to look for faces.
      if (shape > 0) ball = away < REACH[shape] * 1.1 + 2.0 * edge ? solid(edge, normal) : 0.0;
      // Light that wraps around it, as on paper or clay, with no highlight.
      float day = 0.5 + 0.5 * dot(normal, normalize(vec3(-0.35, 0.6, 0.7)));
      // Flat faces need more of a difference to stand out from each other. If the idea
      // lights up, it needs less, or the faces that look away from the light would stay dark.
      float even = shape > 0 ? clamp((bright - 1.0) / 0.35, 0.0, 1.0) : 1.0;
      vec3 lit = color * mix(0.2 + 0.85 * day, 0.5 + 0.5 * day, even);
      lit *= min(bright, 1.0);
      lit += color * max(bright - 1.0, 0.0) * 0.45;
      // Beside a solid, the glow can be seen closer to the middle, where it must have no edge.
      float past = shape > 0 ? sqrt(away * away + 1.0) - 1.0 : away - 1.0;
      float reach = max(0.0, 1.0 - max(past, 0.0) / ${(GLOW - 1).toFixed(1)});
      float glow = (0.2 * exp(-past * 2.2) + 0.05 * exp(-past * 0.8))
        * reach * reach * bright * bright;
      gl_FragColor = vec4(mix(color * glow, lit, ball), ball);
    }`;

/** Paints a soft cloud. It covers a little of what is behind it, so that many clouds do not add up to white. */
const CLOUD = `
    varying vec2 at;
    varying vec3 color;
    varying float bright;
    void main() {
      float reach = max(0.0, 1.0 - length(at) / ${GLOW.toFixed(1)});
      float thick = reach * reach * bright;
      gl_FragColor = vec4(color * thick, thick);
    }`;

/** What the graphics card gets for each, and how many numbers that takes. */
const NUMBERS = { place: 3, tone: 3, radius: 1, light: 1, form: 1 };

/** Many ideas or clouds at once. Each is a flat square that faces the camera, which `paint` fills. */
class Discs extends Mesh<InstancedBufferGeometry, ShaderMaterial> {
  private room = 0;

  constructor(paint: string, order: number) {
    const material = new ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      // Balls cover what is behind them, and glows add light to it.
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      vertexShader: `
        attribute vec3 place;
        attribute vec3 tone;
        attribute float radius;
        attribute float light;
        attribute float form;
        varying vec2 at;
        varying vec3 color;
        varying float bright;
        flat varying int shape;
        flat varying mat3 pose;
        void main() {
          shape = int(form);
          // Each is turned its own way, and all turn with the view.
          vec3 turns = fract(form) * vec3(6.2832, 43.982, 308.0);
          vec3 c = cos(turns);
          vec3 s = sin(turns);
          pose = mat3(modelViewMatrix)
            * mat3(c.x, s.x, 0.0, -s.x, c.x, 0.0, 0.0, 0.0, 1.0)
            * mat3(1.0, 0.0, 0.0, 0.0, c.y, s.y, 0.0, -s.y, c.y)
            * mat3(c.z, s.z, 0.0, -s.z, c.z, 0.0, 0.0, 0.0, 1.0);
          at = position.xy * ${GLOW.toFixed(1)};
          color = tone;
          bright = light;
          vec4 center = modelViewMatrix * vec4(place, 1.0);
          center.xy += at * radius;
          gl_Position = projectionMatrix * center;
        }`,
      fragmentShader: paint,
    });
    super(new InstancedBufferGeometry(), material);
    this.frustumCulled = false;
    this.renderOrder = order;
    this.reserve(1);
  }

  /** Makes sure that this many fit. */
  reserve(count: number): void {
    if (count <= this.room) return;
    this.room = Math.max(64, count * 2);
    this.geometry.dispose();
    const plane = new PlaneGeometry(2, 2);
    this.geometry = new InstancedBufferGeometry();
    this.geometry.index = plane.index;
    this.geometry.setAttribute("position", plane.getAttribute("position"));
    for (const [name, size] of Object.entries(NUMBERS)) {
      const numbers = new InstancedBufferAttribute(new Float32Array(this.room * size), size);
      this.geometry.setAttribute(name, numbers.setUsage(DynamicDrawUsage));
    }
  }

  set(
    index: number,
    place: { x: number; y: number; z: number },
    tone: Rgb,
    radius: number,
    light: number,
    form = 0,
  ): void {
    const { attributes } = this.geometry;
    attributes.place!.setXYZ(index, place.x, place.y, place.z);
    attributes.tone!.setXYZ(index, ...tone);
    attributes.radius!.setX(index, radius);
    attributes.light!.setX(index, light);
    attributes.form!.setX(index, form);
  }

  send(count: number): void {
    this.geometry.instanceCount = count;
    for (const name of Object.keys(NUMBERS)) {
      this.geometry.attributes[name]!.needsUpdate = true;
    }
  }
}

export const makeClouds = () => new Discs(CLOUD, 0);
export const makeBalls = () => new Discs(BALL, 2);
export type { Discs };

/** The night sky of .sky, painted here because the glows can only add light to what is on the canvas. */
export function makeSky({ sky, lights }: Colors): Mesh {
  const material = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { sky: { value: sky }, first: { value: lights[0] }, second: { value: lights[1] } },
    vertexShader: `
      varying vec2 at;
      void main() {
        at = vec2(uv.x, 1.0 - uv.y);
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 sky;
      uniform vec3 first;
      uniform vec3 second;
      varying vec2 at;
      void main() {
        vec3 color = mix(second, sky, min(1.0, length((at - vec2(0.8, 0.85)) / 0.6)));
        color = mix(first, color, min(1.0, length((at - vec2(0.3, 0.2)) / vec2(0.7, 0.6))));
        // A little noise hides the steps between such dark colors.
        float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        gl_FragColor = vec4(color + (noise - 0.5) / 160.0, 1.0);
      }`,
  });
  const mesh = new Mesh(new PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -2;
  return mesh;
}

/** Faint stars far behind the ideas. They make it easier to feel how the view turns. */
export function makeStars(): Points<BufferGeometry, ShaderMaterial> {
  const count = 700;
  const places = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  for (let index = 0; index < count; index++) {
    const height = 1 - (2 * (index + 0.5)) / count;
    const across = Math.sqrt(1 - height * height);
    // Not the golden angle, which would show as spirals.
    const angle = Math.abs(Math.sin(index * 91.7) * 47453.5) % (2 * Math.PI);
    places.set([Math.cos(angle) * across, height, Math.sin(angle) * across], index * 3);
    sizes[index] = 0.7 + 1.5 * Math.abs(Math.sin(index * 12.9)) ** 6;
  }
  const geometry = new BufferGeometry()
    .setAttribute("position", new BufferAttribute(places, 3))
    .setAttribute("size", new BufferAttribute(sizes, 1));
  const material = new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: { ratio: { value: 1 } },
    vertexShader: `
      attribute float size;
      uniform float ratio;
      varying float bright;
      void main() {
        bright = size;
        // Without the camera's place, they are as far away as real stars.
        vec4 seen = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = seen;
        gl_PointSize = size * ratio * 1.4;
      }`,
    fragmentShader: `
      varying float bright;
      void main() {
        float away = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vec3(0.75, 0.8, 1.0), max(0.0, 1.0 - away) * 0.28 * bright);
      }`,
  });
  const stars = new Points(geometry, material);
  stars.frustumCulled = false;
  stars.renderOrder = -1;
  return stars;
}
