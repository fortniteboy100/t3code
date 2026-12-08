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
  COMMAND_CENTRE_STALL_THRESHOLD_MS,
} from "./commandCentreActivity";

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
    const rows = buildCommandCentreActivity(
      team([master, thread(childId)], [child]),
      [matthewMachine, georgeMachine],
      now,
    );
    expect(rows.attention).toHaveLength(1);
    expect(rows.attention[0]).toMatchObject({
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
    expect(rows.running).toMatchObject([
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
    expect(rows.attention.map((row) => [row.status, row.possiblyStalled])).toEqual([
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
