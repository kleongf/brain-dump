import { BACK_FROM, BACK_FROM_NAME } from "../config";
import type { OldLink } from "../db";

/** What is known about a link, to tell whether it is worth coming back for. */
export interface Fit {
  /** Null if the model for meaning has not read both. */
  likeness: number | null;
  /** One of the two has no notes. */
  onlyName: boolean;
}

/**
 * The older ideas that fit the last dumps best. Each comes with the recent idea
 * that it is most alike to. One that fits several of them counts for more.
 */
export function chooseOld(
  links: OldLink[],
  fitOf: (link: OldLink) => Fit,
  limit: number,
): OldLink[] {
  const old = new Map<string, { best: OldLink; likeness: number; misfit: number }>();
  for (const link of links) {
    const { likeness, onlyName } = fitOf(link);
    // Without a reason, the page could not say why it is there.
    if (!link.reason || likeness === null) continue;
    if (likeness < (onlyName ? BACK_FROM_NAME : BACK_FROM)) continue;
    const before = old.get(link.id);
    const misfit = (before?.misfit ?? 1) * (1 - likeness);
    if (before && before.likeness >= likeness) old.set(link.id, { ...before, misfit });
    else old.set(link.id, { best: link, likeness, misfit });
  }
  const sorted = [...old.values()]
    .sort((one, other) => one.misfit - other.misfit)
    .map(({ best }) => best);
  // Three that fit the same idea would all say the same.
  const taken = new Set<string>();
  const [first, more]: [OldLink[], OldLink[]] = [[], []];
  for (const link of sorted) {
    (taken.has(link.beside) ? more : first).push(link);
    taken.add(link.beside);
  }
  return [...first, ...more].slice(0, limit);
}
