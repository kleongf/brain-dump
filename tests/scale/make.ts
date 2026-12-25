import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { BrainStore, type PlannedIdea } from "../../src/main/db";
import { shorten } from "../../src/main/graph/topics";
import { Layout } from "../../src/renderer/src/graph/layout";
import type { NodeKind } from "../../src/shared/types";

/** As many numbers as the real model for meaning writes. */
export const MEANING_SIZE = 1024;
const IDEAS_PER_DUMP = 7;
const IDEAS_PER_SUBJECT = 30;

const DOING = "Try Build Sketch Collect Borrow Paint Record Plan Fix Compare Visit Sort".split(" ");
const THING =
  "lantern bicycle recipe notebook window engine blanket garden camera ladder compass kettle violin shelf bridge basket mirror pencil tunnel harbour".split(
    " ",
  );
const WHERE =
  "attic market kitchen workshop library station balcony forest studio cellar village museum".split(
    " ",
  );
const SUBJECT = "Winter Copper Paper Silent Marble Wooden Velvet Summer Hidden Amber".split(" ");

/** The same numbers each time. */
function randomizer(seed: number): (most: number) => number {
  let last = seed;
  return (most) => (last = (last * 48271) % 2147483647) % most;
}

/** Much alike for those with the same subject, and a little for any two, as with the real model. */
function meaning(subject: number, idea: number): Float32Array {
  const [ofSubject, ofIdea] = [randomizer(subject * 7919 + 1), randomizer(idea * 104729 + 1)];
  const vector = new Float32Array(MEANING_SIZE);
  for (let at = 0; at < MEANING_SIZE; at++) {
    vector[at] = ofSubject(2001) / 1000 - 1 + 0.5 * (ofIdea(2001) / 1000 - 1);
  }
  // Where the pretend model has what all ideas share.
  vector[256] = 18;
  let sum = 0;
  for (const number of vector) sum += number * number;
  const length = Math.sqrt(sum);
  return vector.map((number) => number / length);
}

/** The title of an idea, so that a test can look for it. */
export function titleOf(idea: number): string {
  const word = (words: string[], every: number) => words[Math.floor(idea / every) % words.length]!;
  const what = `${word(THING, 1)} for the ${word(WHERE, 20)}`;
  return `${word(DOING, 3)} a ${what} ${idea}`;
}

/** Fills a data folder with as many made-up ideas as somebody may have after years. */
export function make(dataFolder: string, ideas: number): void {
  const file = join(dataFolder, "ideas.db");
  const store = new BrainStore(file);
  const random = randomizer(42);
  const subjects = Math.ceil(ideas / IDEAS_PER_SUBJECT);
  const nameOf = (subject: number) => `${SUBJECT[subject % 10]} ${THING[subject % 20]} ${subject}`;
  /** Numbers of the ideas of each subject. */
  const members = Array.from({ length: subjects }, () => [] as number[]);
  const idOf = new Map<number, string>();
  const subjectOf: number[] = [];
  const reader = new DatabaseSync(file);
  const idsOf = reader.prepare("SELECT id FROM nodes WHERE entry_id = ? ORDER BY rowid");

  for (let first = 0; first < ideas; first += IDEAS_PER_DUMP) {
    // Some subjects come up far more often than others.
    const subject = Math.min(random(subjects), random(subjects));
    const numbers = Array.from(
      { length: Math.min(IDEAS_PER_DUMP, ideas - first) },
      (_, index) => first + index,
    );
    const earlier = [...members[subject]!];
    let end = 0;
    const plan = numbers.map((number, index): PlannedIdea => {
      const start = end;
      end += titleOf(number).length + 2;
      const to = new Set<string>();
      if (index) to.add(`${numbers[random(index)]}`);
      if (earlier.length && index % 2 === 0) to.add(idOf.get(earlier[random(earlier.length)]!)!);
      // Now and then, something reminds of another subject.
      if (first && number % 12 === 0) to.add(idOf.get(random(first))!);
      const kinds: NodeKind[] = ["idea", "idea", "todo", "idea", "question", "idea"];
      subjectOf[number] = subject;
      return {
        key: `${number}`,
        kind: kinds[number % 6]!,
        title: titleOf(number),
        notes: Array.from({ length: number % 3 }, (_, note) => `It needs ${titleOf(note * 31)}`),
        due: number % 18 === 2 ? `2027-0${1 + (number % 9)}-15` : null,
        about: nameOf(subject),
        passages: [{ start, end: end - 1 }],
        vector: meaning(subject, number),
        sameAs: null,
        links: [...to].map((other) => ({ to: other, reason: `both about ${nameOf(subject)}` })),
      };
    });
    const entry = store.addEntry("dump", null, plan.map(({ title }) => `${title}.`).join(" "));
    const result = store.applyDump(entry.id, plan);
    store.saveEntry({ ...entry, status: "done", result });
    idsOf.all(entry.id).forEach(({ id }, index) => idOf.set(numbers[index]!, id as string));
    members[subject]!.push(...numbers);
  }
  reader.close();
  store.close();

  const db = new DatabaseSync(file);
  db.exec("BEGIN");
  const save = db.prepare("INSERT INTO topic_vectors VALUES (?, ?)");
  for (const [number, id] of idOf) {
    save.run(id, new Uint8Array(shorten(meaning(subjectOf[number]!, number)).buffer));
  }
  db.exec("COMMIT");
  db.close();

  // As after a first look at it, so that a test does not have to wait for that.
  const arranged = new BrainStore(file);
  const graph = arranged.getGraph(null);
  const topics = members.map((numbers, subject) => ({
    id: `${subject}`,
    name: nameOf(subject),
    nodeIds: numbers.map((number) => idOf.get(number)!),
  }));
  const layout = new Layout();
  layout.update({ ...graph, topics });
  while (!layout.step());
  arranged.savePlaces(
    Object.fromEntries([...layout.bodies.values()].map(({ id, x, y, z }) => [id, [x, y, z]])),
  );
  arranged.close();
}
