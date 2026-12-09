import * as Schema from "effect/Schema";

/**
 * The Command centre's resizable layout. Sizes are in pixels and null means "the built-in
 * default"; dragging a divider replaces its default, and double-clicking puts it back.
 */
export const CommandCentreLayout = Schema.Struct({
  /** Width of the activity column. */
  left: Schema.NullOr(Schema.Number),
  /** Width of the usage column. */
  right: Schema.NullOr(Schema.Number),
  /** Height of the timeline strip. */
  timeline: Schema.NullOr(Schema.Number),
  /** Height of the team chat box under usage. */
  chat: Schema.NullOr(Schema.Number),
  /** Dividers cannot be dragged while locked. Unset until the user chooses. */
  locked: Schema.NullOr(Schema.Boolean),
});
export type CommandCentreLayout = typeof CommandCentreLayout.Type;

export const COMMAND_CENTRE_LAYOUT_KEY = "t3code:command-centre-layout";
export const defaultCommandCentreLayout: CommandCentreLayout = {
  left: null,
  right: null,
  timeline: null,
  chat: null,
  locked: null,
};

export type CommandCentreDividerId = "left" | "right" | "timeline" | "chat";
export const SIZED_DIVIDERS = ["left", "right", "timeline", "chat"] as const;

/** The gap a divider sits in (1rem). */
export const DIVIDER_GAP = 16;
export const LEFT_MIN = 208;
export const RIGHT_MIN = 272;
export const TIMELINE_MIN = 132;
export const CHAT_MIN = 56;
/** What the other panels keep: the centre column, the top row above the timeline, usage above chat. */
const TOP_ROW_MIN = 200;
const USAGE_MIN = 160;
/** Column limits as a share of the width, matching the clamp() in the CSS templates. */
const LEFT_MAX_SHARE = 0.35;
const RIGHT_MAX_SHARE = 0.4;
const TIMELINE_MAX_SHARE = 0.6;
const CHAT_MAX_SHARE = 0.6;

/** The measured grid: its size, and the height of the usage column. */
export interface CommandCentreBox {
  readonly width: number;
  readonly height: number;
  readonly rightHeight: number;
}

export function dividerLimits(id: CommandCentreDividerId, box: CommandCentreBox) {
  switch (id) {
    case "left":
      return { min: LEFT_MIN, max: Math.max(LEFT_MIN, Math.floor(box.width * LEFT_MAX_SHARE)) };
    case "right":
      return { min: RIGHT_MIN, max: Math.max(RIGHT_MIN, Math.floor(box.width * RIGHT_MAX_SHARE)) };
    case "timeline":
      return {
        min: TIMELINE_MIN,
        max: Math.max(
          TIMELINE_MIN,
          Math.min(
            Math.floor(box.height * TIMELINE_MAX_SHARE),
            box.height - DIVIDER_GAP - TOP_ROW_MIN,
          ),
        ),
      };
    case "chat":
      return {
        min: CHAT_MIN,
        max: Math.max(
          CHAT_MIN,
          Math.min(
            Math.floor(box.rightHeight * CHAT_MAX_SHARE),
            box.rightHeight - DIVIDER_GAP - USAGE_MIN,
          ),
        ),
      };
  }
}

/** A size held inside its divider's limits; a size that is not a usable number becomes the minimum. */
export function clampDivider(id: CommandCentreDividerId, size: number, box: CommandCentreBox) {
  const { min, max } = dividerLimits(id, box);
  return Number.isFinite(size) ? Math.round(Math.min(max, Math.max(min, size))) : min;
}

export function setDividerSize(
  layout: CommandCentreLayout,
  id: CommandCentreDividerId,
  size: number | null,
  box: CommandCentreBox,
): CommandCentreLayout {
  return { ...layout, [id]: size === null ? null : clampDivider(id, size, box) };
}

/** Whether the user has saved any size. */
export const hasSavedSizes = (layout: CommandCentreLayout) =>
  SIZED_DIVIDERS.some((id) => layout[id] !== null);

const positive = (size: number | null) =>
  size !== null && Number.isFinite(size) && size > 0 ? size : null;

/** Drops sizes read from storage that cannot be sizes (a hand-edited or corrupt value). */
export function sanitizeLayout(layout: CommandCentreLayout): CommandCentreLayout {
  return {
    left: positive(layout.left),
    right: positive(layout.right),
    timeline: positive(layout.timeline),
    chat: positive(layout.chat),
    locked: layout.locked,
  };
}

const DEFAULT_COLUMNS = "minmax(13rem,1fr) 1rem minmax(0,2.6fr) 1rem minmax(17rem,1.3fr)";

/**
 * The grid templates for the wide layout, as CSS variable values. Columns are: activity, gutter,
 * agent cards, gutter, usage. A custom width is clamped in CSS too, so a window made narrower later
 * cannot push the centre column out.
 */
export function layoutTemplates(layout: CommandCentreLayout) {
  const { left, right, timeline, chat } = sanitizeLayout(layout);
  const leftColumn =
    left === null
      ? "minmax(13rem,1fr)"
      : `clamp(${LEFT_MIN}px,${left}px,${LEFT_MAX_SHARE * 100}cqw)`;
  const rightColumn =
    right === null
      ? "minmax(17rem,1.3fr)"
      : `clamp(${RIGHT_MIN}px,${right}px,${RIGHT_MAX_SHARE * 100}cqw)`;
  const customColumns = left !== null || right !== null;
  return {
    columns: customColumns
      ? `${leftColumn} 1rem minmax(0,${left === null || right === null ? "2.6fr" : "1fr"}) 1rem ${rightColumn}`
      : DEFAULT_COLUMNS,
    rows:
      timeline === null
        ? "minmax(0,1fr) 1rem min(34dvh,var(--command-timeline-height))"
        : `minmax(0,1fr) 1rem clamp(${TIMELINE_MIN}px,${timeline}px,${TIMELINE_MAX_SHARE * 100}%)`,
    chatHeight:
      chat === null ? undefined : `clamp(${CHAT_MIN}px,${chat}px,${CHAT_MAX_SHARE * 100}%)`,
  };
}
