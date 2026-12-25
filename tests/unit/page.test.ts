import { expect, test } from "vitest";
import { webAddress } from "../../src/renderer/src/chat/page";

test("only a text that is one web address adds a page", () => {
  expect(webAddress(" https://example.com/a?b=c#d \n")).toBe("https://example.com/a?b=c#d");
  expect(webAddress("www.example.com")).toBe("https://www.example.com/");
  for (const text of [
    "Look at https://example.com",
    "https://example.com is good",
    "https://",
    "example.com",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "",
  ]) {
    expect(webAddress(text), text).toBeNull();
  }
});
