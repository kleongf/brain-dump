import { USUAL_LIKENESS } from "../config";
import type { OldLink } from "../db";

/**
 * The older ideas that fit the last dumps best. Each comes with the recent idea
 * that it is most alike to. One that fits several of them counts for more.
 */
export function chooseOld(
  links: OldLink[],
  likenessOf: (link: OldLink) => number | null,
  limit: number,
): OldLink[] {
  const old = new Map<string, { best: OldLink; likeness: number; misfit: number }>();
  for (const link of links) {
    const likeness = likenessOf(link) ?? USUAL_LIKENESS;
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
  const isFirst = ({ beside }: OldLink) => !taken.has(beside) && !!taken.add(beside);
  const [first, more] = [[] as OldLink[], [] as OldLink[]];
  for (const link of sorted) (isFirst(link) ? first : more).push(link);
  return [...first, ...more].slice(0, limit);
}
