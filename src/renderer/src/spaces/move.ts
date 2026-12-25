import type { SpaceId } from "@shared/types";
import type { DragEvent } from "react";
import { toast } from "sonner";
import { showError } from "../errors";
import { createSpace, useStore } from "../store";

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? "" : "s"}`;

/** Moves ideas to another space, and offers to take it back. */
export async function moveIdeas(ids: string[], spaceId: SpaceId): Promise<void> {
  const { spaces } = useStore.getState();
  const name = spaces.find(({ id }) => id === spaceId)?.name ?? "Overall";
  const { id, ideas, links } = await window.brain.moveNodes(ids, spaceId);
  if (!ideas) return;
  toast(`Moved ${count(ideas, "idea")} to ${name}`, {
    description: links
      ? `${count(links, "link")} to ideas that stayed behind ${links === 1 ? "is" : "are"} gone.`
      : undefined,
    duration: 8000,
    action: { label: "Undo", onClick: () => void window.brain.undoMove(id).catch(showError) },
  });
}

export async function moveToNewSpace(ids: string[]): Promise<void> {
  const space = await createSpace();
  await moveIdeas(ids, space.id);
}

// ── dragging ──────────────────────────────────────────

const IDEAS = "application/x-brain-dump-ideas";

export function dragIdeas(event: DragEvent, ids: string[]): void {
  event.dataTransfer.setData(IDEAS, JSON.stringify(ids));
  event.dataTransfer.effectAllowed = "move";
}

export const hasIdeas = (event: DragEvent): boolean => event.dataTransfer.types.includes(IDEAS);

export const droppedIdeas = (event: DragEvent): string[] =>
  JSON.parse(event.dataTransfer.getData(IDEAS)) as string[];
