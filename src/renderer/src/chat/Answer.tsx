import { namedIn } from "@shared/mentions";
import type { Entry } from "@shared/types";
import { memo, useMemo } from "react";
import { openNode, useStore } from "../store";
import { type Block, readBlocks, type Words } from "./format";

/** What the model wrote about a question. The ideas that it names are buttons. */
export default function Answer({ entry: { answer, found } }: { entry: Entry }) {
  const blocks = useMemo(() => readBlocks(answer), [answer]);
  // Counted as they are named, so that "the second one" is number 2.
  const named = useMemo(
    () => namedIn(answer, found.length).map((number) => found[number - 1]!),
    [answer, found],
  );
  return (
    <div className="answer mt-2 flex flex-col gap-2 border-t border-line pt-2 [overflow-wrap:anywhere]">
      {blocks.map((block, index) => (
        <Part key={index} block={block} found={found} named={named} />
      ))}
    </div>
  );
}

interface Ideas {
  found: string[];
  /** In the order in which the answer names them. */
  named: string[];
}

function Part({ block, ...ideas }: { block: Block } & Ideas) {
  if (block.type === "list") {
    const numbered = block.items.some(({ number }) => number !== null);
    const List = numbered ? "ol" : "ul";
    return (
      <List className="flex flex-col gap-1">
        {block.items.map(({ number, depth, words }, index) => (
          <li
            key={index}
            value={number ?? undefined}
            className="marker:text-ink-3"
            style={{
              listStyle: number === null ? "disc" : "decimal",
              marginLeft: `${(numbered ? 1.6 : 1.2) + depth * 1.2}em`,
            }}
          >
            <Line words={words} {...ideas} />
          </li>
        ))}
      </List>
    );
  }
  return (
    <p className={block.type === "heading" ? "font-semibold" : "whitespace-pre-wrap"}>
      <Line words={block.words} {...ideas} />
    </p>
  );
}

function Line({ words, ...ideas }: { words: Words[] } & Ideas) {
  const { found, named } = ideas;
  return words.map((part, index) => {
    if ("ideas" in part) {
      return part.ideas.map((place) => {
        const id = found[place - 1];
        return (
          id && <IdeaButton key={`${index}-${place}`} number={named.indexOf(id) + 1} id={id} />
        );
      });
    }
    if ("words" in part) {
      const Look = part.look === "strong" ? "strong" : "em";
      return (
        <Look key={index}>
          <Line words={part.words} {...ideas} />
        </Look>
      );
    }
    if (part.look === "code") {
      return (
        <code key={index} className="rounded-[4px] bg-field px-1 font-mono text-[0.9em]">
          {part.text}
        </code>
      );
    }
    return part.text;
  });
}

const IdeaButton = memo(function IdeaButton({ number, id }: { number: number; id: string }) {
  const title = useStore((state) => state.graph.nodes.find((node) => node.id === id)?.title);
  // The idea may have been deleted since.
  if (title === undefined) return null;
  return (
    <button
      type="button"
      aria-label={`${number}: ${title}`}
      title={title}
      onClick={() => openNode(id)}
      className="mx-0.5 rounded-chip bg-accent-tint px-1.5 text-[11.5px] font-medium text-accent-ink"
    >
      {number}
    </button>
  );
});
