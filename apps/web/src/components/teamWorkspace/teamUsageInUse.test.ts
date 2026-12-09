import { buildTeamWorkspace, teamThreadKey } from "@t3tools/client-runtime/team-workspace";
import {
  EnvironmentId,
  NodeId,
  ProjectId,
  ProviderDriverKind,
  ThreadId,
  type TeamSharedThread,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { buildCommandCentreActivity, type CommandCentreActivityRow } from "./commandCentreActivity";
import {
  countUsageInUse,
  countUsageInUseByMaster,
  usageInUseKey,
  usageOwnerForRow,
} from "./teamUsageInUse";

const claude = ProviderDriverKind.make("claudeAgent");
const codex = ProviderDriverKind.make("codex");
const gemini = ProviderDriverKind.make("gemini");
const matthewPc = {
  label: "Matthew's PC",
  state: "connected",
  stale: false,
  operator: { id: "matthew", name: "Matthew" },
} as const;
const georgePc = {
  label: "George's PC",
  state: "connected",
  stale: false,
  operator: { id: "george", name: "George" },
} as const;

function row(
  patch: Partial<
    Pick<
      CommandCentreActivityRow,
      "kind" | "status" | "model" | "machine" | "lastSeen" | "delegatedOnly" | "masterKey"
    >
  > = {},
) {
  return {
    kind: "task",
    status: "running",
    model: { requested: null, executed: "claude-opus-4" },
    machine: "Matthew's PC",
    lastSeen: null,
    masterKey: null,
    ...patch,
  } satisfies Parameters<typeof countUsageInUse>[0][number];
}

describe("countUsageInUse", () => {
  it("counts per person and provider across both PCs", () => {
    const counts = countUsageInUse(
      [
        row(),
        row({ status: "queued" }),
        row({ model: { requested: "gpt-5-codex", executed: null } }),
        row({ machine: "George's PC", model: { requested: null, executed: "gpt-5-codex" } }),
        row({ machine: "George's PC", model: { requested: null, executed: "gemini-3-pro" } }),
        row({ machine: "George's PC", model: { requested: null, executed: "claude-sonnet-4" } }),
      ],
      [matthewPc, georgePc],
    );
    expect(Object.fromEntries(counts)).toEqual({
      [usageInUseKey("matthew", claude)]: 2,
      [usageInUseKey("matthew", codex)]: 1,
      [usageInUseKey("george", codex)]: 1,
      [usageInUseKey("george", gemini)]: 1,
      [usageInUseKey("george", claude)]: 1,
    });
  });

  it("does not count an offline or stale PC", () => {
    const offline = { ...georgePc, state: "offline" } as const;
    const stale = { ...georgePc, stale: true } as const;
    const rows = [row({ machine: "George's PC" })];
    expect(countUsageInUse(rows, [matthewPc, offline]).size).toBe(0);
    expect(countUsageInUse(rows, [matthewPc, stale]).size).toBe(0);
    expect(
      countUsageInUse(
        [row({ machine: "George's PC", lastSeen: DateTime.makeUnsafe(0) })],
        [georgePc],
      ).size,
    ).toBe(0);
  });

  it("does not count finished, failed, stopped or waiting tasks", () => {
    const statuses = ["done", "failed", "stopped", "waiting"] as const;
    expect(
      countUsageInUse(
        statuses.map((status) => row({ status })),
        [matthewPc],
      ).size,
    ).toBe(0);
  });

  it("counts a chat only while a turn is running", () => {
    const chats = [
      row({ kind: "master", status: "running" }),
      row({ kind: "master", status: "queued" }),
      row({ kind: "master", status: "waiting" }),
      row({ kind: "master", status: "running", delegatedOnly: true }),
    ];
    expect([...countUsageInUse(chats, [matthewPc]).values()]).toEqual([1]);
  });

  it("leaves out unknown models, unknown PCs and PCs without an owner", () => {
    const noOwner = { ...georgePc, operator: null };
    const rows = [
      row({ model: { requested: null, executed: "llama-4" } }),
      row({ model: { requested: null, executed: null } }),
      row({ machine: "Elsewhere" }),
      row({ machine: null }),
      row({ machine: "George's PC" }),
    ];
    expect(countUsageInUse(rows, [matthewPc, noOwner]).size).toBe(0);
  });

  it("does not guess when two PCs share a label with different owners", () => {
    const twin = { ...georgePc, label: matthewPc.label };
    expect(usageOwnerForRow(row(), [matthewPc, twin])).toBeNull();
    expect(usageOwnerForRow(row(), [matthewPc])).toEqual({
      personId: "matthew",
      personName: "Matthew",
      driver: claude,
    });
  });

  it("groups what each master's subtree spends, across PCs and nesting", () => {
    const m1 = "master-1";
    const m2 = "master-2";
    const rows = [
      row({ kind: "master", masterKey: m1, model: { requested: null, executed: "claude-opus-4" } }),
      // A task on George's PC, and a task of a task: both belong to the root master.
      row({ masterKey: m1, machine: "George's PC", model: { requested: null, executed: "gpt-5" } }),
      row({ masterKey: m1, machine: "George's PC", model: { requested: null, executed: "gpt-5" } }),
      row({ masterKey: m2, status: "queued" }),
      row({ masterKey: m2, status: "done" }),
      row({ masterKey: null }),
    ];
    const byMaster = countUsageInUseByMaster(rows, [matthewPc, georgePc]);
    expect(Object.fromEntries(byMaster.get(m1) ?? [])).toEqual({
      [usageInUseKey("matthew", claude)]: 1,
      [usageInUseKey("george", codex)]: 2,
    });
    expect(Object.fromEntries(byMaster.get(m2) ?? [])).toEqual({
      [usageInUseKey("matthew", claude)]: 1,
    });
    expect(byMaster.size).toBe(2);
    expect(countUsageInUse(rows, [matthewPc, georgePc]).size).toBe(2);
  });

  it("finds a master's subtree in real activity: a Codex task on another PC and a Claude one here", () => {
    const at = (minutes: number) =>
      DateTime.makeUnsafe(Date.parse("2026-12-09T05:00:00Z") - minutes * 60_000);
    const matthewEnv = EnvironmentId.make("matthew-pc");
    const georgeEnv = EnvironmentId.make("george-pc");
    const masterId = ThreadId.make("master");
    const remoteId = ThreadId.make("remote");
    const localId = ThreadId.make("local");
    const base = (threadId: ThreadId, patch: Partial<TeamSharedThread>): TeamSharedThread => ({
      threadId,
      projectId: ProjectId.make("aero"),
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
    });
    const meta = {
      owner: matthewPc.operator,
      master: true,
      masterOrder: 0,
      shared: true,
      assignee: null,
      associatedParent: null,
      updatedAt: at(10),
    };
    const task = (
      id: string,
      child: ThreadId,
      environmentId: EnvironmentId,
      model: string,
      label: string,
    ) => ({
      id: NodeId.make(id),
      title: id,
      child: { environmentId, threadId: child },
      remoteLabel: label,
      model: { requested: model, executed: null },
      status: "running" as const,
      startedAt: at(5),
      completedAt: null,
      updatedAt: at(2),
    });
    const master = base(masterId, {
      status: "idle",
      team: meta,
      tasks: [
        task("t-remote", remoteId, georgeEnv, "gpt-5-codex", georgePc.label),
        task("t-local", localId, matthewEnv, "claude-opus-4", matthewPc.label),
      ],
    });
    const machines = [
      { ...matthewPc, environmentId: matthewEnv },
      { ...georgePc, environmentId: georgeEnv },
    ];
    const model = buildTeamWorkspace({
      me: matthewPc.operator,
      listings: machines.map((machine, index) => ({
        ...machine,
        machineLabel: machine.label,
        profile: null,
        threads: index === 0 ? [master, base(localId, {})] : [base(remoteId, {})],
      })),
    });
    const { rows } = buildCommandCentreActivity(
      model,
      machines,
      Date.parse("2026-12-09T05:00:00Z"),
    );
    const counts = countUsageInUseByMaster(rows, machines).get(
      teamThreadKey({ environmentId: matthewEnv, threadId: masterId }),
    );
    expect(Object.fromEntries(counts ?? [])).toEqual({
      [usageInUseKey("george", codex)]: 1,
      [usageInUseKey("matthew", claude)]: 1,
    });
  });
});
