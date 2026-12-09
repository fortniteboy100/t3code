import {
  findTeamNode,
  teamAncestry,
  teamThreadKey,
  type TeamNode,
  type TeamWorkspaceModel,
} from "@t3tools/client-runtime/team-workspace";
import type {
  TeamActivityRun,
  TeamDelegatedTask,
  TeamPerson,
  TeamThreadRef,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

import type { TeamMachine } from "../../state/teamWorkspace";

export const COMMAND_CENTRE_STALL_THRESHOLD_MS = 30 * 60_000;

export type ActivityStatus = "queued" | "running" | "waiting" | "done" | "failed" | "stopped";

function activityStatus(
  status: TeamDelegatedTask["status"] | TeamActivityRun["status"],
): ActivityStatus {
  switch (status) {
    case "pending":
    case "preparing":
    case "queued":
    case "starting":
    case "idle":
      return "queued";
    case "completed":
      return "done";
    case "cancelled":
    case "interrupted":
    case "rolled_back":
      return "stopped";
    default:
      return status;
  }
}

function isActive(status: ActivityStatus) {
  return status === "queued" || status === "running" || status === "waiting";
}

export interface CommandCentreActivityRow {
  readonly key: string;
  readonly kind: "task" | "master";
  readonly ref: TeamThreadRef;
  readonly title: string | null;
  readonly master: string | null;
  readonly masterKey: string | null;
  readonly origin: TeamThreadRef;
  readonly agentKey: string;
  readonly completedAt: DateTime.Utc | null;
  readonly runId?: string;
  readonly delegatedOnly?: boolean;
  readonly parent: string | null;
  readonly person: TeamPerson | null;
  readonly assignee: TeamPerson | null;
  readonly machine: string | null;
  readonly status: ActivityStatus;
  readonly possiblyStalled: boolean;
  readonly model: TeamActivityRun["model"];
  readonly startedAt: DateTime.Utc;
  readonly updatedAt: DateTime.Utc;
  readonly elapsedUntil: number;
  readonly lastSeen: DateTime.Utc | null;
}

export function buildCommandCentreActivity(
  model: Pick<TeamWorkspaceModel, "byKey">,
  machines: ReadonlyArray<
    Pick<TeamMachine, "environmentId" | "label" | "state" | "stale" | "observedAt">
  >,
  now: number,
) {
  const machineById = new Map(machines.map((machine) => [machine.environmentId, machine]));
  const linkedChildren = new Set<string>();
  const rows: CommandCentreActivityRow[] = [];

  const add = (
    attribution: TeamNode,
    row: Omit<
      CommandCentreActivityRow,
      | "master"
      | "masterKey"
      | "origin"
      | "agentKey"
      | "completedAt"
      | "parent"
      | "person"
      | "machine"
      | "possiblyStalled"
      | "elapsedUntil"
      | "lastSeen"
    >,
    location: { readonly ref: TeamThreadRef; readonly label: string | null },
    completedAt: DateTime.Utc | null,
    recordedParent?: string,
  ) => {
    const ancestry = teamAncestry(model, attribution.key);
    const master =
      attribution.thread.team?.master === true ? attribution : (ancestry?.master ?? null);
    const machine = machineById.get(location.ref.environmentId);
    const live = machine?.state === "connected" && !machine.stale;
    const lastSeen = live ? null : (machine?.observedAt ?? row.updatedAt);
    const until = completedAt ?? lastSeen;
    rows.push({
      ...row,
      master: master?.thread.title ?? null,
      masterKey: master?.key ?? null,
      origin: master?.ref ?? ancestry?.unreachableParent?.ref ?? attribution.ref,
      agentKey:
        teamThreadKey(row.ref) === attribution.key &&
        row.kind === "task" &&
        row.key !== attribution.key
          ? row.key
          : teamThreadKey(row.ref),
      completedAt,
      parent:
        recordedParent ??
        ancestry?.unreachableParent?.recordedTitle ??
        ancestry?.path.at(-2)?.thread.title ??
        null,
      person: master?.thread.team?.owner ?? attribution.thread.team?.owner ?? null,
      machine: machine?.label ?? location.label,
      possiblyStalled:
        live &&
        !row.delegatedOnly &&
        (row.status === "queued" || row.status === "running") &&
        now - DateTime.toEpochMillis(row.updatedAt) >= COMMAND_CENTRE_STALL_THRESHOLD_MS,
      elapsedUntil: until === null ? now : DateTime.toEpochMillis(until),
      lastSeen,
    });
  };

  for (const parent of model.byKey.values()) {
    for (const task of parent.thread.tasks ?? []) {
      const child = task.child === null ? null : findTeamNode(model, task.child);
      if (child !== null) linkedChildren.add(child.key);
      const run = child?.thread.activityRun;
      // A child can receive another turn after completing its task.
      const childRun =
        run !== undefined &&
        (run.delegatedTaskId === task.id ||
          (task.childRunId === undefined
            ? run.delegatedTaskId === undefined &&
              (task.completedAt === null ||
                DateTime.isLessThanOrEqualTo(run.startedAt, task.completedAt))
            : run.runId === task.childRunId))
          ? run
          : undefined;
      const parentStatus = activityStatus(task.status);
      const childStatus =
        childRun !== undefined &&
        (child?.thread.awaitingInput || child?.thread.delegatedWork === "needs-input")
          ? "waiting"
          : childRun !== undefined && child?.thread.delegatedWork === "working"
            ? "running"
            : childRun === undefined || childRun.status === "idle"
              ? parentStatus
              : activityStatus(childRun.status);
      const status =
        parentStatus === "queued" || parentStatus === "running" ? childStatus : parentStatus;
      const childRunId = childRun?.runId ?? task.childRunId;
      const updatedAt =
        childRun && child && DateTime.isGreaterThan(child.thread.updatedAt, task.updatedAt)
          ? child.thread.updatedAt
          : task.updatedAt;
      add(
        parent,
        {
          key: JSON.stringify([parent.key, task.id]),
          kind: "task",
          ...(childRunId === undefined ? {} : { runId: childRunId }),
          ref: task.child ?? parent.ref,
          title: child?.thread.title ?? task.title,
          assignee: child?.thread.team?.assignee ?? null,
          status,
          model: {
            requested: task.model.requested ?? childRun?.model.requested ?? null,
            executed: task.model.executed ?? childRun?.model.executed ?? null,
          },
          startedAt: childRun?.startedAt ?? task.startedAt ?? task.updatedAt,
          updatedAt,
        },
        { ref: task.child ?? parent.ref, label: task.remoteLabel ?? parent.machineLabel },
        isActive(status) ? null : (task.completedAt ?? childRun?.completedAt ?? updatedAt),
        parent.thread.title,
      );
    }
  }

  for (const node of model.byKey.values()) {
    const { thread } = node;
    const run = thread.activityRun;
    if (thread.providerNative) continue;
    const master = thread.team?.master === true;
    if (!master && linkedChildren.has(node.key)) continue;
    const delegated = node.parent?.source === "delegation" || node.parent?.source === "subagent";
    if (!master && !delegated) continue;
    const ownStatus = thread.awaitingInput
      ? "waiting"
      : run && run.status !== "idle"
        ? activityStatus(run.status)
        : null;
    const status =
      thread.delegatedWork === "needs-input"
        ? "waiting"
        : thread.delegatedWork === "working" && ownStatus !== "waiting"
          ? "running"
          : ownStatus;
    if (status === null) continue;
    const delegatedOnly =
      thread.delegatedWork !== undefined && (ownStatus === null || !isActive(ownStatus));
    if (master && (thread.archived || (!isActive(status) && status !== "failed"))) continue;
    add(
      node,
      {
        key: node.key,
        kind: master ? "master" : "task",
        ref: node.ref,
        title: thread.title,
        assignee: thread.team?.assignee ?? null,
        status,
        ...(run?.runId && !delegatedOnly ? { runId: run.runId } : {}),
        ...(delegatedOnly ? { delegatedOnly } : {}),
        model: run?.model ?? { requested: null, executed: null },
        startedAt: delegatedOnly ? thread.updatedAt : (run?.startedAt ?? thread.updatedAt),
        updatedAt: thread.updatedAt,
      },
      { ref: node.ref, label: node.machineLabel },
      isActive(status) ? null : (run?.completedAt ?? thread.updatedAt),
    );
  }

  const attention: CommandCentreActivityRow[] = [];
  const running: CommandCentreActivityRow[] = [];
  const recent: CommandCentreActivityRow[] = [];
  let liveTotal = 0;
  for (const row of rows.sort(
    (a, b) => DateTime.toEpochMillis(b.updatedAt) - DateTime.toEpochMillis(a.updatedAt),
  )) {
    const live = row.lastSeen === null && isActive(row.status);
    if (live && !row.delegatedOnly) liveTotal++;
    if (row.status === "failed" || row.status === "waiting" || row.possiblyStalled) {
      attention.push(row);
    } else if (live) {
      running.push(row);
    } else {
      recent.push(row);
    }
  }
  return { attention, running, recent, liveTotal, rows };
}
