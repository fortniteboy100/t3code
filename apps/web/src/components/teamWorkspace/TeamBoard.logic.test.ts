import { describe, expect, it } from "vite-plus/test";

import { EXCERPT_LENGTH, findQueryFor, plainExcerpt } from "./TeamBoard.logic";

describe("plainExcerpt", () => {
  it("keeps a pinned message's words and drops its markdown marks", () => {
    const markdown = [
      "## Done",
      "",
      "I added `clamp` next to **sum** and the [tests](https://example.com) pass.",
      "",
      "- Reads the manifest first",
      "1. Asks before it writes",
      "",
      "```ts",
      "clamp(12, 0, 10);",
      "```",
    ].join("\n");
    expect(plainExcerpt(markdown)).toBe(
      "Done\n\nI added clamp next to sum and the tests pass.\n\nReads the manifest first\nAsks before it writes",
    );
  });

  it("keeps the raw text when the message is nothing but marks, and caps the length", () => {
    expect(plainExcerpt("```\n```")).toBe("```\n```");
    expect(plainExcerpt("word ".repeat(400))).toHaveLength(EXCERPT_LENGTH);
  });
});

describe("findQueryFor", () => {
  it("picks the first of the longest plain words near the start, never markdown", () => {
    expect(findQueryFor("Done\n\nI added clamp next to sum and the manifest")).toBe("manifest");
    expect(findQueryFor("## Done I fixed `clamp`")).toBe("fixed");
    expect(findQueryFor("**Tie** `x`")).toBe("Tie");
  });

  it("reads words in any script and keeps apostrophes inside a word", () => {
    expect(findQueryFor("Geoge's fix")).toBe("Geoge's");
    expect(findQueryFor("サーブの高さ ok")).toBe("サーブの高さ");
  });

  it("has nothing to look for when no word is three letters long", () => {
    expect(findQueryFor("ok, go! :)")).toBeNull();
    expect(findQueryFor("")).toBeNull();
  });
});
