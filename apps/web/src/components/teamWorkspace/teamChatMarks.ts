import * as Schema from "effect/Schema";
import { msg } from "gt-react";

import { useLocalStorage } from "../../hooks/useLocalStorage";

/** Flags rank chats: the list shows a higher flag first. */
export const TEAM_PRIORITIES = ["urgent", "high", "medium", "low"] as const;
export type TeamPriority = (typeof TEAM_PRIORITIES)[number];

/** Colours only label a chat; they never change its place in the list. */
export const TEAM_COLOURS = ["red", "orange", "yellow", "green", "blue", "purple"] as const;
export type TeamColour = (typeof TEAM_COLOURS)[number];

const MarkSchema = Schema.Struct({
  priority: Schema.optional(Schema.Literals(TEAM_PRIORITIES)),
  colour: Schema.optional(Schema.Literals(TEAM_COLOURS)),
});
const MarksSchema = Schema.Record(Schema.String, MarkSchema);

export type TeamChatMark = typeof MarkSchema.Type;
export type TeamChatMarks = typeof MarksSchema.Type;

export const priorityLabels = {
  urgent: msg("Urgent"),
  high: msg("High"),
  medium: msg("Medium"),
  low: msg("Low"),
} satisfies Record<TeamPriority, unknown>;

export const colourLabels = {
  red: msg("Red"),
  orange: msg("Orange"),
  yellow: msg("Yellow"),
  green: msg("Green"),
  blue: msg("Blue"),
  purple: msg("Purple"),
} satisfies Record<TeamColour, unknown>;

export const priorityDots: Record<TeamPriority, string> = {
  urgent: "🔴",
  high: "🟠",
  medium: "🟡",
  low: "🔵",
};

export const colourDots: Record<TeamColour, string> = {
  red: "🔴",
  orange: "🟠",
  yellow: "🟡",
  green: "🟢",
  blue: "🔵",
  purple: "🟣",
};

export const priorityTextClass: Record<TeamPriority, string> = {
  urgent: "text-red-500",
  high: "text-orange-500",
  medium: "text-yellow-500",
  low: "text-blue-500",
};

export const colourBackgroundClass: Record<TeamColour, string> = {
  red: "bg-red-500",
  orange: "bg-orange-500",
  yellow: "bg-yellow-400",
  green: "bg-green-500",
  blue: "bg-blue-500",
  purple: "bg-purple-500",
};

/** Higher is more urgent; a chat with no flag ranks below every flag. */
export function priorityRank(priority: TeamPriority | undefined): number {
  return priority === undefined ? 0 : TEAM_PRIORITIES.length - TEAM_PRIORITIES.indexOf(priority);
}

/** The chats with the highest flag first. Chats with the same flag keep the order they came in. */
export function sortByPriority<T extends { readonly key: string }>(
  nodes: readonly T[],
  marks: TeamChatMarks,
): T[] {
  return nodes
    .map((node, index) => ({ node, index, rank: priorityRank(marks[node.key]?.priority) }))
    .toSorted((a, b) => b.rank - a.rank || a.index - b.index)
    .map(({ node }) => node);
}

/** A mark with `patch` applied; `null` clears that part. Null when nothing is left. */
export function patchMark(
  mark: TeamChatMark | undefined,
  patch: { readonly priority?: TeamPriority | null; readonly colour?: TeamColour | null },
): TeamChatMark | null {
  const priority = patch.priority === undefined ? mark?.priority : (patch.priority ?? undefined);
  const colour = patch.colour === undefined ? mark?.colour : (patch.colour ?? undefined);
  if (priority === undefined && colour === undefined) return null;
  return {
    ...(priority === undefined ? {} : { priority }),
    ...(colour === undefined ? {} : { colour }),
  };
}

/** The flags and colours this PC put on chats, kept in the browser, not shared with the team. */
export function useTeamChatMarks() {
  const [marks, setMarks] = useLocalStorage(
    "t3code:team-chat-marks:v1",
    {} as TeamChatMarks,
    MarksSchema,
  );
  const setMark = (
    key: string,
    patch: { readonly priority?: TeamPriority | null; readonly colour?: TeamColour | null },
  ) => {
    setMarks((previous) => {
      const next = patchMark(previous[key], patch);
      const { [key]: _removed, ...rest } = previous;
      return next === null ? rest : { ...rest, [key]: next };
    });
  };
  return { marks, setMark };
}
