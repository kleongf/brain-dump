import type { NodeKind } from "../../src/shared/types";

/**
 * Thirty dumps the way people really talk and type: in half sentences, out of
 * order, with several things in one breath. They were written for this trial,
 * before the model saw any of them.
 */

export interface Wanted {
  /** Only means something in this file. */
  id: string;
  /** Has to be in the title or the notes of the idea. */
  words: RegExp;
  kind?: NodeKind;
  /** The day of the week it is due, from 0 for Sunday. Null if it must have none. */
  day?: number | null;
  /** An earlier idea that this one repeats, and that should grow. */
  again?: string;
}

export interface TrialDump {
  space: "clay" | "app" | "home" | "life";
  text: string;
  ideas: Wanted[];
}

export const DUMPS: TrialDump[] = [
  // ── a pottery studio ────────────────────────────────
  {
    space: "clay",
    text: `Okay so I've been thinking about the pottery studio again. Like, what if it's not just classes, what if people can rent a shelf and come whenever they want, kind of like a gym membership. And then the classes are more like the way in. Um, the other thing is the kiln, the kiln is the expensive part, I think a used one is around four thousand, and it needs its own power line. Oh and I should ask Petra what she paid for hers.`,
    ideas: [
      { id: "membership", words: /shelf|member/i },
      { id: "kiln", words: /kiln/i },
      { id: "ask-petra", words: /petra/i, kind: "todo" },
    ],
  },
  {
    space: "clay",
    text: `Name ideas for the studio: Slow Hands, Mud Club, The Wobble. I like Mud Club the most because it sounds like you belong to something.`,
    ideas: [{ id: "name", words: /mud club/i }],
  },
  {
    space: "clay",
    text: `Friday nights could be date nights, two people one wheel, bring your own wine. That's probably where the real money is, honestly. Thirty five per person, and they pay extra for glazing. And they have to come back to pick it up two weeks later so that's a second visit.`,
    ideas: [{ id: "date-night", words: /date night|friday/i }],
  },
  {
    space: "clay",
    text: `The space on Harbour Street is 80 square meters and it's 1400 a month. It has big windows but no sink. No sink is a real problem, we need water for everything, and clay blocks normal drains so we would need a clay trap. I have to call the landlord on Thursday and ask if we can put in plumbing.`,
    ideas: [
      { id: "harbour", words: /harbou?r street|1,?400|80 square/i },
      { id: "sink", words: /sink|plumbing|clay trap|water/i },
      { id: "call-landlord", words: /landlord/i, kind: "todo", day: 4 },
    ],
  },
  {
    space: "clay",
    text: `what do we do in summer? nobody wants to sit inside with a hot kiln in july. maybe outdoor workshops in the park, hand building only, no wheels. or we just close for august like the bakery does`,
    ideas: [{ id: "summer", words: /summer|july|park|august/i }],
  },
  {
    space: "clay",
    text: `I keep coming back to the membership thing. If forty people pay 60 a month for a shelf and open hours, that's the rent and then some. The classes fill the shelves and the shelves pay the rent. But what happens when someone's shelf is full of ugly pots and they stop coming? There has to be a rule, like after three months it goes in the recycling bucket.`,
    ideas: [
      { id: "membership-again", words: /shelf|member|forty|60/i, again: "membership" },
      { id: "shelf-rule", words: /three months|recycl|rule|stop coming/i },
    ],
  },
  {
    space: "clay",
    text: `Reclaimed clay! You can dry the scraps, soak them, and use them again. Saves maybe a third on material. Also it's a nice story to tell on a sign by the door.`,
    ideas: [{ id: "reclaim", words: /reclaim|scrap/i }],
  },
  {
    space: "clay",
    text: `Kiln schedule. If we fire twice a week, Tuesday and Saturday night, the electricity is cheaper at night, and the room can cool down before people come in. We should write on the shelf labels which firing a pot is waiting for.`,
    ideas: [
      { id: "firing", words: /twice a week|schedule|night|fir(e|ing)/i },
      { id: "labels", words: /label/i },
    ],
  },
  // ── an app for remembering people ───────────────────
  {
    space: "app",
    text: `So the app. The app is for remembering people. Not a CRM, I hate that word, more like, you meet someone at a party and they tell you their kid is starting school, and three months later you want to ask how it went. So after you meet someone you just talk into your phone for thirty seconds and it writes it down for you. And then before you see them again, it reminds you what you talked about. I think the before part is the magic, not the after part.`,
    ideas: [
      { id: "people-app", words: /remember|people|met|meet/i },
      { id: "talk-in", words: /thirty|30|talk into|voice|speak/i },
      { id: "before", words: /before|remind/i },
    ],
  },
  {
    space: "app",
    text: `How do we know when you're about to see someone? Calendar is the obvious one. But most of the people I mean aren't in my calendar, they're just at the climbing gym. Location maybe? Feels creepy. Or you just type a name and that's it.`,
    ideas: [{ id: "when-meet", words: /calendar|location|about to see/i, kind: "question" }],
  },
  {
    space: "app",
    text: `Privacy has to be the first sentence on the website. Everything stays on the phone. No account. If there's an account nobody will trust it with stuff about their friends, and they'd be right.`,
    ideas: [{ id: "privacy", words: /privacy|stays on|account/i }],
  },
  {
    space: "app",
    text: `Talked to Jonas about the app. He said he'd pay for it if it did birthdays and gift ideas. I'm not sure about birthdays, every app does birthdays. But gift ideas is good, like someone mentions in March they lost their favourite umbrella, and in December the app says umbrella. That's actually a great demo. He also said the name should be short. And he knows a designer, Lea, I should write to her this week.`,
    ideas: [
      { id: "gifts", words: /gift/i },
      { id: "birthdays", words: /birthday/i },
      { id: "short-name", words: /name.*short|short.*name/i },
      { id: "write-lea", words: /lea\b|designer/i, kind: "todo" },
    ],
  },
  {
    space: "app",
    text: `pricing: 20 once, no subscription. people are sick of subscriptions. maybe pay again for big new versions like the old days`,
    ideas: [{ id: "pricing", words: /subscription|20|pric/i }],
  },
  {
    space: "app",
    text: `I was thinking about what the first screen looks like. It should not be a list of contacts. It should be like three faces, the people you'll probably see next, with one line under each one. One line. Ask about the new job. Ask about the dog. If you tap it you see everything else. Everything else can be ugly.`,
    ideas: [{ id: "first-screen", words: /three (faces|people)|first screen|one line/i }],
  },
  {
    space: "app",
    text: `Speech recognition on the phone itself, is it good enough for names? Names are the hard part. It'll write Shawn and Sean and Shaun. Maybe it can look at the contacts and pick the closest one. I need to test this with twenty real recordings before I believe any of it.`,
    ideas: [
      { id: "names", words: /name|sean|shaun|contacts/i },
      { id: "test-speech", words: /twenty|20|recordings|test/i },
    ],
  },
  {
    space: "app",
    text: `Oh, about knowing when you'll meet someone: what if it's just a widget. You look at your phone anyway while you're waiting. The widget shows one person a day, and it doesn't matter if you actually see them. Sometimes it would make you call them.`,
    ideas: [{ id: "widget", words: /widget/i }],
  },
  // ── a flat ──────────────────────────────────────────
  {
    space: "home",
    text: `Kitchen. The counter is too low, my back hurts every time I cook. If we raise it by ten centimeters we'd also get room for a real dishwasher underneath. The tiles behind it are ugly but they're fine, leave them. Budget for the kitchen is three thousand, not more.`,
    ideas: [
      { id: "counter", words: /counter/i },
      { id: "kitchen-budget", words: /three thousand|3,?000|budget/i },
    ],
  },
  {
    space: "home",
    text: `I need to get the window in the bedroom fixed before winter, it whistles. Ask Tom, he knows a guy. And buy those foam strips in the meantime.`,
    ideas: [
      { id: "window", words: /window|whistl/i, kind: "todo" },
      { id: "foam", words: /foam/i },
    ],
  },
  {
    space: "home",
    text: `The hallway is so dark. Mirrors? A light that turns on when you walk by. Or paint the ceiling a warm yellow, I saw that in a cafe in Lisbon and it felt like the sun was out.`,
    ideas: [{ id: "hallway", words: /hallway|dark|mirror|yellow|lisbon/i }],
  },
  {
    space: "home",
    text: `Where do the books go. We have like forty boxes of books and one shelf. Idea: a shelf that goes all the way around the living room just under the ceiling, so it doesn't take any floor. You'd need a ladder, which, honestly, I've always wanted a ladder.`,
    ideas: [{ id: "books", words: /book|shelf|ladder/i }],
  },
  {
    space: "home",
    text: `Warm lamps everywhere, no ceiling lights. I read that you should have five small lights in a room instead of one big one. The living room needs three more, then.`,
    ideas: [{ id: "lamps", words: /lamp|small lights|five/i }],
  },
  {
    space: "home",
    text: `measured the kitchen today. 2.40 on the window side, 3.10 on the long side, the counter is 86 high now. a dishwasher needs 87 with the feet screwed in. so raising the counter isn't just for my back, we can't have a dishwasher without it`,
    ideas: [
      { id: "counter-again", words: /counter|dishwasher|raise|raising/i, again: "counter" },
      { id: "measures", words: /2\.40|3\.10|measure/i },
    ],
  },
  // ── everything else ─────────────────────────────────
  {
    space: "life",
    text: `I slept really well after that walk yesterday, no phone, just an hour through the woods. I should do that more, maybe every day after work, even if it's only twenty minutes.`,
    ideas: [{ id: "walk", words: /walk/i }],
  },
  {
    space: "life",
    text: `Three things. One, renew my passport, it runs out in March. Two, call the dentist on Monday. Three, mum's birthday, she said something about a course for watercolors, that would be perfect.`,
    ideas: [
      { id: "passport", words: /passport/i, kind: "todo" },
      { id: "dentist", words: /dentist/i, kind: "todo", day: 1 },
      { id: "mum", words: /watercolou?r|mum|mom/i },
    ],
  },
  {
    space: "life",
    text: `Why do I always start new things in January and stop in February? I think it's because I start five things at once. This year only one. One thing, and I'm not allowed to start the next one until it's boring.`,
    ideas: [{ id: "one-thing", words: /one thing|january|five things/i }],
  },
  {
    space: "life",
    text: `Reading that book about habits. The good part: don't decide every day, decide once. Like, I don't decide whether to brush my teeth. So the walk after work should be like brushing my teeth, no deciding. Shoes by the door.`,
    ideas: [
      { id: "decide-once", words: /decide|habit/i },
      { id: "walk-again", words: /walk|shoes/i, again: "walk" },
    ],
  },
  {
    space: "life",
    text: `Spanish. I want to speak it by the time we go to Valencia in the fall. Apps don't work for me, I need a person. Maybe a tandem partner, I help with German, they help with Spanish. The language cafe is every second Wednesday at the library.`,
    ideas: [{ id: "spanish", words: /spanish|tandem|valencia/i }],
  },
  {
    space: "life",
    text: `okay the week was too full again. seven evenings, seven things. i want two evenings with nothing in them, and i want them in the calendar as nothing, so that i can say sorry i have something`,
    ideas: [{ id: "free-evenings", words: /evening|nothing/i }],
  },
  {
    space: "life",
    text: `Money: we spend about 400 a month on eating out, I added it up. Not because it's fun, because we're tired. If I cook on Sunday for three days, that would be half of it. The money could go into the Valencia trip.`,
    ideas: [
      { id: "eating-out", words: /eating out|400/i },
      { id: "cook-sunday", words: /cook|sunday/i },
    ],
  },
  {
    space: "life",
    text: `Um, so I was on the phone with Nina for like two hours and I realized I haven't really talked to her in a year, and it was so easy. I want to do this more. Maybe one long call a week with somebody I miss, on a walk, so I'm outside anyway. I could make a list of people. Nina, Marco, my cousin in Graz, Ms. Albrecht from school, I wonder how she's doing. And I promised Nina to send her that soup recipe. The one with the beans. I should do that tomorrow or I'll forget. Oh, and she's reading the same habits book, funny. She says the trick for her was to do it together with someone. So maybe the calls and the walks are the same thing, really. Someone calls me, I put on my shoes, we both walk. That could even be a thing for more people, like a walking phone club.`,
    ideas: [
      { id: "calls", words: /call|phone/i },
      { id: "recipe", words: /recipe|soup/i, kind: "todo" },
      { id: "together", words: /together|with someone|trick/i },
      { id: "walk-club", words: /club|same thing|both walk|walk/i },
    ],
  },
];

