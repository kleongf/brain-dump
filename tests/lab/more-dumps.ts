import type { TrialDump, Wanted } from "../trial/dumps";

/**
 * Dumps that no prompt was tuned on. If a prompt does better on those in
 * tests/trial but not on these, it only learned them by heart. So do not look
 * at these to improve one.
 */
type Fresh = Pick<TrialDump, "text"> & { ideas: Wanted[] };

export const FRESH: Fresh[] = [
  {
    text: `Alright, the newsletter. I think it should be monthly, not weekly, weekly is what killed the last one. One long story and three links. And somebody has to proofread it, I'll ask Ines tomorrow. Oh and the old mailing list is still in that spreadsheet, half of those addresses are probably dead.`,
    ideas: [
      { id: "newsletter", words: /monthly|weekly|long story|newsletter/i },
      { id: "ask-ines", words: /ines|proofread/i, kind: "todo" },
      { id: "mailing-list", words: /mailing list|spreadsheet|address/i },
    ],
  },
  {
    text: `the novel: what if the lighthouse keeper is the one who's lying. everybody trusts him because he's boring. and the reader finds out from the logbook, the weather in it is wrong. I need to look up how those logbooks were kept in the 1920s`,
    ideas: [
      { id: "keeper", words: /keeper|lying|lies|logbook|trust/i },
      { id: "look-up", words: /look up|logbooks|1920/i, kind: "todo" },
    ],
  },
  {
    text: `Team offsite. Nobody liked the bowling. Maybe cooking together, that works for people who don't talk much. It has to be reachable by train because Farid doesn't drive. Budget is 80 per head. Book it before the end of January, last year everything was full.`,
    ideas: [
      { id: "offsite", words: /cook|bowling|offsite|train/i },
      { id: "book", words: /book/i, kind: "todo" },
    ],
  },
  {
    text: `So two totally different things. The bees, I read that you can rent a hive to an orchard in spring, they pay you for it, which is wild. And then, unrelated, the car makes a clicking sound when I turn left, that's been going on for a week, I should get it checked on Friday.`,
    ideas: [
      { id: "bees", words: /bee|hive|orchard/i },
      { id: "car", words: /car|click/i, kind: "todo", day: 5 },
    ],
  },
  {
    text: `Why does the choir sound so much better in the small room? I think it's the wooden floor. Or we just stand closer. We could try standing in a circle in the big one and see. Also we have too few tenors, we always have too few tenors.`,
    ideas: [
      { id: "small-room", words: /small room|wooden|closer|sound/i },
      { id: "circle", words: /circle/i },
      { id: "tenors", words: /tenor/i },
    ],
  },
  {
    text: `presentation for the thursday meeting: start with the customer quote not the numbers. numbers on slide two, only three of them. then the ask, which is two more people. send the draft to Marek by wednesday so he can shoot holes in it`,
    ideas: [
      { id: "presentation", words: /quote|numbers|slide|presentation/i },
      { id: "marek", words: /marek|draft/i, kind: "todo", day: 3 },
    ],
  },
  {
    text: `I've been running with my left foot turning in and my knee hates it. The guy in the shop said it's the shoes, but he sells shoes. Physio first, I'll make an appointment. And no hills until then. I still want to do the half marathon in May, that's the whole point.`,
    ideas: [
      { id: "knee", words: /knee|foot|shoes/i },
      { id: "physio", words: /physio|appointment/i, kind: "todo" },
      { id: "marathon", words: /marathon/i },
    ],
  },
  {
    text: `Birthday party for Tilda. She's turning six. Theme is pirates, again, she insists. A treasure hunt through the garden with clues that are drawings because half of them can't read yet. Ask the neighbors if we can use their shed for the last clue. Cake: my sister does the cake. And we need a plan for rain.`,
    ideas: [
      { id: "party", words: /pirate|treasure|party|clue/i },
      { id: "neighbors", words: /neighbo/i, kind: "todo" },
      { id: "rain", words: /rain/i },
    ],
  },
  {
    text: `What I learned from the workshop today, don't answer when somebody asks how long it takes, ask what it's for. People don't want the estimate, they want to know if they can promise something to somebody else. I could write a short post about that. Maybe that's also why our roadmap meetings go so badly.`,
    ideas: [
      { id: "estimates", words: /estimate|how long|promise/i },
      { id: "post", words: /post/i },
      { id: "roadmap", words: /roadmap/i },
    ],
  },
  {
    text: `Shop stuff. We're out of the blue paper again, order more, the thick one. People keep asking for gift wrapping, we could charge two euros and use up the torn sheets. And the door sticks when it's wet outside. Somebody has to plane it down.`,
    ideas: [
      { id: "blue-paper", words: /blue paper|order/i, kind: "todo" },
      { id: "wrapping", words: /wrap/i },
      { id: "door", words: /door/i },
    ],
  },
  {
    text: `Thinking about the garden in terms of what survives when I forget about it. Lavender survives. Rosemary survives. The hydrangea is dead every August. So the front should be all lavender and gravel, and the one thing that needs water goes next to the kitchen door where I see it. Is there a rose that can take it? My grandmother had one that nobody ever watered.`,
    ideas: [
      { id: "survives", words: /lavender|surviv|gravel/i },
      { id: "rose", words: /rose\b|grandmother/i },
    ],
  },
  {
    text: `Okay, uh, moving. Three things we can't forget. The internet has to be switched over four weeks before, so that's basically now. The piano, normal movers won't take it, we need the special people. And the cat goes to my parents for that weekend. Also I found a photo of the old flat, before the wall came down, I'd love to hang that in the new hallway.`,
    ideas: [
      { id: "internet", words: /internet/i, kind: "todo" },
      { id: "piano", words: /piano/i },
      { id: "cat", words: /\bcat\b/i },
      { id: "photo", words: /photo/i },
    ],
  },
  {
    text: `If every repair cafe in the country wrote down what broke and why, you'd have the best database of bad products there is. Toasters, it's always the same lever. Somebody could sue. Or manufacturers would pay to not be on it, which, no. I'm going to ask the people at ours if they keep any notes at all.`,
    ideas: [
      { id: "database", words: /database|repair caf|toaster|broke/i },
      { id: "ask-ours", words: /keep any notes|ask/i, kind: "todo" },
    ],
  },
  {
    text: `Dream last night: a library where the books were warm. Could be a short story. Or an installation, heated books, you'd have to hold them to read. Ask Yusuf if he still has that contact at the museum.`,
    ideas: [
      { id: "warm-books", words: /warm|heated|librar/i },
      { id: "yusuf", words: /yusuf|museum/i, kind: "todo" },
    ],
  },
];
