import { buildTeamWorkspace } from "@t3tools/client-runtime/team-workspace";
import {
  EnvironmentId,
  NodeId,
  ProjectId,
  ThreadId,
  type TeamDelegatedTask,
  type TeamSharedThread,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";

import { buildCommandCentreActivity } from "./commandCentreActivity";

const now = Date.parse("2026-12-09T05:00:00Z");
const at = (minutes: number) => DateTime.makeUnsafe(now - minutes * 60_000);
const environmentId = EnvironmentId.make("pc");
const machine = { environmentId, label: "PC", state: "connected", stale: false } as const;
const masterId = ThreadId.make("master");
const childId = ThreadId.make("child");

function thread(threadId: ThreadId, patch: Partial<TeamSharedThread> = {}): TeamSharedThread {
  return {
    threadId,
    projectId: ProjectId.make("aero"),
    title: threadId,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
    createdAt: at(90),
    updatedAt: at(20),
    archived: false,
    status: "idle",
    awaitingInput: false,
    providerNative: false,
    visibility: "shared",
    team: null,
    ...patch,
  };
}

const failedTask: TeamDelegatedTask = {
  id: NodeId.make("task"),
  title: "Finished job",
  child: { environmentId, threadId: childId },
  remoteLabel: null,
  model: { requested: "sonnet", executed: null },
  status: "failed",
  startedAt: at(40),
  completedAt: at(20),
  updatedAt: at(20),
};

const listedTasks = (child: Partial<TeamSharedThread>) =>
  buildCommandCentreActivity(
    buildTeamWorkspace({
      me: null,
      listings: [
        {
          environmentId,
          machineLabel: "PC",
          profile: null,
          threads: [
            thread(masterId, {
              tasks: [failedTask],
              team: {
                owner: null,
                assignee: null,
                shared: true,
                master: true,
                masterOrder: 0,
                associatedParent: null,
                updatedAt: at(20),
              },
            }),
            thread(childId, {
              status: "failed",
              visibility: "delegated",
              lineage: {
                parentThreadId: masterId,
                relationshipToParent: "subagent",
                rootThreadId: masterId,
              },
              ...child,
            }),
          ],
        },
      ],
    }),
    [machine],
    now,
  ).rows.filter((row) => row.kind === "task");

it("lists a failed task whose chat is open, and drops it once its chat is archived", () => {
  expect(listedTasks({})).toMatchObject([{ status: "failed" }]);
  expect(listedTasks({ archived: true })).toEqual([]);
});