/** Pairs that anyone would link. */
export const LINKS: [string, string][] = [
  ["membership", "shelf-rule"],
  ["kiln", "firing"],
  ["kiln", "ask-petra"],
  ["harbour", "sink"],
  ["sink", "call-landlord"],
  ["people-app", "before"],
  ["people-app", "talk-in"],
  ["when-meet", "widget"],
  ["when-meet", "before"],
  ["talk-in", "names"],
  ["names", "test-speech"],
  ["counter", "kitchen-budget"],
  ["counter", "measures"],
  ["window", "foam"],
  ["hallway", "lamps"],
  ["walk", "decide-once"],
  ["walk", "walk-club"],
  ["calls", "walk-club"],
  ["decide-once", "together"],
  ["eating-out", "cook-sunday"],
  ["spanish", "eating-out"],
];

/** Links that a person would shake their head at. */
export const NONSENSE: [string, string][] = [
  ["name", "sink"],
  ["name", "kiln"],
  ["date-night", "reclaim"],
  ["pricing", "names"],
  ["privacy", "first-screen"],
  ["window", "books"],
  ["kitchen-budget", "hallway"],
  ["passport", "dentist"],
  ["passport", "mum"],
  ["dentist", "mum"],
  ["passport", "walk"],
  ["recipe", "decide-once"],
  ["spanish", "dentist"],
];

