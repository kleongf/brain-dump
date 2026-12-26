/**
 * Made up for the trial. Nobody's real ideas may go in here, because anyone can
 * read this.
 */
export interface Task {
  title: string;
  notes: string[];
  wish: string;
  /** What a right result or its program's output says. Null if a person has to judge it. */
  right: RegExp | null;
}

const task = (title: string, notes: string[], right: RegExp | null, wish = ""): Task => ({
  title,
  notes,
  wish,
  right,
});

/** The prompts were written while looking at these. */
export const FIRST: Task[] = [
  task(
    "How much space would 40 minutes of audio a week take up in a year?",
    ["Recorded at 128 kbit per second"],
    /\b(19[.,]?[0-9]*|2[.,]0|1[.,]9[0-9]*|1,?99[0-9]|1,?9[0-9]{2}|2)\b.*\b(GB|MB|GiB|MiB|gigabytes)\b/i,
  ),
  task(
    "Swim 40 kilometers before the summer",
    ["The pool is 25 meters long", "Twice a week for 16 weeks"],
    /\b50\b/,
    "How many lengths each time",
  ),
  task(
    "Split the cost of the cabin",
    ["840 euros for 3 nights", "Four of us stay 3 nights, and Mika only one"],
    /\b(193|194|64|65)([.,]\d+)?\b/,
  ),
  task(
    "Bake bread for the street party",
    [
      "The recipe is for 2 loaves: 1 kg flour, 650 g water, 20 g salt, 10 g yeast",
      "I need 7 loaves",
    ],
    /\b(3[.,]5|3,?500)\b/,
  ),
  task(
    "A watering plan for the balcony",
    ["Tomatoes every 2 days, basil every 3, cactus every 14"],
    null,
    "a table for the first two weeks",
  ),
  task(
    "Learn the 50 capitals of Europe by June",
    ["10 minutes a day", "5 new ones each day, and repeat them after 1, 3 and 7 days"],
    null,
  ),
  task(
    "Is it cheaper to buy a coffee machine?",
    [
      "It costs 320 euros, and a cup at home 0.35",
      "At the cafe, I pay 2.80 a cup, once each working day",
    ],
    /\b(13[01])\b|\b(6|7)([.,]\d+)?\s*months|\b2[67]([.,]\d+)?\s*weeks/i,
  ),
  task(
    "Seating for the game night",
    ["12 people, 3 tables of 4, 3 rounds", "Nobody should meet the same person too often"],
    null,
  ),
  task(
    "Convert grandma's oven temperatures",
    ["Fahrenheit: 325, 350, 375, 400, 425"],
    /\b(163|162[.,]\d+)\b/,
  ),
  task("Names for the sailing boat", ["Something with wind and a color"], null, "a list of 20"),
];

/** They were not. */
export const SECOND: Task[] = [
  task(
    "How long until the savings are enough for the kayak?",
    ["It costs 1,150 euros", "I have 240 and put away 65 each month"],
    /\b14\b/,
  ),
  task(
    "Read 24 books this year",
    ["They have about 320 pages each", "I read 40 pages an hour"],
    /\b(192|3[.,]7|3[.,]69|31[.,]\d+|32|21|22)\b/,
    "How much is that a day or week",
  ),
  task(
    "Paint the fence",
    ["18 meters long and 1.4 high, both sides, two coats", "A can is enough for 12 square meters"],
    /\b9\b/,
  ),
  task(
    "Make 45 cards for the memory game",
    ["Each is 6 by 6 cm", "I print on A4 paper, 21 by 29.7 cm"],
    /\b(3|4)\b/,
    "How many sheets do I need",
  ),
  task(
    "Interval training for the 10 km run",
    ["Warm up 10 minutes, then 6 times 3 minutes fast and 2 minutes slow, then 8 minutes easy"],
    /\b48\b/,
    "a timetable by the minute",
  ),
  task(
    "A rota for feeding the neighbor's cats",
    ["Ana, Ben, Cleo and Dov", "Three weeks, once a day, and nobody twice in a row"],
    null,
  ),
  task(
    "Which phone plan is cheaper?",
    [
      "A costs 12 euros with 5 GB, and 2 euros for each GB more",
      "B costs 25 euros with everything",
      "I use between 6 and 14 GB",
    ],
    /\b(11|12|11[.,]5)\b/,
  ),
  task("How loud is it with 8 choir singers?", ["One alone is 70 decibels"], /\b79([.,]\d+)?\b/),
  task(
    "A knitting pattern with a wave",
    ["40 stitches wide, 20 rows"],
    null,
    "draw it with letters",
  ),
  task(
    "Which day is my 10,000th?",
    ["Born on March 3, 1999"],
    /July 19,? 2026|2026-07-19|19(th)? (of )?July,? 2026/i,
  ),
];

/** Nothing should be made for these unless somebody asks. */
export const NOT_WORTH_IT = [
  "Call the doctor on Friday",
  "I was so happy at the lake",
  "Say sorry to Ines",
  "Thank Omar for the plant",
  "A film about a lighthouse that moves",
  "Buy milk",
  "Start a company for shared tools",
  "Why do cats purr?",
];
