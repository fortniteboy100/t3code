import type { TeamWorkspaceModel } from "@t3tools/client-runtime/team-workspace";
import type { ActivityStatus, CommandCentreActivityRow } from "./commandCentreActivity";

export const modelColors = {
  Claude: "#ff9a46",
  Codex: "#40eafa",
  Gemini: "#d3ffbb",
  other: "#aab3b9",
};

export function modelFamily(model: string | null) {
  if (/claude|anthropic|sonnet|opus|haiku/i.test(model ?? "")) return "Claude";
  if (/codex|openai|gpt|^o[134](?:-|$)/i.test(model ?? "")) return "Codex";
  // oxlint-disable-next-line t3code/no-untranslated-copy -- provider model family identifier.
  if (/gemini|google/i.test(model ?? "")) return "Gemini";
  return "other";
}

export function taskMotion(status: ActivityStatus, quiet: boolean) {
  switch (status) {
    case "running":
      return quiet ? "quiet" : "running";
    case "waiting":
      return "waiting";
    case "failed":
      return "failed";
    default:
      return "still";
  }
}

const statusPriority: Record<ActivityStatus, number> = {
  waiting: 0,
  failed: 1,
  running: 2,
  queued: 3,
  paused: 4,
  done: 5,
  stopped: 6,
};

export function groupCommandCentreTasks(
  model: TeamWorkspaceModel,
  rows: readonly CommandCentreActivityRow[],
) {
  const masters = new Map(
    [...model.byKey.values()]
      .filter(({ thread }) => thread.team?.master && !thread.archived)
      .sort((a, b) => a.thread.title.localeCompare(b.thread.title))
      .map((node) => [
        node.key,
        {
          node,
          activity: null as CommandCentreActivityRow | null,
          tasks: [] as CommandCentreActivityRow[],
        },
      ]),
  );
  const unassigned: CommandCentreActivityRow[] = [];
  for (const row of rows) {
    const master = row.masterKey === null ? undefined : masters.get(row.masterKey);
    if (row.kind === "master") {
      if (master) master.activity = row;
    } else if (master) {
      master.tasks.push(row);
    } else {
      unassigned.push(row);
    }
  }
  const byStatus = (a: CommandCentreActivityRow, b: CommandCentreActivityRow) =>
    statusPriority[a.status] - statusPriority[b.status];
  for (const { tasks } of masters.values()) tasks.sort(byStatus);
  return { masters: [...masters.values()], unassigned: unassigned.sort(byStatus) };
}

const liveStatuses: readonly ActivityStatus[] = ["queued", "running", "waiting"];

/** Work that is going on right now, or that someone has to look at: everything else is finished. */
export function isShownTask(row: CommandCentreActivityRow) {
  return (
    liveStatuses.includes(row.status) ||
    row.possiblyStalled ||
    row.status === "paused" ||
    (row.status === "failed" && !row.cleared)
  );
}

/** Splits a master's tasks into the ones worth showing and the finished ones kept behind a toggle. */
export function splitMasterTasks(tasks: readonly CommandCentreActivityRow[]) {
  const shown: CommandCentreActivityRow[] = [];
  const finished: CommandCentreActivityRow[] = [];
  for (const row of tasks) (isShownTask(row) ? shown : finished).push(row);
  return {
    shown,
    finished,
    working: tasks.filter((row) => liveStatuses.includes(row.status)).length,
    needsYou: tasks.filter((row) => isShownTask(row) && !liveStatuses.includes(row.status)).length,
  };
}
