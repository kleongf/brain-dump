import type { NodeKind, Space } from "@shared/types";
import type { CSSProperties } from "react";

/** For the "tone" classes in styles.css, which color one thing by its own hue. */
export const tone = (hue: number | string) => ({ "--tone": hue }) as CSSProperties;

export const kindTone = (kind: NodeKind) => tone(`var(--kind-${kind})`);

/** Goes around the color wheel by the golden angle, so spaces made in a row look different. */
export function spaceTone(spaces: Space[], { createdAt }: Space): CSSProperties {
  const older = spaces.filter((other) => other.createdAt < createdAt).length;
  return tone((15 + older * 137.5) % 360);
}
