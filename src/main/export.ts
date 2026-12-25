import type { ExportOptions, ExportPreview, Graph, Passage } from "@shared/types";
import { estimateTokens } from "./llm";

/** Write a graph down for a person or for another model to read. */
export function exportGraph(
  name: string,
  { nodes, edges }: Graph,
  passages: (nodeId: string) => Passage[],
  { format, originals, nodeIds }: ExportOptions,
): ExportPreview {
  const chosen = nodes.filter(({ id }) => !nodeIds || nodeIds.includes(id));
  const ids = new Set(chosen.map(({ id }) => id));
  const links = edges.filter(({ a, b }) => ids.has(a) && ids.has(b));
  const content = {
    name,
    nodes: chosen.map((node) => ({ ...node, ...(originals && { passages: passages(node.id) }) })),
    edges: links,
  };
  const text =
    format === "json"
      ? `${JSON.stringify(content, null, 2)}\n`
      : [
          `# ${name}`,
          ...content.nodes.map((node) =>
            [`## ${node.title}`, ...node.notes.map((note) => `- ${note.text}`)].join("\n"),
          ),
        ].join("\n\n") + "\n";
  const extension = format === "json" ? "json" : "md";
  return { text, tokens: estimateTokens(text), fileName: `${name}.${extension}` };
}
