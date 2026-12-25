import { addDays, dayOf } from "../../src/shared/days";
import { expect, test } from "./app";
import { seed } from "./sample";

test("the list has todos first, then topics, and can be narrowed down", async ({ app }) => {
  seed(app.dataFolder);
  await app.open();
  const list = await app.openList();
  await expect(list.getByRole("region").first()).toHaveAccessibleName("To do");
  await expect(list.getByRole("region", { name: "To do" }).getByRole("listitem")).toHaveCount(6);
  // Topics change until the meaning of all ideas is known and every topic has a name.
  await expect(async () => {
    const { nodes, topics } = await app.graph();
    const bread = nodes.find(({ title }) => title.startsWith("Why does my bread"))!;
    const { name } = topics.find(({ nodeIds }) => nodeIds.includes(bread.id))!;
    expect(name).toBe("Learning to cook");
    const topic = list.getByRole("region", { name, exact: true });
    await expect(topic.getByRole("button", { name: /^Why does my bread/ })).toBeVisible({
      timeout: 500,
    });
  }).toPass({ timeout: 15_000 });
  await expect(list.getByRole("listitem")).toHaveCount(36);

  await app.page.getByRole("radio", { name: "Questions" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(6);
  await app.page.getByRole("radio", { name: "All" }).click();
  // Notes count, too.
  await app.page.getByRole("searchbox", { name: "Filter the list" }).fill("garlic roast");
  await expect(list.getByRole("listitem")).toHaveText([/^Tomato soup from roasted tomatoes/]);
  await list.getByRole("button", { name: /^Tomato soup/ }).click();
  await expect(app.panel).toHaveAccessibleName("Tomato soup from roasted tomatoes");
  await app.page.getByRole("searchbox", { name: "Filter the list" }).fill("zebra");
  await expect(list).toHaveText("Nothing here matches.");
});

test("todos can be done and have a date, and the sidebar counts what is due", async ({ app }) => {
  await app.open();
  await app.dump("I need to water the plants. I have to call Mara. I need to buy pots.");
  const list = await app.openList();
  await app.page.getByRole("radio", { name: "Todos" }).click();
  const group = (name: string) => list.getByRole("region", { name });
  await expect(group("No date").getByRole("listitem")).toHaveCount(3);

  const due = (title: string) => list.getByRole("button", { name: `Due date of ${title}` });
  const plants = "I need to water the plants";
  await due(plants).click();
  await app.page.getByRole("menuitem", { name: "Today" }).click();
  await expect(group("Today")).toContainText("water the plants");
  const badge = app.space("Overall").getByRole("img");
  await expect(badge).toHaveAccessibleName("1 todo is due");

  // Any other date is picked, and typed ones only count when they are complete.
  const yesterday = addDays(dayOf(new Date()), -1);
  await due("I have to call Mara").click();
  await app.page.getByRole("menuitem", { name: "Pick a date…" }).click();
  await app.page.getByLabel("Date for I have to call Mara").fill(yesterday);
  await app.page.keyboard.press("Enter");
  await expect(group("Overdue")).toContainText("Yesterday");
  await expect(badge).toHaveAccessibleName("2 todos are due");

  await list.getByRole("checkbox", { name: `Done: ${plants}` }).click();
  await expect(group("Done")).toContainText("water the plants");
  await expect(badge).toHaveAccessibleName("1 todo is due");
  await due("I have to call Mara").click();
  await app.page.getByRole("menuitem", { name: "No date" }).click();
  await expect(badge).toHaveCount(0);

  await app.close();
  await app.open();
  expect((await app.graph()).nodes).toMatchObject([
    { done: true, due: dayOf(new Date()) },
    { done: false, due: null },
    { done: false, due: null },
  ]);
});

test("a list of 2,000 ideas opens quickly", async ({ app }) => {
  seed(app.dataFolder, 2000);
  await app.open();
  const start = Date.now();
  const list = await app.openList();
  await expect(list.getByRole("region", { name: "To do" })).toBeVisible();
  // Without a graphics chip, as on our Linux machines, the graph is slow to let go.
  expect(Date.now() - start).toBeLessThan(process.platform === "darwin" ? 4000 : 15_000);
  // Rows further down are made on the way there.
  expect(await list.getByRole("button").count()).toBeLessThan(1500);
  const last = list.getByRole("region").last();
  // It is replaced while the ideas are still being sorted into topics.
  await expect(async () => {
    await last.scrollIntoViewIfNeeded({ timeout: 1000 });
    await expect(last.getByRole("listitem").getByRole("button").last()).toBeVisible({
      timeout: 1000,
    });
  }).toPass();
  await app.page.getByRole("searchbox", { name: "Filter the list" }).fill("seedlings 7");
  await expect(list.getByRole("listitem").first()).toContainText("Swap seedlings");
});
