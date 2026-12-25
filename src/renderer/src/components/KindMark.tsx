import type { NodeKind } from "@shared/types";
import { CircleQuestionMark, FileText, Globe, Lightbulb, ListTodo } from "lucide-react";
import { kindTone } from "../colors";

const ICONS = {
  idea: Lightbulb,
  question: CircleQuestionMark,
  todo: ListTodo,
  source: FileText,
} satisfies Record<NodeKind, unknown>;

export const KIND_NAMES: Record<NodeKind, string> = {
  idea: "Idea",
  question: "Question",
  todo: "Todo",
  source: "File",
};

/** Shows what kind of idea something is, by its color and icon. */
export default function KindMark({ kind, address }: { kind: NodeKind; address?: string | null }) {
  const Icon = address ? Globe : ICONS[kind];
  return (
    <span
      role="img"
      aria-label={address ? "Web page" : KIND_NAMES[kind]}
      style={kindTone(kind)}
      className="tone-ink"
    >
      <Icon size={14} />
    </span>
  );
}
