import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { planSplitView } from "./teamSplitView";

const here = EnvironmentId.make("env-here");
const there = EnvironmentId.make("env-there");
const open = scopeThreadRef(here, ThreadId.make("open"));

describe("planSplitView", () => {
  it("has nothing to split beside when no chat is open", () => {
    expect(planSplitView(null, { environmentId: here, threadId: ThreadId.make("a") })).toEqual({
      kind: "no-chat-open",
    });
  });

  it("puts a chat from the same PC beside the open one as a full chat", () => {
    expect(planSplitView(open, { environmentId: here, threadId: ThreadId.make("a") })).toEqual({
      kind: "beside",
    });
  });

  it("does not split a chat against itself", () => {
    expect(planSplitView(open, open)).toEqual({ kind: "already-open" });
  });

  it("reads a chat from another PC through the open chat's PC", () => {
    expect(planSplitView(open, { environmentId: there, threadId: ThreadId.make("a") })).toEqual({
      kind: "linked",
      viaEnvironmentId: here,
    });
  });
});