/** A question, and an idea that has to be among the first five found. */
export const QUESTIONS: [TrialDump["space"], string, string[]][] = [
  ["clay", "How could the studio make steady money?", ["membership", "date-night"]],
  ["clay", "What did I want to ask Petra?", ["ask-petra", "kiln"]],
  ["clay", "what's wrong with the place on Harbour Street", ["sink", "harbour"]],
  ["clay", "ideas for couples", ["date-night"]],
  ["clay", "how can we waste less", ["reclaim"]],
  ["clay", "what happens when it gets hot outside", ["summer"]],
  ["app", "why would people trust it?", ["privacy"]],
  ["app", "What should you see when you open it?", ["first-screen"]],
  ["app", "what does it cost", ["pricing"]],
  ["app", "presents", ["gifts"]],
  ["app", "Who could help with the look of it?", ["write-lea"]],
  ["app", "is speech to text accurate enough", ["names", "test-speech"]],
  ["home", "back pain", ["counter"]],
  ["home", "how do I make it brighter", ["hallway", "lamps"]],
  ["home", "it's drafty at night", ["window", "foam"]],
  ["life", "What did I say about exercise?", ["walk", "walk-club"]],
  ["life", "how can we save up for the trip to Spain", ["eating-out", "cook-sunday"]],
  ["life", "documents I have to take care of", ["passport"]],
  ["life", "being lonely", ["calls"]],
  ["life", "why do I never finish anything", ["one-thing"]],
];
