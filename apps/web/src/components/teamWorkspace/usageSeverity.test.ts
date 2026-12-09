import { describe, expect, it } from "vite-plus/test";

import { usageGlowColor, usageSeverity, usageSeverityColor } from "./usageSeverity";

const drivers = ["claudeAgent", "codex", "gemini", "someNewProvider"];
const parse = (color: string) => {
  const match = /calc\(var\(--usage-lightness, 0\.7\) \+ (-?[\d.]+)\) ([\d.]+) ([\d.]+)\)$/.exec(
    color,
  );
  if (!match) throw new Error(color);
  return { lightness: Number(match[1]), chroma: Number(match[2]), hue: Number(match[3]) };
};
const hueOf = (percent: number, driver: string) => parse(usageSeverityColor(percent, driver)).hue;

describe("usageSeverity", () => {
  it("bands at 50, 75 and 90", () => {
    expect([0, 20, 49.9].map(usageSeverity)).toEqual(["low", "low", "low"]);
    expect([50, 60, 74.9].map(usageSeverity)).toEqual(["medium", "medium", "medium"]);
    expect([75, 80, 89.9].map(usageSeverity)).toEqual(["high", "high", "high"]);
    expect([90, 95, 100, 130].map(usageSeverity)).toEqual([
      "critical",
      "critical",
      "critical",
      "critical",
    ]);
  });
});

describe("usageSeverityColor", () => {
  const bands = {
    green: [125, 185],
    yellow: [85, 110],
    orange: [45, 70],
    red: [15, 40],
  } as const;

  it("is clearly green, yellow, orange and red in its band for every provider", () => {
    for (const driver of drivers) {
      for (const [percent, [low, high]] of [
        [0, bands.green],
        [20, bands.green],
        [40, bands.green],
        [60, bands.yellow],
        [65, bands.yellow],
        [82, bands.orange],
        [96, bands.red],
        [100, bands.red],
      ] as const) {
        const hue = hueOf(percent, driver);
        expect(hue, `${driver} at ${percent}%`).toBeGreaterThanOrEqual(low);
        expect(hue, `${driver} at ${percent}%`).toBeLessThanOrEqual(high);
      }
    }
  });

  it("shifts monotonically from green toward red as usage grows", () => {
    for (const driver of drivers) {
      let previous = Infinity;
      for (let percent = 0; percent <= 100; percent += 1) {
        const hue = hueOf(percent, driver);
        expect(hue).toBeLessThanOrEqual(previous);
        previous = hue;
      }
    }
  });

  it("gives each provider its own ramp", () => {
    const at = (percent: number) => drivers.slice(0, 3).map((d) => usageSeverityColor(percent, d));
    for (const percent of [10, 60, 82, 97]) {
      expect(new Set(at(percent)).size).toBe(3);
    }
    // Claude's green is warmer (a lower hue) than Codex's, which is warmer than Gemini's.
    expect(hueOf(10, "claudeAgent")).toBeLessThan(hueOf(10, "codex"));
    expect(hueOf(10, "codex")).toBeLessThan(hueOf(10, "gemini"));
    // An unknown provider still gets a green-to-red ramp.
    expect(usageSeverityColor(97, "someNewProvider")).toBe(usageSeverityColor(97, "codex"));
  });

  it("keeps lightness within a range readable on the track in light and dark themes", () => {
    for (const driver of drivers) {
      for (let percent = 0; percent <= 100; percent += 5) {
        const { lightness, chroma } = parse(usageSeverityColor(percent, driver));
        expect(lightness).toBeGreaterThanOrEqual(-0.05);
        expect(lightness).toBeLessThanOrEqual(0.2);
        expect(chroma).toBeGreaterThan(0.1);
      }
    }
  });

  it("clamps out-of-range and non-finite percents", () => {
    expect(usageSeverityColor(-20, "codex")).toBe(usageSeverityColor(0, "codex"));
    expect(usageSeverityColor(250, "codex")).toBe(usageSeverityColor(100, "codex"));
    expect(usageSeverityColor(Number.NaN, "codex")).toBe(usageSeverityColor(0, "codex"));
  });
});

describe("usageGlowColor", () => {
  it("blends the severity colour with the provider's", () => {
    expect(usageGlowColor("red", "blue")).toBe("color-mix(in oklab, red 70%, blue)");
  });
});
