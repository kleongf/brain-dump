import { expect, test } from "./app";

test("a dump becomes linked ideas, and undo takes them out again", async ({ app }) => {
  await app.open();
  await expect(app.page.getByText("What’s on your mind?")).toBeVisible();
  await app.dump(
    "Grow tomatoes on the balcony. Also small ones are best. I need to buy a balcony chair on Monday.",
  );
  await expect(app.nodes).toHaveText(["Grow tomatoes on the balcony", "I need to buy a balcony"]);
  await expect(app.entries.last()).toContainText("2 new ideas, 1 link");
  expect(await app.links()).toEqual(["Grow tomatoes on the balcony - I need to buy a balcony"]);
  const [idea, todo] = (await app.graph()).nodes;
  expect(idea).toMatchObject({ kind: "idea", due: null, mentions: 1 });
  expect(todo).toMatchObject({ kind: "todo", done: false });
  expect(new Date(`${todo!.due}T12:00`).getDay()).toBe(1);

  await app.node("Grow tomatoes on the balcony").click();
  await expect(app.panel.getByRole("list", { name: "Notes" })).toHaveText("small ones are best");
  await app.panel.getByRole("button", { name: /^I need to buy a balcony/ }).click();
  await expect(app.panel).toHaveAccessibleName("I need to buy a balcony");

  await app.entries.last().getByRole("button", { name: "Undo" }).click();
  await expect(app.nodes).toHaveCount(0);
  await expect(app.panel).toHaveCount(0);
  await app.entries.last().getByRole("button", { name: "Add again" }).click();
  await expect(app.nodes).toHaveCount(2);
});

test("a later dump links to earlier ideas, and the same idea grows", async ({ app }) => {
  await app.open();
  await app.dump("Learn to bake sourdough bread.");
  await app.dump("Learn to bake sourdough bread. Also rye flour. Sell bread at the market.");
  await expect(app.entries.last()).toContainText("1 new idea, 1 idea grew, 1 link");
  await expect(app.nodes).toHaveText(["Learn to bake sourdough bread", "Sell bread at the market"]);
  const [bread] = (await app.graph()).nodes;
  expect(bread).toMatchObject({ mentions: 2, notes: [{ text: "rye flour" }] });

  // Only what the second dump brought goes away.
  await app.entries.last().getByRole("button", { name: "Undo" }).click();
  await expect(app.nodes).toHaveText(["Learn to bake sourdough bread"]);
  expect((await app.graph()).nodes[0]).toMatchObject({ mentions: 1, notes: [] });
});

test("ideas about different things are linked if one helps with the other", async ({ app }) => {
  await app.open();
  await app.dump("For the balcony, tomatoes in pots. For the hallway, a round mirror.");
  // The model finds these two less close, and links them only because the one helps with the other.
  await app.dump("For the winter, someday a sauce from tomatoes. Buy thick socks.");
  const { nodes, edges } = await app.graph();
  expect(nodes.map(({ about }) => about)).toEqual(["balcony", "hallway", "winter", "winter"]);
  expect(edges).toHaveLength(1);
  expect(await app.links()).toEqual([expect.stringMatching(/tomatoes.* - .*sauce/)]);
});

test("ideas that help with others stay in a topic of their own", async ({ app }) => {
  await app.open();
  await app.dump("For the balcony, tomatoes in pots. Basil in a box. Mint next to the door.");
  await app.dump(
    "For the winter, someday sauce from tomatoes and basil. Someday pesto from basil and mint. Someday tea from mint and tomatoes.",
  );
  const parts = async () => {
    const { nodes, edges, topics } = await app.graph();
    const aboutOf = new Map(nodes.map(({ id, about }) => [id, about]));
    return {
      between: edges.filter(({ a, b }) => aboutOf.get(a) !== aboutOf.get(b)).length,
      topics: topics.map(({ nodeIds }) => nodeIds.map((id) => aboutOf.get(id))),
    };
  };
  // Each of the three needs two things from the balcony, and still it is not about the balcony.
  await expect.poll(parts).toEqual({
    between: 6,
    topics: [
      ["balcony", "balcony", "balcony"],
      ["winter", "winter", "winter"],
    ],
  });
});

test("an idea finds what helps with it, however much there is about the same thing", async ({
  app,
}) => {
  await app.open();
  await app.dump("For the hallway, two round lamps that hang from the ceiling.");
  const things = "basil mint thyme cushions parasol grill rug candles herbs bench".split(" ");
  await app.dump(things.map((thing) => `For the balcony, ${thing}.`).join(" "));
  await app.dump("For the balcony, lamps.");
  await expect(app.nodes).toHaveCount(12);
  // Ten ideas are more like it than the one with the lamps.
  expect(await app.links()).toContainEqual(expect.stringMatching(/balcony, lamps - .*hallway/));
});

