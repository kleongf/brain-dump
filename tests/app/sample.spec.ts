import { expect, test } from "./app";
import { seed } from "./sample";

test("the sample graph opens, with links between its topics", async ({ app }) => {
  seed(app.dataFolder);
  await app.open();
  await expect(app.nodes).toHaveCount(36);
  expect(await app.links()).toContain(
    "Grow tomatoes on the balcony - Tomato soup from roasted tomatoes",
  );
  await app.node("Grow tomatoes on the balcony").click();
  await expect(app.panel.getByRole("list", { name: "Linked ideas" })).toContainText(
    "the harvest goes into it",
  );
});
