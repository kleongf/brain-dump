import { expect, test } from "vitest";
import { sayDay } from "../../src/renderer/src/spaces/groups";
import { addDays } from "../../src/shared/days";

test("days are said the way people say them", () => {
  const today = "2026-12-25"; // A Friday.
  const say = (day: string) => sayDay(day, today);
  expect(say(today)).toBe("Today");
  expect(say("2026-12-26")).toBe("Tomorrow");
  expect(say("2026-12-24")).toBe("Yesterday");
  expect(say("2026-12-31")).toBe("Thursday");
  // A week from now is not simply "Friday".
  expect(say("2027-01-01")).toBe("Jan 1, 2027");
  expect(say("2026-12-01")).toBe("Dec 1");
  expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  expect(addDays("2026-03-08", 1)).toBe("2026-03-09");
});