const THINGS =
  "roof stairs garden kitchen cellar attic garage fence gutter chimney boiler carpet balcony hallway pantry shed driveway porch bathroom window doorbell mailbox lawn hedge pond patio";
/** More ideas than the model may name in one answer and its second look. */
const MANY = THINGS.split(" ").map((thing) => `The ${thing} could look much nicer`);

/** Comparing that many ideas takes a while, even with pretend models: up to 35 seconds on a busy Mac. */
const LONG = { timeout: 80_000 };

test("a long dump keeps every idea", async ({ app }) => {
  test.slow();
  await app.open();
  await app.dump(
    MANY.map((title) => `${title} once somebody takes the time for it.`).join(" "),
    LONG,
  );
  await expect(app.nodes).toHaveText(MANY);
});

test("a file that is full of ideas keeps every one", async ({ app }) => {
  test.slow();
  await app.open();
  const buffer = Buffer.from(MANY.join(".\n"));
  await app.page
    .locator("input[type=file]")
    .setInputFiles({ name: "house.md", mimeType: "text/markdown", buffer });
  await expect(app.entries.last()).toHaveAttribute("data-entry", "done", LONG);
  await expect(app.nodes).toHaveText(["house.md", ...MANY]);
});

test("what the model skips at first is asked for again", async ({ app }) => {
  await app.open();
  await app.dump(
    "Grow tomatoes on the balcony. Also water them with rain that is easy to miss. The hidden drawer under the stairs is easy to miss.",
  );
  await expect(app.nodes).toHaveText([
    "Grow tomatoes on the balcony",
    "Also water them with rain that",
    "The hidden drawer under the stairs",
  ]);
});

test("a todo that turns out to be none becomes an idea", async ({ app }) => {
  await app.open();
  await app.dump("I need to dream about boats more often. I need to call Ben.");
  const { nodes } = await app.graph();
  expect(nodes.map(({ title, kind }) => `${title}: ${kind}`)).toEqual([
    "I need to dream about boats: idea",
    "I need to call Ben: todo",
  ]);
});

test("a question lights up ideas, and its answer leads to them", async ({ app }) => {
  await app.open();
  await app.dump("Grow tomatoes on the balcony. Paint the kitchen blue. Cook tomato soup.");
  await app.ask("What did I say about tomatoes?");
  const lit = app.page.getByRole("list", { name: "Graph" }).locator("[data-lit=true]");
  await expect(lit).toHaveText(["Grow tomatoes on the balcony", "Cook tomato soup"]);
  await expect(app.nodes).toHaveCount(3);
  await app.entries
    .last()
    .getByRole("button", { name: /: Cook tomato soup$/ })
    .click();
  await expect(app.panel).toHaveAccessibleName("Cook tomato soup");

  await app.ask("Any thoughts on volcanoes?");
  await expect(app.entries.last()).toContainText("Nothing here is about that yet.");
});

test("spaces keep their ideas apart, and search finds them all", async ({ app }) => {
  await app.open();
  await app.dump("Read more poetry.");
  await app.newSpace("Writing");
  await expect(app.nodes).toHaveCount(0);
  await app.dump("Write a poetry newsletter.");
  await expect(app.nodes).toHaveText(["Write a poetry newsletter"]);

  await app.page.getByRole("button", { name: "Find ideas" }).click();
  await app.page.getByRole("searchbox", { name: "Find ideas" }).fill("poetry");
  const found = app.page.getByRole("list", { name: "Found ideas" }).getByRole("button");
  await expect(found).toHaveCount(2);
  await found.filter({ hasText: "Overall" }).click();
  await expect(app.space("Overall")).toHaveAttribute("aria-current", "page");
  await expect(app.panel).toHaveAccessibleName("Read more poetry");

  await app.close();
  await app.open();
  await expect(app.nodes).toHaveText(["Read more poetry"]);
  await expect(app.space("Writing")).toBeVisible();
});

test("a file becomes a node with its ideas around it", async ({ app }) => {
  await app.open();
  await app.page.locator("input[type=file]").setInputFiles("tests/files/garden.docx");
  await expect(app.entries.last()).toHaveAttribute("data-entry", "done");
  await expect(app.entries.last()).toContainText("garden.docx");
  await expect(app.node("garden.docx")).toBeVisible();
  const { nodes, edges } = await app.graph();
  const file = nodes.find(({ kind }) => kind === "source")!;
  const around = edges.filter(({ a, b }) => a === file.id || b === file.id);
  expect(around).toHaveLength(nodes.length - 1);
});
