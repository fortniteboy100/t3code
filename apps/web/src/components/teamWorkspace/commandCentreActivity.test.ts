import { buildTeamWorkspace } from "@t3tools/client-runtime/team-workspace";
import {
  EnvironmentId,
  NodeId,
  ProjectId,
  RunId,
  ThreadId,
  type TeamDelegatedTask,
  type TeamSharedThread,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  buildCommandCentreActivity,
  COMMAND_CENTRE_RECENT_MS,
  COMMAND_CENTRE_STALL_THRESHOLD_MS,
} from "./commandCentreActivity";
import { groupCommandCentreTasks, splitMasterTasks } from "./commandCentreMapLogic";
import { buildTimeline } from "./commandCentreTimelineLogic";

const now = Date.parse("2026-12-09T05:00:00Z");
const at = (minutes: number) => DateTime.makeUnsafe(now - minutes * 60_000);
const matthew = { id: "matthew", name: "Matthew" };
const george = { id: "george", name: "George" };
const georgePc = EnvironmentId.make("george-pc");
const matthewPc = EnvironmentId.make("matthew-pc");
const projectId = ProjectId.make("aero");
const masterId = ThreadId.make("master");
const childId = ThreadId.make("child");
const taskId = NodeId.make("task");
const taskRun = RunId.make("run");
const georgeMachine = {
  environmentId: georgePc,
  label: "George’s PC",
  state: "connected",
  stale: false,
} as const;
const matthewMachine = {
  environmentId: matthewPc,
  label: "Matthew’s PC",
  state: "connected",
  stale: false,
} as const;

function thread(threadId: ThreadId, patch: Partial<TeamSharedThread> = {}): TeamSharedThread {
  return {
    threadId,
    projectId,
    title: threadId,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
    createdAt: at(90),
    updatedAt: at(1),
    archived: false,
    status: "running",
    awaitingInput: false,
    providerNative: false,
    visibility: "shared",
    team: null,
    ...patch,
  };
}

const masterMeta = {
  owner: matthew,
  master: true,
  masterOrder: 0,
  shared: true,
  assignee: null,
  associatedParent: null,
  updatedAt: at(10),
};
const task: TeamDelegatedTask = {
  id: taskId,
  title: "Create court art",
  child: { environmentId: georgePc, threadId: childId },
  childRunId: taskRun,
  remoteLabel: "George’s PC",
  model: { requested: "sonnet", executed: null },
  status: "running",
  startedAt: at(12),
  completedAt: null,
  updatedAt: at(10),
};

function team(left: TeamSharedThread[], right: TeamSharedThread[] = []) {
  return buildTeamWorkspace({
    me: matthew,
    listings: [
      { ...matthewMachine, machineLabel: matthewMachine.label, profile: null, threads: left },
      { ...georgeMachine, machineLabel: georgeMachine.label, profile: null, threads: right },
    ],
  });
}

