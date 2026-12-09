import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { collectAttention } from "./commandCentreAttention";
import { taskMotion } from "./commandCentreMapLogic";
import { bucketTimeline, HOUR } from "./commandCentreTimelineLogic";

const ref = { environmentId: EnvironmentId.make("matthew"), threadId: ThreadId.make("art") };

describe("Command centre activity display", () => {
  it("slows quiet work and gives attention states their own signal", () => {
    expect(taskMotion("running", false)).toBe("running");
    expect(taskMotion("running", true)).toBe("quiet");
    expect(taskMotion("waiting", false)).toBe("waiting");
    expect(taskMotion("failed", false)).toBe("failed");
    expect(taskMotion("done", false)).toBe("still");
  });

  it("clips history to six hours and stacks overlapping runs in the same lane", () => {
    const now = 10 * HOUR;
    const run = (key: string, start: number, end: number) => ({
      key,
      title: "Court art",
      ref,
      agent: "court",
      model: "gpt-5-codex",
      start: start * HOUR,
      end: end * HOUR,
    });
    const [lane] = bucketTimeline(
      [run("excluded", 1, 3), run("clip", 3, 6), run("overlap", 5, 8), run("reuse", 7, 11)],
      now,
    );
    expect(lane?.tracks).toBe(2);
    expect(lane?.bars.map(({ key, track, family }) => [key, track, family])).toEqual([
      ["clip", 0, "Codex"],
      ["overlap", 1, "Codex"],
      ["reuse", 0, "Codex"],
    ]);
    expect(lane?.bars[0]?.left).toBe(0);
    expect(lane?.bars[2]?.width).toBe(50);
  });

  it("baselines existing attention and alerts once per task and status across reconnects", () => {
    const row = { key: "task", kind: "task", status: "waiting", ref, lastSeen: null } as const;
    const online = [ref.environmentId];
    const initial = { observed: new Set<string>(), seen: new Set<string>() };
    const baseline = collectAttention(initial, online, [row]);
    expect(baseline.alerts).toEqual([]);
    const failed = { ...row, status: "failed" } as const;
    const disconnected = collectAttention(baseline, [], [failed]);
    expect(disconnected.alerts).toEqual([]);
    const reconnected = collectAttention(disconnected, online, [failed]);
    expect(reconnected.alerts).toEqual([failed]);
    expect(collectAttention(reconnected, online, [row, failed]).alerts).toEqual([]);
    const next = collectAttention(reconnected, online, [{ ...row, key: "second" }]);
    expect(next.alerts).toHaveLength(1);
  });
});
