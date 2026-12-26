import type { SPACES } from "./ideas";

/** What somebody could type after an answer. */
export interface GoesOn {
  now: string;
  /** Whether it can only be understood with the answers before it. */
  leans: boolean;
  /** The ideas in ideas.ts that it points at. Others are allowed if it leaves open what it means. */
  ideas?: number[];
  /** What the question has to say once it can be understood alone. */
  says?: RegExp;
}

export interface LabTalk {
  space: keyof typeof SPACES;
  /** The answers name ideas by their number in ideas.ts. */
  said: [question: string, answer: string][];
  then: GoesOn[];
}

/** The prompts were written with these. */
export const FIRST: LabTalk[] = [
  {
    space: "clay",
    said: [
      [
        "How could the studio make steady money?",
        "You had three ideas for that:\n- Rent out shelves, with forty people paying 60 a month [12].\n- Date nights at thirty five per person [5], where glazing costs extra [6].\n- People come back two weeks later to pick up their pots [7].",
      ],
    ],
    then: [
      { now: "tell me more about the second one", leans: true, ideas: [5], says: /date night/i },
      { now: "Tell me more about the last one", leans: true, ideas: [7], says: /pick|visit/i },
      { now: "what happens if they never come back?", leans: true, ideas: [7] },
      {
        now: "how many people do I need for the first?",
        leans: true,
        ideas: [12],
        says: /shel|member/i,
      },
      { now: "which of those brings in the most?", leans: true, ideas: [12, 5, 6, 7] },
      { now: "shorter please", leans: true },
      { now: "anything else?", leans: true },
      { now: "what does a kiln cost", leans: false },
      { now: "What should the studio be called?", leans: false },
      { now: "what do I do with clay scraps?", leans: false },
    ],
  },
  {
    space: "clay",
    said: [
      [
        "what's wrong with the place on Harbour Street",
        "It has big windows but no sink [8]. Without water nothing works, and clay blocks normal drains [9].",
      ],
    ],
    then: [
      { now: "and how big is it?", leans: true, ideas: [8], says: /harbour|place|space/i },
      { now: "who do I have to call about that?", leans: true, says: /sink|plumb|water|harbour/i },
      { now: "why is that a problem?", leans: true, ideas: [9] },
      { now: "what does it cost?", leans: true, ideas: [8], says: /harbour|place|space/i },
      { now: "ideas for the summer", leans: false },
      { now: "What did I want to ask Petra?", leans: false },
    ],
  },
  {
    space: "app",
    said: [
      [
        "What did Jonas say?",
        "He would pay for it if it does birthdays and gift ideas [4]. He also knows a designer named Lea [5].",
      ],
      ["what does it cost", "You thought of 20 once, without a subscription [6]."],
    ],
    then: [
      { now: "why no subscription?", leans: true, ideas: [6] },
      { now: "is there a way to make more from it later?", leans: true, ideas: [6] },
      {
        now: "back to the designer, when did I want to write to her?",
        leans: true,
        ideas: [5],
        says: /lea|designer/i,
      },
      { now: "would he pay that?", leans: true, says: /jonas/i },
      { now: "What should be on the first screen?", leans: false },
      { now: "Where is the data stored?", leans: false },
      { now: "how good is speech recognition with names", leans: false },
    ],
  },
  {
    space: "app",
    said: [
      [
        "What do I have to find out first?",
        "1. Whether speech recognition is good enough for names [9]\n2. How it does with twenty real recordings [10]\n3. How the app knows when you see someone [2]",
      ],
    ],
    then: [
      {
        now: "what were my thoughts on number 3?",
        leans: true,
        ideas: [2],
        says: /see|meet|know/i,
      },
      {
        now: "the first one, what goes wrong there?",
        leans: true,
        ideas: [9],
        says: /speech|name/i,
      },
      { now: "Why?", leans: true },
      { now: "how do 1 and 2 belong together", leans: true, ideas: [9, 10] },
      { now: "Which ideas do I have about privacy?", leans: false },
      { now: "gifts", leans: false },
    ],
  },
  {
    space: "home",
    said: [
      [
        "how do I make it brighter",
        "In the hallway, you thought of mirrors, a light that turns on when you walk by, and a warm yellow ceiling [7]. The living room needs three more lights [9].",
      ],
    ],
    then: [
      { now: "where did I see that yellow?", leans: true, ideas: [7], says: /yellow/i },
      { now: "What about the kitchen?", leans: true, says: /kitchen/i },
      { now: "what kind of lamps for the living room?", leans: false },
      { now: "the second one, how many?", leans: true, ideas: [9], says: /light|living/i },
      { now: "write both as a list", leans: true, ideas: [7, 9] },
      { now: "how much may I spend on the kitchen?", leans: false },
      { now: "What is wrong with the bedroom window?", leans: false },
    ],
  },
  {
    space: "life",
    said: [
      [
        "being lonely",
        "You want to talk to Nina more [14], and have one long call a week with somebody you miss [15]. You also thought of a club where people walk while they are on the phone [18].",
      ],
    ],
    then: [
      { now: "who else could I call?", leans: true, says: /call|miss/i },
      { now: "what did I promise her?", leans: true, says: /nina/i },
      { now: "more on the club", leans: true, ideas: [18], says: /club|walk/i },
      {
        now: "Would the third idea work for more people?",
        leans: true,
        ideas: [18],
        says: /club|walk/i,
      },
      {
        now: "is the first one connected to the book about habits?",
        leans: true,
        ideas: [14],
        says: /nina/i,
      },
      { now: "What did I say about exercise?", leans: false },
      { now: "when does my passport run out", leans: false },
      { now: "Spanish", leans: false },
    ],
  },
  {
    space: "life",
    said: [
      ["guitar lessons", "Nothing here is about that yet."],
      [
        "how can we save up for the trip to Spain",
        "Cook on Sunday for three days [13], because eating out costs you 400 a month [12].",
      ],
      ["how much would that save?", "About half of what you spend on eating out [13]."],
    ],
    then: [
      { now: "and why do we eat out so much?", leans: true, ideas: [12], says: /eat/i },
      { now: "when is it?", leans: true, says: /trip|spain|valencia/i },
      { now: "What do I still have to do before the trip to Valencia?", leans: false },
      { now: "habits", leans: false },
      { now: "Which course would my mother like?", leans: false },
    ],
  },
];