describe("Command centre activity", () => {
  it("joins the remote child by environment and thread and attributes the work to its master’s owner", () => {
    const master = thread(masterId, { title: "Code & gameplay", team: masterMeta, tasks: [task] });
    const child = thread(childId, {
      title: "Create court art",
      awaitingInput: true,
      activityRun: {
        runId: taskRun,
        status: "running",
        model: { requested: "sonnet", executed: "sonnet-4-6" },
        startedAt: at(11),
        completedAt: null,
      },
      delegatedFrom: { environmentId: matthewPc, threadId: masterId, title: master.title },
      team: { ...masterMeta, master: false, assignee: george, owner: george },
    });
    const model = team([master, thread(childId)], [child]);
    const rows = buildCommandCentreActivity(model, [matthewMachine, georgeMachine], now);
    const grouped = groupCommandCentreTasks(model, rows.rows);
    expect(grouped.unassigned).toEqual([]);
    expect(grouped.masters[0]?.node.ref.environmentId).toBe(matthewPc);
    expect(grouped.masters[0]?.tasks.map((task) => task.ref.environmentId)).toEqual([georgePc]);
    expect(rows.attention).toContainEqual(
      expect.objectContaining({ kind: "master", status: "waiting" }),
    );
    expect(rows.attention.find((row) => row.kind === "task")).toMatchObject({
      ref: { environmentId: georgePc, threadId: childId },
      master: "Code & gameplay",
      person: matthew,
      assignee: george,
      machine: "George’s PC",
      status: "waiting",
      model: { requested: "sonnet", executed: "sonnet-4-6" },
    });
    expect(rows.liveTotal).toBe(1);
    expect(rows.running).toEqual([]);
    expect(rows.recent).toEqual([]);
  });

  it("shows an idle master as working until nested cross-PC work finishes", () => {
    const master = thread(masterId, { status: "idle", team: masterMeta });
    const child = thread(childId, {
      status: "idle",
      delegatedFrom: {
        ...task.child!,
        environmentId: matthewPc,
        threadId: masterId,
        title: master.title,
      },
    });
    const grandchild = thread(ThreadId.make("grandchild"), {
      status: "queued",
      delegatedFrom: { environmentId: georgePc, threadId: childId, title: child.title },
    });
    const machines = [matthewMachine, georgeMachine];
    const working = buildCommandCentreActivity(team([master, grandchild], [child]), machines, now);
    expect(working.running).toContainEqual(
      expect.objectContaining({
        kind: "master",
        ref: { threadId: masterId, environmentId: matthewPc },
        status: "running",
      }),
    );
    const settled = buildCommandCentreActivity(
      team([master, { ...grandchild, status: "completed" }], [child]),
      machines,
      now,
    );
    expect(settled.running.filter((row) => row.kind === "master")).toEqual([]);
  });

  it("keeps a later child turn from overwriting the task’s model and status", () => {
    const child = thread(childId, {
      awaitingInput: true,
      activityRun: {
        runId: RunId.make("follow-up"),
        status: "waiting",
        model: { requested: "opus", executed: "opus-4-6" },
        startedAt: at(3),
        completedAt: null,
      },
    });
    const rows = buildCommandCentreActivity(
      team([thread(masterId, { team: masterMeta, tasks: [task] })], [child]),
      [matthewMachine, georgeMachine],
      now,
    );
    expect(rows.running.filter((row) => row.kind === "task")).toMatchObject([
      { status: "running", model: { requested: "sonnet", executed: null } },
    ]);
    expect(rows.attention).toEqual([]);
  });

  it("lists active masters and retains a child whose parent PC has no listing", () => {
    const run = {
      status: "running",
      model: { requested: "sonnet", executed: null },
      startedAt: at(15),
      completedAt: null,
    } as const;
    const rows = buildCommandCentreActivity(
      team(
        [thread(masterId, { team: masterMeta, activityRun: run })],
        [
          thread(childId, {
            delegatedFrom: {
              environmentId: matthewPc,
              threadId: ThreadId.make("missing"),
              title: "Remote master",
            },
            activityRun: run,
          }),
        ],
      ),
      [matthewMachine, georgeMachine],
      now,
    );
    expect(rows.liveTotal).toBe(2);
    expect(rows.running).toMatchObject([
      { kind: "master", person: matthew, ref: { environmentId: matthewPc, threadId: masterId } },
      {
        kind: "task",
        person: null,
        parent: "Remote master",
        ref: { environmentId: georgePc, threadId: childId },
      },
    ]);
  });

  it("groups failed, waiting and inactive-progress work and freezes elapsed time for an offline PC", () => {
    const old = DateTime.makeUnsafe(now - COMMAND_CENTRE_STALL_THRESHOLD_MS);
    const tasks = [
      { ...task, id: NodeId.make("stalled"), child: null, updatedAt: old },
      { ...task, id: NodeId.make("failed"), child: null, status: "failed", completedAt: at(2) },
      { ...task, id: NodeId.make("waiting"), child: null, status: "waiting" },
      { ...task, id: NodeId.make("done"), child: null, status: "completed", completedAt: at(1) },
      task,
    ] satisfies TeamDelegatedTask[];
    const rows = buildCommandCentreActivity(
      team([thread(masterId, { team: masterMeta, tasks })]),
      [matthewMachine, { ...georgeMachine, state: "offline", stale: true, observedAt: at(7) }],
      now,
    );
    expect(
      rows.attention
        .filter((row) => row.kind === "task")
        .map((row) => [row.status, row.possiblyStalled]),
    ).toEqual([
      ["failed", false],
      ["waiting", false],
      ["running", true],
    ]);
    expect(rows.liveTotal).toBe(2);
    expect(rows.recent).toMatchObject([
      { status: "done", elapsedUntil: DateTime.toEpochMillis(at(1)), lastSeen: null },
      { status: "running", elapsedUntil: DateTime.toEpochMillis(at(7)), lastSeen: at(7) },
    ]);
  });
});

