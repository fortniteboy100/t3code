import * as Schema from "effect/Schema";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  readLocalStorageValue,
  removeLocalStorageItem,
  setLocalStorageItem,
  writeLocalStorageValue,
} from "../../hooks/useLocalStorage";
import {
  CHAT_MIN,
  clampDivider,
  COMMAND_CENTRE_LAYOUT_KEY,
  CommandCentreLayout,
  defaultCommandCentreLayout,
  dividerLimits,
  hasSavedSizes,
  LEFT_MIN,
  layoutTemplates,
  RIGHT_MIN,
  sanitizeLayout,
  setDividerSize,
  TIMELINE_MIN,
} from "./commandCentreLayout";

const box = { width: 1600, height: 900, rightHeight: 700 };

describe("clamping", () => {
  it("holds each size inside its limits", () => {
    expect(clampDivider("left", 10, box)).toBe(LEFT_MIN);
    expect(clampDivider("left", 5000, box)).toBe(560); // 35% of 1600
    expect(clampDivider("right", 10, box)).toBe(RIGHT_MIN);
    expect(clampDivider("right", 5000, box)).toBe(640); // 40% of 1600
    expect(clampDivider("timeline", 10, box)).toBe(TIMELINE_MIN);
    expect(clampDivider("timeline", 5000, box)).toBe(540); // 60% of 900
    expect(clampDivider("chat", 0, box)).toBe(CHAT_MIN);
    expect(clampDivider("chat", 5000, box)).toBe(420); // 60% of 700
    expect(clampDivider("left", 300.4, box)).toBe(300);
  });

  it("never lets limits cross on a small window, and treats junk as the minimum", () => {
    const small = { width: 700, height: 300, rightHeight: 200 };
    for (const id of ["left", "right", "timeline", "chat"] as const) {
      const { min, max } = dividerLimits(id, small);
      expect(max).toBeGreaterThanOrEqual(min);
    }
    expect(clampDivider("left", Number.NaN, box)).toBe(LEFT_MIN);
    expect(clampDivider("timeline", Number.POSITIVE_INFINITY, box)).toBe(TIMELINE_MIN);
  });

  it("keeps room for the other panels", () => {
    const { max } = dividerLimits("timeline", { width: 1600, height: 400, rightHeight: 700 });
    expect(max).toBe(400 - 16 - 200);
    expect(dividerLimits("chat", { width: 1600, height: 900, rightHeight: 300 }).max).toBe(124);
  });

  it("clamps when a size is set and null puts the default back", () => {
    const layout = setDividerSize(defaultCommandCentreLayout, "left", 9000, box);
    expect(layout.left).toBe(560);
    expect(setDividerSize(layout, "left", null, box).left).toBeNull();
    expect(setDividerSize(layout, "right", 400, box)).toMatchObject({ left: 560, right: 400 });
  });
});

describe("templates", () => {
  it("is the built-in layout until a size is set", () => {
    const templates = layoutTemplates(defaultCommandCentreLayout);
    expect(templates.columns).toBe(
      "minmax(13rem,1fr) 1rem minmax(0,2.6fr) 1rem minmax(17rem,1.3fr)",
    );
    expect(templates.rows).toContain("min(34dvh,var(--command-timeline-height))");
    expect(templates.chatHeight).toBeUndefined();
  });

  it("uses clamped pixel sizes, and lets the centre take the rest when both columns are set", () => {
    const templates = layoutTemplates({
      ...defaultCommandCentreLayout,
      left: 300,
      right: 500,
      timeline: 260,
      chat: 120,
    });
    expect(templates.columns).toBe(
      "clamp(208px,300px,35cqw) 1rem minmax(0,1fr) 1rem clamp(272px,500px,40cqw)",
    );
    expect(templates.rows).toBe("minmax(0,1fr) 1rem clamp(132px,260px,60%)");
    expect(templates.chatHeight).toBe("clamp(56px,120px,60%)");
  });
});

describe("persistence and lock", () => {
  beforeEach(() => removeLocalStorageItem(COMMAND_CENTRE_LAYOUT_KEY));
  const read = () =>
    readLocalStorageValue(
      COMMAND_CENTRE_LAYOUT_KEY,
      defaultCommandCentreLayout,
      CommandCentreLayout,
    );

  it("starts from the defaults and round-trips sizes and the lock", () => {
    expect(read()).toEqual(defaultCommandCentreLayout);
    const saved = { left: 320, right: 480, timeline: 240, chat: null, locked: true };
    writeLocalStorageValue(
      COMMAND_CENTRE_LAYOUT_KEY,
      saved,
      defaultCommandCentreLayout,
      CommandCentreLayout,
    );
    expect(read()).toEqual(saved);
    writeLocalStorageValue(
      COMMAND_CENTRE_LAYOUT_KEY,
      (previous) => ({ ...previous, locked: false }),
      defaultCommandCentreLayout,
      CommandCentreLayout,
    );
    expect(read()).toEqual({ ...saved, locked: false });
  });

  it("falls back to the defaults when storage holds something else", () => {
    setLocalStorageItem(COMMAND_CENTRE_LAYOUT_KEY, "{not a layout", Schema.String);
    expect(read()).toEqual(defaultCommandCentreLayout);
    setLocalStorageItem(COMMAND_CENTRE_LAYOUT_KEY, { left: "wide" }, Schema.Any);
    expect(read()).toEqual(defaultCommandCentreLayout);
  });

  it("drops sizes that cannot be sizes", () => {
    expect(
      sanitizeLayout({ left: -5, right: Number.NaN, timeline: 0, chat: 90, locked: null }),
    ).toEqual({ left: null, right: null, timeline: null, chat: 90, locked: null });
  });

  it("knows whether there is a saved layout", () => {
    expect(hasSavedSizes(defaultCommandCentreLayout)).toBe(false);
    expect(hasSavedSizes({ ...defaultCommandCentreLayout, right: 400 })).toBe(true);
    // A lock alone is not a layout.
    expect(hasSavedSizes({ ...defaultCommandCentreLayout, locked: true })).toBe(false);
  });
});
