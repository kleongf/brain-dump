/**
 * Two things that a person says on different days, and whether they belong
 * together. Each is about something else, so only what they mean can connect
 * them. Written before anything was measured on them, except for the first,
 * where the problem showed.
 */
type Said = [first: string, later: string];

/** One helps, causes, explains, or uses the other. */
export const BELONG: Said[] = [
  [
    "The balcony gets six hours of sun, so I could grow tomatoes there.",
    "Homemade tomato sauce would be nice for winter, in big jars.",
  ],
  [
    "My back hurts after a whole day at the desk.",
    "The pool around the corner opens at six, I could swim before work.",
  ],
  [
    "I want to speak Spanish by the fall.",
    "There's a new colleague from Madrid who always eats lunch alone.",
  ],
  ["The shed is full of old wood from the fence.", "I would like to build a bench for the garden."],
  [
    "Grandma's recipes are all on loose paper, and the ink is fading.",
    "For Christmas I want to give everybody in the family something I made myself.",
  ],
  [
    "The rent goes up by two hundred in April.",
    "We could let the small room to a student, nobody uses it.",
  ],
  ["I can't fall asleep before one at night.", "I still drink a coffee around six in the evening."],
  [
    "The band needs a place to practice where nobody minds the noise.",
    "Dad's old workshop has been empty since he retired.",
  ],
  ["The kids are so bored on rainy Sundays.", "There's a whole box of old costumes in the attic."],
  [
    "Nina is looking for work as a carpenter.",
    "The stairs at the studio creak, and two steps are loose.",
  ],
  [
    "The bakery throws away so much bread in the evening.",
    "The food bank is asking for donations again.",
  ],
  ["I want to read more books this year.", "The train to work takes forty minutes now."],
  [
    "There were mice in the flour again.",
    "I saw glass jars with tight lids at the flea market, really cheap.",
  ],
  [
    "The hallway is dark, even at noon.",
    "Somebody two streets over gives away a big mirror for free.",
  ],
  [
    "The plants always die when I travel.",
    "The neighbor's daughter wants to earn some pocket money.",
  ],
  [
    "An app that shows which vegetables are in season right now.",
    "I never know what to cook in February.",
  ],
  [
    "The old bike needs a new chain and new brakes.",
    "I want to stop taking the car to the office.",
  ],
  ["We want to get a dog next spring.", "The garden fence has a hole on the left side."],
  [
    "A podcast about people who changed their job late in life.",
    "My uncle became a nurse when he was fifty-two.",
  ],
  [
    "It is freezing in the workshop in January.",
    "The solar panels make more power at noon than we can use.",
  ],
  [
    "I could write a children's book about a bear who can't sleep.",
    "Lena draws animals so well, she should do it for a living.",
  ],
  [
    "I'm running out of topics for the garden newsletter.",
    "At the market, everybody asks me how to keep basil alive.",
  ],
  ["The water bill has doubled since last summer.", "The toilet upstairs never stops running."],
  [
    "The choir concert was half empty.",
    "The café on the square lets people hang up posters in the window.",
  ],
];

/** They share a word or a broad area, or nothing at all. */
export const DO_NOT: Said[] = [
  [
    "The apple tree has to be cut back before spring.",
    "My Apple laptop is too slow for cutting videos.",
  ],
  ["The bank on the corner closes at four.", "We sat on the river bank until it was dark."],
  ["Buy cheese for the raclette on Friday.", "The mouse of my computer stopped working."],
  [
    "I have to call the dentist on Monday.",
    "Homemade tomato sauce would be nice for winter, in big jars.",
  ],
  ["A spring in the couch is broken.", "I want to see the cherry trees this spring."],
  ["The plant in the office looks sad.", "The tour of the power plant was fully booked."],
  ["Renew my passport, it runs out in March.", "I'd like to run ten kilometers without a break."],
  ["The meeting on Thursday could have been an email.", "Meet Sara for a coffee on Thursday."],
  ["Paint the bedroom dark green.", "The Greens have a stand at the market on Saturday."],
  ["The theater play needs a new ending.", "The kids next door play too loud in the yard."],
  ["I need new strings for the guitar.", "Buy string to tie up the packages."],
  ["The car makes a strange noise when it's cold.", "I caught a cold again."],
  ["Cancel the gym membership.", "The bookshop has a membership with discounts."],
  ["The printer is out of ink.", "I would like to get a tattoo of a swallow."],
  ["The window in the bedroom whistles.", "The shop window could use some lights in December."],
  [
    "Water the garden in the evening when it's hot.",
    "There was water in the basement after the storm.",
  ],
  ["Nora's birthday is in two weeks.", "The bread has to rise for two hours."],
  ["The train was late three times this week.", "Train the new volunteer at the register."],
  ["Learn to juggle with three balls.", "The three of us should go to the lake."],
  ["Send the museum the invoice for the photos.", "The photo of grandpa is missing in the album."],
  ["The soup was too salty.", "Put salt on the steps when they are icy."],
  ["The new neighbor is a lawyer.", "The neighbor's cat likes to sit on our car."],
  ["Order more paper cups for the stand.", "My paper for the history course is due on Friday."],
  ["Finish the book about octopuses.", "Book a table for six on Saturday."],
];
