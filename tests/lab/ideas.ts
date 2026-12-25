/**
 * Ideas as the model made them from the dumps in tests/trial, in the order in
 * which they came up. For every pair in a space, a person has decided whether
 * it should be linked.
 */
export interface LabIdea {
  id: string;
  title: string;
  notes: string[];
  about?: string;
}

export interface LabSpace {
  ideas: LabIdea[];
  /** Pairs that should be linked, such as "2-3". */
  strong: string;
  /** Pairs that may be linked. All others are nonsense. */
  fine: string;
  /** Pairs that are one idea, said twice. They are in `strong` as well. */
  same: string;
}

interface Judged extends LabSpace {
  /** What each idea is about, as the model said when it got the whole dump. */
  about: string[];
}

const idea = (id: number, title: string, ...notes: string[]): LabIdea => ({
  id: String(id),
  title,
  notes,
});

const JUDGED: Record<string, Judged> = {
  clay: {
    about: [
      "Pottery studio",
      "Pottery studio",
      "Pottery studio",
      "Studio name",
      "Date nights",
      "Date nights",
      "Date nights",
      "Harbour Street space",
      "Plumbing",
      "Plumbing",
      "Summer workshops",
      "Membership thing",
      "Membership thing",
      "Clay scraps",
      "Door sign",
      "Kiln schedule",
      "Kiln schedule",
    ],
    ideas: [
      idea(
        1,
        "Rent a shelf in the pottery studio",
        "Come whenever you want, like a gym membership",
        "The classes are more like the way in",
      ),
      idea(
        2,
        "Kiln costs and requirements",
        "The kiln is the expensive part",
        "A used one is around four thousand",
        "It needs its own power line",
      ),
      idea(3, "Ask Petra about her kiln cost", "Ask Petra what she paid for hers"),
      idea(
        4,
        "Name ideas for the studio",
        "Slow Hands, Mud Club, The Wobble",
        "Like Mud Club the most because it sounds like you belong to something",
      ),
      idea(
        5,
        "Date nights with two people and one wheel",
        "Friday nights could be date nights",
        "Two people one wheel",
        "Bring your own wine",
      ),
      idea(
        6,
        "Real money from glazing",
        "That's probably where the real money is, honestly",
        "Thirty five per person",
        "They pay extra for glazing",
      ),
      idea(
        7,
        "Second visit for pickup",
        "They have to come back to pick it up two weeks later",
        "That's a second visit",
      ),
      idea(
        8,
        "Harbour Street space details",
        "80 square meters, 1400 a month",
        "Big windows but no sink",
      ),
      idea(
        9,
        "Plumbing issues and solution",
        "No sink is a real problem",
        "Need water for everything",
        "Clay blocks normal drains so we would need a clay trap",
      ),
      idea(10, "Call landlord for plumbing", "Ask if we can put in plumbing"),
      idea(
        11,
        "Summer workshop plans",
        "What do we do in summer?",
        "Nobody wants to sit inside with a hot kiln in July",
        "Maybe outdoor workshops in the park, hand building only, no wheels",
        "Or we just close for August like the bakery does",
      ),
      idea(
        12,
        "Membership model for shelf rental",
        "Forty people paying 60 a month for a shelf and open hours",
        "Classes fill the shelves and the shelves pay the rent",
      ),
      idea(
        13,
        "Handling full or unused shelves",
        "What happens when someone's shelf is full of ugly pots and they stop coming?",
        "There has to be a rule, like after three months it goes in the recycling bucket",
      ),
      idea(
        14,
        "Reclaimed clay scraps",
        "Dry the scraps, soak them, and use them again",
        "Saves maybe a third on material",
      ),
      idea(15, "Clay story for the door", "It's a nice story to tell on a sign by the door"),
      idea(
        16,
        "Kiln schedule details",
        "Fire twice a week, Tuesday and Saturday night",
        "Electricity is cheaper at night",
        "Room can cool down before people come in",
      ),
      idea(
        17,
        "Shelf labels for firing",
        "Write on shelf labels which firing a pot is waiting for",
      ),
    ],
    strong: "2-3 5-6 5-7 8-9 9-10 8-10 12-13 1-12 14-15 2-16 16-17 1-13",
    fine: "6-7 2-11 11-16 5-11 9-14 13-17 1-17 12-17 7-17 4-12 1-4 6-12 1-6 8-12 1-8 1-5 5-12 1-11 2-8 7-16 7-13 13-14",
    same: "1-12",
  },
  app: {
    about: [
      "Remembering people",
      "Meeting someone",
      "Website privacy",
      "App features",
      "App name and designer",
      "Pricing model",
      "App design",
      "App design",
      "Speech recognition",
      "Speech recognition",
      "Meeting someone",
      "Meeting someone",
    ],
    ideas: [
      idea(
        1,
        "App for remembering people",
        "Not a CRM, more like you meet someone at a party and want to ask how it went",
        "Talk into the phone for thirty seconds and it writes it down",
        "It reminds you what you talked about before you see them again",
      ),
      idea(
        2,
        "Knowing when to see someone",
        "Calendar is the obvious one",
        "Most people aren't in the calendar, they're just at the climbing gym",
        "Location maybe? Feels creepy",
        "Or just type a name and that's it",
      ),
      idea(
        3,
        "Privacy first on the website",
        "Everything stays on the phone",
        "No account",
        "If there's an account nobody will trust it with stuff about their friends",
      ),
      idea(
        4,
        "App features with Jonas",
        "Jonas said he'd pay if it does birthdays and gift ideas",
        "Not sure about birthdays since every app does them",
        "Someone mentions a lost umbrella in March, and in December the app says umbrella",
      ),
      idea(
        5,
        "App name and designer",
        "Name should be short",
        "Jonas knows a designer named Lea",
        "Should write to Lea this week",
      ),
      idea(
        6,
        "Pricing model",
        "20 once, no subscription",
        "People are sick of subscriptions",
        "Maybe pay again for big new versions like the old days",
      ),
      idea(
        7,
        "Design the first screen layout",
        "It should not be a list of contacts",
        "Three faces, the people you'll probably see next, with one line under each one",
        "If you tap it you see everything else",
      ),
      idea(8, "Topics to ask about", "Ask about the new job", "Ask about the dog"),
      idea(
        9,
        "Speech recognition for names",
        "Is it good enough for names?",
        "It'll write Shawn and Sean and Shaun",
        "Maybe it can look at the contacts and pick the closest one",
      ),
      idea(
        10,
        "Test speech recognition",
        "Need to test this with twenty real recordings before I believe any of it",
      ),
      idea(
        11,
        "What if it's just a widget",
        "The widget shows one person a day, and it doesn't matter if you actually see them",
        "You look at your phone anyway while you're waiting",
      ),
      idea(12, "Sometimes calling them", "Sometimes it would make you call them"),
    ],
    strong: "1-2 2-11 9-10 7-8 1-9 1-4 1-7 11-12 1-8",
    fine: "1-3 1-5 1-6 1-10 1-11 1-12 2-7 7-11 4-8 4-6 3-9 3-6 4-5 5-7 2-8 8-11 2-12 8-12",
    same: "",
  },
  home: {
    about: [
      "Kitchen",
      "Kitchen",
      "Kitchen",
      "Bedroom window",
      "Bedroom window",
      "Bedroom window",
      "Hallway lighting",
      "Book storage",
      "Living room lighting",
      "Kitchen renovation",
      "Kitchen renovation",
    ],
    ideas: [
      idea(
        1,
        "Kitchen counter height",
        "The counter is too low, my back hurts every time I cook",
        "If we raise it by ten centimeters we'd also get room for a real dishwasher underneath",
      ),
      idea(2, "Kitchen tiles", "The tiles behind it are ugly but they're fine, leave them"),
      idea(3, "Kitchen budget", "Budget for the kitchen is three thousand, not more"),
      idea(4, "Fix the bedroom window", "The window whistles", "Needs to be fixed before winter"),
      idea(5, "Find a repair contact", "Ask Tom, he knows a guy"),
      idea(6, "Buy foam strips", "Buy them in the meantime"),
      idea(
        7,
        "Lighting the hallway",
        "The hallway is so dark",
        "Mirrors?",
        "A light that turns on when you walk by",
        "Paint the ceiling a warm yellow, saw it in a cafe in Lisbon",
      ),
      idea(
        8,
        "Where do the books go",
        "We have forty boxes of books and one shelf",
        "A shelf that goes all the way around the living room just under the ceiling",
        "You'd need a ladder",
      ),
      idea(
        9,
        "Lighting setup for the room",
        "Warm lamps everywhere, no ceiling lights",
        "Five small lights instead of one big one",
        "Living room needs three more lights",
      ),
      idea(
        10,
        "Kitchen measurements",
        "2.40 on the window side, 3.10 on the long side",
        "The counter is 86 high now",
      ),
      idea(
        11,
        "Raise the counter for the dishwasher",
        "A dishwasher needs 87 with the feet screwed in",
        "We can't have a dishwasher without raising the counter",
      ),
    ],
    strong: "1-2 1-3 4-5 4-6 7-9 1-10 2-3 1-11 10-11 3-11",
    fine: "5-6 2-10 3-10 8-9 2-11",
    same: "1-11",
  },
  life: {
    about: [
      "Passport renewal",
      "Dentist appointment",
      "Mum's birthday",
      "Walking",
      "New projects",
      "Habits book",
      "Habits book",
      "Valencia trip",
      "Valencia trip",
      "Language cafe",
      "Free evenings",
      "Monthly eating costs",
      "Monthly eating costs",
      "Nina",
      "Long calls",
      "People to call",
      "Soup recipe",
      "Walking phone club",
    ],
    ideas: [
      idea(1, "Renew passport", "Runs out in March"),
      idea(2, "Call dentist", "Call on Monday"),
      idea(
        3,
        "Mum's birthday watercolor course",
        "Mum said something about a course for watercolors",
        "That would be perfect",
      ),
      idea(
        4,
        "Sleeping well after walks",
        "Slept really well after a walk yesterday with no phone",
        "Just an hour through the woods",
        "Should do that more, maybe every day after work",
      ),
      idea(
        5,
        "Pattern of starting new things in January",
        "Always start new things in January and stop in February",
        "Start five things at once",
        "This year only one",
        "Not allowed to start the next one until it's boring",
      ),
      idea(
        6,
        "Decide once, not every day",
        "From the book about habits",
        "Don't decide whether to brush my teeth",
      ),
      idea(
        7,
        "Walk after work without deciding",
        "The walk after work should be like brushing my teeth",
        "Shoes by the door",
      ),
      idea(
        8,
        "Learn Spanish for Valencia trip",
        "Want to speak it by the time we go to Valencia in the fall",
      ),
      idea(
        9,
        "Find a language exchange partner",
        "Apps don't work, need a person",
        "Maybe a tandem partner where I help with German and they help with Spanish",
      ),
      idea(10, "Attend language cafe", "Every second Wednesday at the library"),
      idea(
        11,
        "Two evenings with nothing in them",
        "The week was too full again, seven evenings with seven things",
        "Put them in the calendar as nothing, so that I can say sorry I have something",
      ),
      idea(
        12,
        "Eating out costs 400 a month",
        "Not because it's fun, because we're tired",
        "The money could go into the Valencia trip",
      ),
      idea(
        13,
        "Cook on Sunday for three days",
        "That would be half of what we spend on eating out",
      ),
      idea(
        14,
        "Talk to Nina more",
        "Talked to her for two hours on the phone",
        "Haven't really talked to her in a year",
        "She's reading the same habits book",
      ),
      idea(
        15,
        "Do long calls with people I miss",
        "Maybe one long call a week with somebody I miss",
        "On a walk, so I'm outside anyway",
      ),
      idea(
        16,
        "Make a list of people to call",
        "Nina, Marco, my cousin in Graz, Ms. Albrecht from school",
      ),
      idea(
        17,
        "Send Nina the soup recipe",
        "The one with the beans",
        "I promised Nina to send her that soup recipe",
      ),
      idea(
        18,
        "Walking phone club",
        "Someone calls me, I put on my shoes, we both walk",
        "Could be a thing for more people",
      ),
    ],
    strong: "4-7 6-7 8-9 8-10 9-10 8-12 12-13 14-15 15-16 14-17 15-18 4-18 6-14 4-15 7-18",
    fine: "4-6 5-6 14-16 16-18 14-18 7-15 1-8 13-17 6-15 6-18 5-11 16-17 5-7 1-12",
    same: "",
  },
};