describe("Command centre failed runs", () => {
  const failedAt = at(20);
  // A task that ran on George's PC and failed 20 minutes ago.
  function failedRows(patch: Partial<TeamSharedThread> = {}) {
    const run = {
      runId: taskRun,
      status: "failed",
      model: { requested: "sonnet", executed: "sonnet-4-6" },
      startedAt: at(40),
      completedAt: failedAt,
    } as const;
    const child = thread(childId, {
      status: "failed",
      activityRun: run,
      delegatedFrom: { environmentId: matthewPc, threadId: masterId, title: "Master" },
      ...patch,
    });
    const failedTask = { ...task, status: "failed", completedAt: failedAt } as const;
    return buildCommandCentreActivity(
      team([thread(masterId, { team: masterMeta, tasks: [failedTask] })], [child]),
      [matthewMachine, georgeMachine],
      now,
    );
  }
  const taskRow = (rows: ReturnType<typeof failedRows>) =>
    rows.rows.find((row) => row.kind === "task");

  it("keeps a real error red, and offers to clear it on the PC that hosts the chat", () => {
    const rows = failedRows({ lastErrorClass: "provider_error", lastErrorCode: "api_error_500" });
    expect(rows.attention.map((row) => row.status)).toEqual(["failed"]);
    expect(taskRow(rows)).toMatchObject({
      status: "failed",
      cleared: false,
      failedAt: DateTime.formatIso(failedAt),
      ref: { environmentId: georgePc, threadId: childId },
    });
  });

  it("calls a usage limit a pause, and a stop a stop: neither needs attention", () => {
    const paused = failedRows({ lastErrorClass: "usage_limit" });
    expect(paused.attention).toEqual([]);
    expect(taskRow(paused)).toMatchObject({ status: "paused", failedAt: null });
    const limitCode = failedRows({ lastErrorCode: "rate_limited" });
    expect(taskRow(limitCode)?.status).toBe("paused");
    const stopped = failedRows({ latestRunStopRequested: true });
    expect(stopped.attention).toEqual([]);
    expect(taskRow(stopped)).toMatchObject({ status: "stopped", failedAt: null, cleared: false });
    const killed = failedRows({ lastErrorCode: "process_killed_by_signal" });
    expect(taskRow(killed)?.status).toBe("stopped");
  });

  it("shows a /compact the usage limit stopped as paused, and any other failed compaction as failed", () => {
    // The adapter records a limited /compact as class usage_limit, code compaction_failed.
    const limited = failedRows({
      lastErrorClass: "usage_limit",
      lastErrorCode: "compaction_failed",
    });
    expect(limited.attention).toEqual([]);
    expect(taskRow(limited)).toMatchObject({ status: "paused", failedAt: null, cleared: false });
    // A compaction that failed for another reason is still a failure that needs attention.
    const real = failedRows({
      lastErrorClass: "provider_error",
      lastErrorCode: "compaction_failed",
    });
    expect(real.attention.map((row) => row.status)).toEqual(["failed"]);
    expect(taskRow(real)?.status).toBe("failed");
    // With no class recorded, the code alone does not make it a pause.
    expect(failedRows({ lastErrorCode: "compaction_failed" }).attention).toHaveLength(1);
  });

  it("a cleared failure leaves the list, and a failure newer than the visit shows again", () => {
    // George's PC recorded a visit after the failure: the failure is cleared and no longer listed.
    const cleared = failedRows({ lastVisitedAt: at(5) });
    expect(cleared.attention).toEqual([]);
    expect(taskRow(cleared)).toBeUndefined();
    // A visit from before the failure does not clear it.
    const before = failedRows({ lastVisitedAt: at(30) });
    expect(before.attention.map((row) => row.status)).toEqual(["failed"]);
    expect(taskRow(before)?.cleared).toBe(false);
  });

  it("clears a failed master chat off the list, and leaves a task with no chat alone", () => {
    const run = {
      runId: RunId.make("master-run"),
      status: "failed",
      model: { requested: "opus", executed: null },
      startedAt: at(40),
      completedAt: failedAt,
    } as const;
    const earlierRun = {
      ...run,
      runId: RunId.make("earlier-master-run"),
      startedAt: at(80),
      completedAt: at(60),
    };
    const master = (patch: Partial<TeamSharedThread> = {}) => {
      const model = team([
        thread(masterId, {
          status: "failed",
          team: masterMeta,
          activityRun: run,
          activityHistory: [run, earlierRun],
          ...patch,
        }),
      ]);
      const activity = buildCommandCentreActivity(model, [matthewMachine, georgeMachine], now);
      return { ...activity, lanes: buildTimeline(model, activity.rows, now) };
    };
    const failed = master();
    expect(failed.attention).toMatchObject([{ kind: "master", status: "failed" }]);
    expect(failed.lanes[0]?.bars.map((bar) => bar.failure)).toEqual([
      undefined,
      { failedAt: DateTime.formatIso(failedAt) },
    ]);
    for (const patch of [
      { lastVisitedAt: at(1) },
      { lastErrorClass: "usage_limit" },
      { latestRunStopRequested: true },
    ] satisfies Partial<TeamSharedThread>[]) {
      const settled = master(patch);
      expect(settled.rows).toEqual([]);
      expect(settled.lanes[0]?.bars.map((bar) => bar.failure)).toEqual([undefined, undefined]);
    }
    // A task whose chat is not listed cannot be cleared: there is nowhere to record it.
    const orphan = buildCommandCentreActivity(
      team([
        thread(masterId, {
          team: masterMeta,
          tasks: [{ ...task, child: null, status: "failed", completedAt: failedAt }],
        }),
      ]),
      [matthewMachine, georgeMachine],
      now,
    );
    expect(orphan.attention).toMatchObject([{ status: "failed", failedAt: null }]);
  });
});

