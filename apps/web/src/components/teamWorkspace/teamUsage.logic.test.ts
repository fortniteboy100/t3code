import { describe, expect, it } from "vite-plus/test";

import {
  forecastUsage,
  mostUsageHeadroom,
  recordUsageSample,
  USAGE_HISTORY_LIMIT,
  usageHandoffHint,
  type PersonUsageView,
  type UsageSample,
  type UsageWindowView,
} from "./teamUsage.logic";

const minute = 60_000;
const start = Date.parse("2026-12-09T00:00:00Z");
const at = (minutes: number) => start + minutes * minute;
const iso = (minutes: number) => new Date(at(minutes)).toISOString();

function sample(checked: number, usedPercent: number, reset = 120): UsageSample {
  return { checkedAt: iso(checked), usedPercent, resetsAt: iso(reset) };
}

describe("recordUsageSample", () => {
  it("bounds polling history, deduplicates cached readings, and ignores late responses", () => {
    const history = Array.from({ length: 30 }, (_, index) => sample(index, index)).reduce<
      readonly UsageSample[]
    >(recordUsageSample, []);
    expect(history).toHaveLength(USAGE_HISTORY_LIMIT);
    expect(history[0]).toEqual(sample(18, 18));
    expect(recordUsageSample(history, sample(29, 29))).toBe(history);
    expect(recordUsageSample(history, sample(28, 28))).toBe(history);
    expect(recordUsageSample(history, sample(29, 30))).toEqual([
      ...history.slice(0, -1),
      sample(29, 30),
    ]);
  });

  it("drops aged samples, old resets, and samples before a usage decrease", () => {
    const history = [sample(0, 20), sample(9, 40)];
    expect(recordUsageSample(history, sample(95, 60))).toEqual([sample(9, 40), sample(95, 60)]);
    expect(recordUsageSample(history, sample(10, 1, 240))).toEqual([sample(10, 1, 240)]);
    expect(recordUsageSample(history, sample(10, 30))).toEqual([sample(10, 30)]);
  });
});

describe("forecastUsage", () => {
  it("projects the observed spend rate to 100 percent", () => {
    expect(forecastUsage([sample(0, 40)], sample(10, 70), at(10))).toEqual({
      kind: "runs-out",
      at: at(20),
    });
  });

  it("shows headroom when usage is flat or would reach the limit at or after reset", () => {
    expect(forecastUsage([sample(0, 80)], sample(10, 80), at(10))).toEqual({
      kind: "before-reset-safe",
    });
    expect(forecastUsage([sample(0, 0, 60)], sample(6, 10, 60), at(6))).toEqual({
      kind: "before-reset-safe",
    });
  });

  it("requires distinct recent samples from the same active reset window", () => {
    expect(forecastUsage([], sample(10, 20), at(10))).toBeNull();
    expect(forecastUsage([sample(10, 20)], sample(10, 20), at(10))).toBeNull();
    expect(forecastUsage([sample(7, 10)], sample(10, 20), at(10))).toBeNull();
    expect(forecastUsage([sample(0, 10)], sample(10, 20, 180), at(10))).toBeNull();
    expect(forecastUsage([sample(0, 10)], sample(10, 20), at(120))).toBeNull();
    expect(forecastUsage([sample(0, 10, 240)], sample(10, 20, 240), at(101))).toBeNull();
  });
});

const unavailable = { reading: null, stale: false, forecast: null };

function windowAt(usedPercent: number, options: Partial<UsageWindowView> = {}): UsageWindowView {
  return {
    reading: { ...sample(10, usedPercent), stale: false },
    stale: false,
    forecast: null,
    ...options,
  };
}

function person(
  name: string,
  session: UsageWindowView,
  weekly: UsageWindowView = unavailable,
): PersonUsageView {
  return { id: name, name, windows: { session, weekly } };
}

describe("usageHandoffHint", () => {
  it("suggests the other person's headroom on the constrained window", () => {
    const people = [
      person("Matthew", windowAt(70), windowAt(85)),
      person("George", windowAt(10), windowAt(40)),
    ];
    expect(usageHandoffHint(people)).toEqual({
      risk: { id: "Matthew", name: "Matthew", kind: "weekly", used: 85, reason: "usage" },
      alternative: { name: "George", remaining: 60 },
    });
    expect(mostUsageHeadroom(people, "weekly")).toBe("George");
  });

  it("treats an early exhaustion forecast as risk even below the percentage threshold", () => {
    const george = person("George", windowAt(40));
    const matthew = person("Matthew", windowAt(70, { forecast: { kind: "runs-out", at: at(20) } }));
    expect(usageHandoffHint([matthew, george])).toMatchObject({
      risk: { reason: "forecast" },
      alternative: { name: "George" },
    });
  });

  it("does not recommend an unavailable, stale, or also constrained account", () => {
    const matthew = person("Matthew", windowAt(92));
    expect(usageHandoffHint([matthew, person("George", unavailable)])).toBeNull();
    const staleGeorge = person("George", windowAt(40, { stale: true }));
    expect(usageHandoffHint([matthew, staleGeorge])).toBeNull();
    expect(mostUsageHeadroom([matthew, staleGeorge], "session")).toBeNull();
    expect(usageHandoffHint([matthew, person("George", windowAt(40), windowAt(95))])).toBeNull();
  });
});