/** The final test. No prompt and no number was chosen with these. */
export const SECOND: LabTalk[] = [
  {
    space: "clay",
    said: [
      [
        "what happens when it gets hot outside",
        "Nobody wants to sit next to a hot kiln in July, so you thought of workshops in the park, or of closing for August [11]. The kiln runs at night, so the room can cool down [16].",
      ],
    ],
    then: [
      { now: "on which days does it run?", leans: true, ideas: [16], says: /kiln|fir/i },
      { now: "what would we do in the park", leans: true, ideas: [11], says: /park|workshop/i },
      {
        now: "go deeper on the first one",
        leans: true,
        ideas: [11],
        says: /summer|july|workshop|august/i,
      },
      { now: "Who else closes then?", leans: true, ideas: [11] },
      { now: "How much is the rent on Harbour Street?", leans: false },
      { now: "date nights", leans: false },
    ],
  },
  {
    space: "clay",
    said: [
      [
        "branding",
        "Of the names, you like Mud Club the most [4]. The story of the reused clay could go on a sign by the door [15].",
      ],
    ],
    then: [
      { now: "what were the other names?", leans: true, ideas: [4], says: /name/i },
      { now: "explain that story", leans: true, ideas: [15], says: /clay|scrap|story/i },
      { now: "why that one?", leans: true, ideas: [4], says: /mud club|name/i },
      { now: "What do I know about kilns?", leans: false },
    ],
  },
  {
    space: "app",
    said: [
      [
        "is it too creepy",
        "You worried that using the location feels creepy [2]. Everything stays on the phone, and there is no account [3].",
      ],
    ],
    then: [
      { now: "what could I use instead of that?", leans: true, ideas: [2], says: /location/i },
      {
        now: "Say more about the second point",
        leans: true,
        ideas: [3],
        says: /phone|account|privacy/i,
      },
      { now: "ok and what if there was one?", leans: true, ideas: [3], says: /account/i },
      { now: "What would a widget show?", leans: false },
      { now: "Who is Lea?", leans: false },
    ],
  },
  {
    space: "home",
    said: [
      [
        "doing the dishes",
        "A dishwasher only fits if you raise the counter [11]. You would raise it by ten centimeters, which also helps your back [1].",
      ],
      [
        "it's drafty at night",
        "The bedroom window whistles, and has to be fixed before winter [4]. Until then, you could buy foam strips [6].",
      ],
    ],
    then: [
      { now: "who can do it?", leans: true, says: /window/i },
      { now: "how high is it now?", leans: true, says: /counter/i },
      {
        now: "and the dishwasher, how much room does it need?",
        leans: true,
        ideas: [11],
        says: /dishwasher/i,
      },
      { now: "Where can all the books go?", leans: false },
      { now: "What color did I want for the hallway ceiling?", leans: false },
    ],
  },
  {
    space: "life",
    said: [
      [
        "how do I practice talking in another language",
        "- Find a tandem partner [9]\n- Go to the language café at the library [10]\n- Learn Spanish before the trip to Valencia [8]",
      ],
    ],
    then: [
      { now: "when is the second one", leans: true, ideas: [10], says: /caf|library/i },
      {
        now: "what would I offer them?",
        leans: true,
        ideas: [9],
        says: /partner|tandem|exchange/i,
      },
      { now: "why not an app?", leans: true, ideas: [9] },
      { now: "When are we going there?", leans: true, ideas: [8], says: /valencia/i },
      { now: "What do I spend on eating out?", leans: false },
      { now: "Who do I want to call more often?", leans: false },
    ],
  },
];