describe("Command centre listing", () => {
  const doneAt = (minutesAgo: number, patch: Partial<TeamSharedThread> = {}) => {
    const run = {
      runId: taskRun,
      status: "completed",
      model: { requested: "sonnet", executed: "sonnet-4-6" },
      startedAt: at(minutesAgo + 10),
      completedAt: at(minutesAgo),
    } as const;
    const child = thread(childId, {
      status: "completed",
      activityRun: run,
      updatedAt: at(minutesAgo),
      delegatedFrom: { environmentId: matthewPc, threadId: masterId, title: "Master" },
      ...patch,
    });
    const finished = {
      ...task,
      status: "completed",
      completedAt: at(minutesAgo),
      updatedAt: at(minutesAgo),
    } as const;
    return team([thread(masterId, { team: masterMeta, tasks: [finished] })], [child]);
  };
  const listed = (model: ReturnType<typeof doneAt>, dismissed = {}) =>
    buildCommandCentreActivity(model, [matthewMachine, georgeMachine], now, dismissed).rows.filter(
      (row) => row.kind === "task",
    );

  it("lists a task that finished recently and drops it once it is old", () => {
    expect(listed(doneAt(30))).toHaveLength(1);
    expect(listed(doneAt(COMMAND_CENTRE_RECENT_MS / 60_000 + 5))).toEqual([]);
  });

  it("drops a task whose chat was archived, while the chat stays in the shared chats", () => {
    const model = doneAt(30, { archived: true });
    expect(listed(model)).toEqual([]);
    expect(model.byKey.size).toBeGreaterThan(1);
  });

  it("drops a cleared row until its chat does something new", () => {
    const [row] = listed(doneAt(30));
    const dismissed = { [row!.key]: DateTime.toEpochMillis(row!.updatedAt) };
    expect(listed(doneAt(30), dismissed)).toEqual([]);
    const later = doneAt(5);
    expect(listed(later, dismissed)).toHaveLength(1);
  });

  it("keeps live work and an unseen failure however old, and drops a cleared failure", () => {
    const ancient = COMMAND_CENTRE_RECENT_MS / 60_000 + 600;
    const failed = (patch: Partial<TeamSharedThread> = {}) => {
      const child = thread(childId, {
        status: "failed",
        updatedAt: at(ancient),
        activityRun: {
          runId: taskRun,
          status: "failed",
          model: { requested: "sonnet", executed: null },
          startedAt: at(ancient + 10),
          completedAt: at(ancient),
        },
        delegatedFrom: { environmentId: matthewPc, threadId: masterId, title: "Master" },
        ...patch,
      });
      const failedTask = {
        ...task,
        status: "failed",
        completedAt: at(ancient),
        updatedAt: at(ancient),
      } as const;
      return team([thread(masterId, { team: masterMeta, tasks: [failedTask] })], [child]);
    };
    expect(listed(failed()).map((row) => row.status)).toEqual(["failed"]);
    expect(listed(failed({ lastVisitedAt: at(1) }))).toEqual([]);
  });

  describe("a failed task whose chat cannot be cleared", () => {
    const failedAt = at(30);
    const failedTask = {
      ...task,
      status: "failed",
      completedAt: failedAt,
      updatedAt: failedAt,
    } as const;
    const build = (
      patch: Partial<TeamDelegatedTask>,
      machines: Parameters<typeof buildCommandCentreActivity>[1],
      dismissed = {},
    ) =>
      buildCommandCentreActivity(
        team([thread(masterId, { team: masterMeta, tasks: [{ ...failedTask, ...patch }] })]),
        machines,
        now,
        dismissed,
      );
    const taskRows = (result: ReturnType<typeof build>) =>
      result.rows.filter((row) => row.kind === "task");

    it("reads a failure as a stop when its chat is gone from a PC that is online", () => {
      const result = build({}, [matthewMachine, georgeMachine]);
      expect(result.attention).toEqual([]);
      expect(taskRows(result)).toMatchObject([{ status: "stopped", failedAt: null }]);
    });

    it("keeps the failure while the chat's PC is offline, since the chat may just be out of reach", () => {
      const result = build({}, [matthewMachine, { ...georgeMachine, stale: true }]);
      expect(taskRows(result)).toMatchObject([{ status: "failed", failedAt: null }]);
    });

    it("lets a failed task with no chat at all be cleared from the Command centre", () => {
      const machines = [matthewMachine, georgeMachine];
      const [row] = taskRows(build({ child: null }, machines));
      expect(row).toMatchObject({ status: "failed", failedAt: null });
      const dismissed = { [row!.key]: now };
      expect(taskRows(build({ child: null }, machines, dismissed))).toEqual([]);
    });
  });
});

describe("Command centre delegated work", () => {
  it("shows work that is running or needs you, and keeps finished work apart", () => {
    const row = (status: string, patch: object = {}) =>
      ({ status, possiblyStalled: false, cleared: false, ...patch }) as never;
    const { shown, finished, working, needsYou } = splitMasterTasks([
      row("running"),
      row("waiting"),
      row("queued"),
      row("failed"),
      row("paused"),
      row("running", { possiblyStalled: true }),
      row("done"),
      row("stopped"),
      row("stopped", { cleared: true }),
    ]);
    expect(shown.map((entry) => entry.status)).toEqual([
      "running",
      "waiting",
      "queued",
      "failed",
      "paused",
      "running",
    ]);
    expect(finished.map((entry) => entry.status)).toEqual(["done", "stopped", "stopped"]);
    expect(working).toBe(4);
    expect(needsYou).toBe(2);
  });
});