export const SPACES = Object.fromEntries(
  Object.entries(JUDGED).map(([name, { about, ideas, ...judged }]): [string, LabSpace] => [
    name,
    { ...judged, ideas: ideas.map((idea, index) => ({ ...idea, about: about[index]! })) },
  ]),
);

/** One idea said twice, and two ideas that only sound alike. */
export const TWICE: [LabIdea, LabIdea, boolean][] = [
  [
    idea(1, "Grow tomatoes on the balcony", "Six hours of sun"),
    idea(2, "Balcony tomatoes", "The small ones, in big pots"),
    true,
  ],
  [
    idea(1, "Podcast about old machines", "Each episode opens one machine"),
    idea(2, "Show where we take apart a typewriter every week", "Like a podcast, just the sounds"),
    true,
  ],
  [
    idea(1, "Learn to play the piano again", "Twenty minutes a day"),
    idea(2, "Start piano practice", "In the evening with headphones"),
    true,
  ],
  [
    idea(1, "Use a warm yellow for the ceiling"),
    idea(2, "Paint the hallway ceiling yellow", "Like the cafe in Lisbon"),
    true,
  ],
  [
    idea(1, "Customers forget when their pots are done"),
    idea(2, "People never know if their pot was fired yet"),
    true,
  ],
  [
    idea(1, "A newsletter once a month", "One photo, one story"),
    idea(2, "Monthly mail to customers", "Short, with a picture"),
    true,
  ],
  [idea(1, "Sell the old car"), idea(2, "Get rid of the car", "We use it twice a month"), true],
  [
    idea(1, "Grow tomatoes on the balcony", "Six hours of sun"),
    idea(2, "Grow herbs on the balcony", "Basil and mint"),
    false,
  ],
  [idea(1, "Learn Spanish"), idea(2, "Learn to cook Spanish food"), false],
  [idea(1, "Call the dentist"), idea(2, "Call the landlord"), false],
  [idea(1, "Sell the old car"), idea(2, "Buy a cargo bike", "Instead of the car"), false],
  [idea(1, "A newsletter once a month"), idea(2, "Collect mail addresses at the door"), false],
  [idea(1, "Paint the kitchen blue"), idea(2, "Paint the hallway yellow"), false],
  [idea(1, "Learn to play the piano again"), idea(2, "Have the piano tuned"), false],
  [
    idea(1, "Test speech recognition with real recordings"),
    idea(2, "Speech recognition gets names wrong"),
    false,
  ],
];
