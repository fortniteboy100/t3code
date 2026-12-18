import { describe, expect, it } from "vite-plus/test";

import { patchMark, priorityRank, sortByPriority } from "./teamChatMarks";

const chats = ["a", "b", "c", "d", "e"].map((key) => ({ key }));

describe("sortByPriority", () => {
  it("puts higher flags first and keeps the order of chats with the same flag", () => {
    const marks = {
      b: { priority: "low" },
      d: { priority: "urgent" },
      e: { priority: "low" },
      c: { colour: "red" },
    } as const;
    expect(sortByPriority(chats, marks).map(({ key }) => key)).toEqual(["d", "b", "e", "a", "c"]);
  });

  it("leaves the order alone when nothing is flagged, colours included", () => {
    expect(sortByPriority(chats, { c: { colour: "green" } }).map(({ key }) => key)).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
    ]);
  });

  it("ranks urgent above high, medium and low, and every flag above none", () => {
    const flags = ["urgent", "high", "medium", "low", undefined] as const;
    expect(flags.map((priority) => priorityRank(priority))).toEqual([4, 3, 2, 1, 0]);
  });
});

describe("patchMark", () => {
  it("sets one part without losing the other", () => {
    const flagged = patchMark(undefined, { priority: "high" });
    expect(flagged).toEqual({ priority: "high" });
    expect(patchMark(flagged!, { colour: "blue" })).toEqual({ priority: "high", colour: "blue" });
  });

  it("clears one part, and everything when nothing is left", () => {
    expect(patchMark({ priority: "high", colour: "blue" }, { priority: null })).toEqual({
      colour: "blue",
    });
    expect(patchMark({ priority: "high" }, { priority: null })).toBeNull();
  });
});
