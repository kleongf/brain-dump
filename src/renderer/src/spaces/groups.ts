import { addDays } from "@shared/days";
import { findTopics } from "@shared/topics";
import type { Graph, GraphNode, NodeKind } from "@shared/types";

export interface Group {
  name: string;
  nodes: GraphNode[];
}

const newestFirst = (one: GraphNode, other: GraphNode) => other.createdAt - one.createdAt;
/** Those without a date come last. */
const byDue = (one: GraphNode, other: GraphNode) =>
  (one.due ?? "9999").localeCompare(other.due ?? "9999") || newestFirst(one, other);

/** Puts a list in order. Groups that have nothing in them are left out. */
export function groupIdeas(graph: Graph, kind: NodeKind | "all", today: string): Group[] {
  const nodes = kind === "all" ? graph.nodes : graph.nodes.filter((node) => node.kind === kind);
  const groups =
    kind === "all"
      ? byTopic({ ...graph, nodes })
      : kind === "todo"
        ? byDay(nodes, today)
        : [{ name: "Newest first", nodes: nodes.toSorted(newestFirst) }];
  return groups.filter((group) => group.nodes.length);
}

const isOpenTodo = ({ kind, done }: GraphNode) => kind === "todo" && !done;

function byTopic(graph: Graph): Group[] {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const topics = findTopics(graph).map(({ name, nodeIds }) => ({
    name,
    nodes: nodeIds.map((id) => byId.get(id)!).filter((node) => !isOpenTodo(node)),
  }));
  const inTopics = new Set(topics.flatMap(({ nodes }) => nodes));
  const rest = graph.nodes.filter((node) => !isOpenTodo(node) && !inTopics.has(node));
  return [
    { name: "To do", nodes: graph.nodes.filter(isOpenTodo).toSorted(byDue) },
    ...topics,
    { name: topics.length ? "Not linked yet" : "Ideas", nodes: rest.toSorted(newestFirst) },
  ];
}

function byDay(todos: GraphNode[], today: string): Group[] {
  const nextWeek = addDays(today, 7);
  const nameOf = ({ done, due }: GraphNode) => {
    if (done) return "Done";
    if (due === null) return "No date";
    if (due < today) return "Overdue";
    if (due === today) return "Today";
    return due <= nextWeek ? "Next 7 days" : "Later";
  };
  const sorted = todos.toSorted(byDue);
  return ["Overdue", "Today", "Next 7 days", "Later", "No date", "Done"].map((name) => ({
    name,
    nodes: sorted.filter((node) => nameOf(node) === name),
  }));
}

/** Whether every word is somewhere in the title or the notes. */
export function hasWords({ title, notes }: GraphNode, filter: string): boolean {
  const text = [title, ...notes.map((note) => note.text)].join("\n").toLowerCase();
  return filter
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/** A date the way people say it: "Tomorrow", "Friday", "Jan 3". */
export function sayDay(day: string, today: string): string {
  if (day === today) return "Today";
  if (day === addDays(today, 1)) return "Tomorrow";
  if (day === addDays(today, -1)) return "Yesterday";
  const date = new Date(`${day}T12:00`);
  if (day > today && day < addDays(today, 7)) {
    return date.toLocaleDateString("en", { weekday: "long" });
  }
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return date.toLocaleDateString("en", {
    month: "short",
    day: "numeric",
    ...(!sameYear && { year: "numeric" }),
  });
}
