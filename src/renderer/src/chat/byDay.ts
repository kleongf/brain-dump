import { dayOf } from "@shared/days";
import type { Entry } from "@shared/types";

/** What was put in on one day. */
export interface Day {
  day: string;
  entries: Entry[];
}

/** Oldest first, as the entries are. */
export function byDay(entries: Entry[]): Day[] {
  const days: Day[] = [];
  for (const entry of entries) {
    const day = dayOf(new Date(entry.createdAt));
    const last = days.at(-1);
    if (last?.day === day) last.entries.push(entry);
    else days.push({ day, entries: [entry] });
  }
  return days;
}

/** Such as "Today" or "Monday, December 14". */
export function nameOfDay(day: string, now = new Date()): string {
  if (day === dayOf(now)) return "Today";
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
  if (day === dayOf(yesterday)) return "Yesterday";
  const date = new Date(`${day}T12:00`);
  return date.toLocaleDateString("en", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}
