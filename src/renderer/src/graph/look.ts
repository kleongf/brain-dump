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

/** Paints a matte ball with a faint glow around it, which stays round at any size. */
const BALL = `
    varying vec2 at;
    varying vec3 color;
    varying float bright;
    void main() {
      float away = length(at);
      float edge = fwidth(away);
      float ball = 1.0 - smoothstep(1.0 - edge, 1.0 + edge, away);
      vec3 normal = vec3(at, sqrt(max(0.0, 1.0 - away * away)));
      // Light that wraps around it, as on paper or clay, with no highlight.
      float day = 0.5 + 0.5 * dot(normal, normalize(vec3(-0.35, 0.6, 0.7)));
      vec3 lit = color * (0.5 + 0.5 * day);
      lit *= min(bright, 1.0);
      lit += color * max(bright - 1.0, 0.0) * 0.45;
      float reach = max(0.0, 1.0 - max(away - 1.0, 0.0) / ${(GLOW - 1).toFixed(1)});
      float glow = (0.2 * exp(-(away - 1.0) * 2.2) + 0.05 * exp(-(away - 1.0) * 0.8))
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

/** Many round things at once. Each is a flat square that faces the camera, which `paint` fills. */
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
        varying vec2 at;
        varying vec3 color;
        varying float bright;
        void main() {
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
    for (const [name, size] of Object.entries({ place: 3, tone: 3, radius: 1, light: 1 })) {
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
  ): void {
    const { attributes } = this.geometry;
    attributes.place!.setXYZ(index, place.x, place.y, place.z);
    attributes.tone!.setXYZ(index, ...tone);
    attributes.radius!.setX(index, radius);
    attributes.light!.setX(index, light);
  }

  send(count: number): void {
    this.geometry.instanceCount = count;
    for (const name of ["place", "tone", "radius", "light"]) {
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
