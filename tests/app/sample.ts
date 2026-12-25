import { join } from "node:path";
import { BrainStore, type PlannedIdea } from "../../src/main/db";
import type { NodeKind, SpaceId } from "../../src/shared/types";

/** What somebody could have been thinking about for a few weeks. */
export const TOPICS: Record<string, [NodeKind, string, string[]][]> = {
  "Balcony garden": [
    [
      "idea",
      "Grow tomatoes on the balcony",
      ["Six hours of sun in the afternoon", "Small ones first"],
    ],
    ["idea", "Collect rain water in a barrel", ["The drain pipe is right there"]],
    ["todo", "Buy pots of at least 20 liters", ["Clay dries out faster"]],
    ["question", "Do tomatoes like coffee grounds?", ["Grandpa swore by it"]],
    ["idea", "Herbs next to the kitchen door", ["Basil, thyme, mint in its own pot"]],
    ["idea", "A bench with storage inside", ["For soil and tools"]],
    ["todo", "Ask the landlord about the railing", []],
    ["idea", "Swap seedlings with the neighbours", ["A table in the hallway in May"]],
  ],
  "Podcast about old machines": [
    ["idea", "Each episode opens one machine", ["Start with the sound it makes"]],
    ["idea", "First episode: the typewriter", ["The repair shop on Mill Street"]],
    ["question", "Who still repairs jukeboxes?", []],
    ["todo", "Borrow a better microphone", ["Mara has one she never uses"]],
    ["idea", "Keep every episode under 20 minutes", ["One commute"]],
    ["idea", "Let people send in a sound to guess", ["Answer comes the week after"]],
    ["idea", "A map of the workshops we visit", []],
    ["question", "Is there music that is free to use?", []],
  ],
  "Learning to cook": [
    ["idea", "One new recipe every Sunday", ["Write down what went wrong"]],
    ["idea", "Tomato soup from roasted tomatoes", ["Roast them with garlic for 40 minutes"]],
    ["todo", "Sharpen the kitchen knives", []],
    ["idea", "Cook double and freeze half", ["Label with the date"]],
    ["question", "Why does my bread come out flat?", ["Maybe the water is too hot"]],
    ["idea", "A shelf for the things I use daily", ["Oil, salt, the good pan"]],
    ["idea", "Dinner with a theme for friends", ["Everyone brings one thing in one color"]],
  ],
  "The app for walks": [
    ["idea", "Suggest a walk by how much time I have", ["15, 30, or 60 minutes"]],
    ["idea", "Never the same way twice in a week", []],
    ["idea", "Quiet streets before busy ones", ["Noise maps are public in many cities"]],
    ["todo", "Try the map data for my own street", []],
    ["question", "Can it work without a signal?", ["Download the area at home"]],
    ["idea", "Collect the sounds of a walk", ["Goes with the podcast"]],
    ["idea", "A page that shows every street walked", ["Fill in the city like a coloring book"]],
  ],
  "How I spend my time": [
    ["idea", "Mornings are for making things", ["No messages before eleven"]],
    ["idea", "A walk after lunch instead of coffee", []],
    ["question", "What would I do with a free Friday?", []],
    ["idea", "Write three lines every evening", ["What was good, what was hard, what is next"]],
    ["todo", "Cancel the gym membership", ["The walks do more"]],
    ["idea", "Say no with an alternative", ["Not this week, but how about..."]],
  ],
};

/** Links across topics, which are what makes the graph worth looking at. */
const BRIDGES: [string, string, string][] = [
  ["Grow tomatoes on the balcony", "Tomato soup from roasted tomatoes", "the harvest goes into it"],
  ["Herbs next to the kitchen door", "One new recipe every Sunday", "fresh herbs for cooking"],
  ["Collect the sounds of a walk", "Let people send in a sound to guess", "both collect sounds"],
  ["A walk after lunch instead of coffee", "Suggest a walk by how much time I have", "daily walks"],
  ["A map of the workshops we visit", "A page that shows every street walked", "both are maps"],
  ["Cancel the gym membership", "Never the same way twice in a week", "walks as exercise"],
];

/** Different for each idea, and much alike for those with the same subject. */
function meaning(subject: number, idea: number): Float32Array {
  const vector = new Float32Array(256);
  for (let at = 0; at < 256; at++) {
    vector[at] =
      Math.sin((at + 1) * (subject + 1) * 1.7311) + 0.4 * Math.sin((at + 3) * (idea + 1) * 2.317);
  }
  const length = Math.hypot(...vector);
  return vector.map((number) => number / length);
}

/**
 * Fill a data folder that the app has not opened yet with a believable graph.
 * With more than 36 ideas, the topics repeat with a number behind the title. There
 * are 25 subjects then, and the topic of each idea is known already.
 */
export function seed(dataFolder: string, ideas = 36, spaceId: SpaceId = null): void {
  const store = new BrainStore(join(dataFolder, "ideas.db"));
  let left = ideas;
  for (let round = 1; left > 0; round++) {
    const name = (title: string) => (round === 1 ? title : `${title} ${round}`);
    const ids = new Map<string, string>();
    for (const [at, [topic, all]] of Object.entries(TOPICS).entries()) {
      const chosen = all.slice(0, left);
      left -= chosen.length;
      if (!chosen.length) break;
      const about = round % 5 === 1 ? topic : `${topic} ${round % 5}`;
      const text = chosen.map(([, title]) => `${name(title)}.`).join(" ");
      let end = 0;
      const plan = chosen.map(([kind, title, notes], index): PlannedIdea => {
        const start = end;
        end += name(title).length + 2;
        // Most hang on the first idea of the topic, and some on their neighbour.
        const to = index % 3 === 2 ? chosen[index - 1]! : chosen[0]!;
        const links = index ? [{ to: to[1], reason: `both about ${topic.toLowerCase()}` }] : [];
        for (const [one, other, reason] of BRIDGES) {
          if (title === other && ids.has(one)) links.push({ to: ids.get(one)!, reason });
          if (title === one && ids.has(other)) links.push({ to: ids.get(other)!, reason });
        }
        const passages = [{ start, end: end - 1 }];
        const more = { due: null, about, passages, vector: null, sameAs: null };
        return { key: title, kind, title: name(title), notes, links, ...more };
      });
      const entry = store.addEntry("dump", spaceId, text);
      const result = store.applyDump(entry.id, plan);
      store.saveEntry({ ...entry, status: "done", result });
      for (const node of store.getGraph(spaceId).nodes.slice(-chosen.length)) {
        ids.set(round === 1 ? node.title : node.title.replace(/ \d+$/, ""), node.id);
        const subject = at + 5 * (round % 5);
        if (ideas > 36) store.saveTopicVector(node.id, meaning(subject, round * 100 + ids.size));
      }
    }
  }
  store.close();
}
