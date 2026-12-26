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

/** The same again. Nothing was chosen with these: they show whether it holds. */
export const BELONG_TOO: Said[] = [
  [
    "The baby wakes up whenever a door slams.",
    "Felt pads and foam strips are on sale at the hardware store.",
  ],
  ["I'd like to see whales once in my life.", "My cousin moved to a fishing village in Iceland."],
  [
    "Our website has no good pictures.",
    "Theo bought a really good camera and looks for things to practice on.",
  ],
  ["The tent leaks at the seams.", "We want to go camping at the end of May."],
  [
    "The old people in our building never meet anyone.",
    "The laundry room in the cellar is empty since everybody has a machine.",
  ],
  [
    "I get a headache almost every afternoon.",
    "At work I forget to drink anything until the evening.",
  ],
  ["We have far too many plums this year.", "My boss loves homemade jam."],
  ["I would like to learn how to sew.", "My favorite jacket has a torn lining."],
  [
    "A board game where everybody plays the same ghost.",
    "The games café looks for people who want to present something new.",
  ],
  [
    "The electricity went out twice last week.",
    "I lost two hours of writing because the computer shut down.",
  ],
  [
    "I want to walk ten thousand steps a day.",
    "The neighbors need somebody to take their dog out at noon.",
  ],
  ["My handwriting has become unreadable.", "I want to write real letters to my grandparents."],
  [
    "The roof terrace is too hot to sit on in July.",
    "There's an old sail in the boathouse that nobody needs.",
  ],
  [
    "In our team, nobody knows what the others are working on.",
    "Everybody is in the kitchen at ten for coffee anyway.",
  ],
  [
    "I want to understand the stars better.",
    "The new moon is on the ninth, and the cabin is far away from any town.",
  ],
  ["The cake has to feed forty people.", "Aunt Rosa used to run a pastry shop."],
  ["My knees hurt when I run.", "My running shoes are four years old."],
  [
    "The pottery course still has three free places.",
    "Two people wrote to ask when I teach again.",
  ],
  ["I keep losing my keys.", "The hooks by the door fell off the wall in summer."],
  ["A short film without any words.", "The mime from the street festival gave me a card."],
  ["Ticks are really bad this year.", "The kids want to build a hut in the woods."],
  [
    "The shop makes almost nothing on Mondays.",
    "The knitting group looks for a room for one morning a week.",
  ],
  [
    "I'd love to hear my grandmother's stories about the island again.",
    "My phone can record for hours.",
  ],
  [
    "The fridge hums so loudly that we close the kitchen door.",
    "The power bill says that we use twice as much as other homes.",
  ],
];

export const DO_NOT_EITHER: Said[] = [
  ["The match starts at eight.", "Buy matches for the candles."],
  ["The pitch for the investors is too long.", "The singer couldn't hold the pitch."],
  ["Change the light bulb in the cellar.", "I want to travel light this time."],
  ["The stamp collection goes to my nephew.", "Stamp the tickets before getting on the bus."],
  ["The bat in the attic is back.", "The boys need a new baseball bat."],
  ["Fold the laundry.", "The company might fold by the summer."],
  ["The nails in the fence are rusty.", "I have to stop biting my nails."],
  ["Call the electrician about the socket.", "The movie about the deep sea was great."],
  ["The orange curtains have to go.", "Press some oranges for breakfast."],
  ["The museum is closed on Mondays.", "On Mondays I'm always tired."],
  ["Pay the parking ticket.", "Get tickets for the jazz concert."],
  ["The first chapter is boring.", "The first of May is a holiday."],
  ["My tooth is sensitive to cold drinks.", "The drinks for the party are in the trunk."],
  ["The ring is too tight.", "Give grandma a ring on Sunday."],
  ["The beach was full of plastic.", "Cut up the plastic card from the old bank."],
  ["Plan the route through Norway.", "Restart the router, the connection is slow."],
  ["The scale in the bathroom is broken.", "Draw the map at a smaller scale."],
  ["The hair salon has moved.", "The cat loses so much hair."],
  ["Sign up for the first aid course.", "The sign above the door is crooked."],
  ["The lead singer is sick.", "The old pipes are made of lead."],
  ["Sharpen the kitchen knives.", "The kitchen radio only gets one station."],
  ["My sister starts her new job on Monday.", "Ask for a raise at my job in spring."],
  ["The bridge over the river is closed.", "I want to learn to play bridge."],
  ["The wedding is in a castle.", "Build a sandcastle with the twins."],
];
