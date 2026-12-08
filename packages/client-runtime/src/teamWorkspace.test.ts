import {
  EnvironmentId,
  ProjectId,
  type TeamBoardPost,
  type TeamPerson,
  type TeamSharedThread,
  type TeamThreadMeta,
  type TeamWorkspaceProfile,
  ThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  buildTeamWorkspace,
  findTeamNode,
  mergeTeamBoards,
  teamAncestry,
  teamAssignedTo,
  teamThreadAccess,
  teamThreadKey,
  type TeamListing,
} from "./teamWorkspace.ts";

const pcA = EnvironmentId.make("env-a");
const pcB = EnvironmentId.make("env-b");
const project = ProjectId.make("aero");
const matthew: TeamPerson = { id: "matthew", name: "Matthew" };
const george: TeamPerson = { id: "george", name: "George" };
const t = (minute: number) => DateTime.makeUnsafe(Date.UTC(2026, 11, 1, 0, minute));

const meta = (patch: Partial<TeamThreadMeta>): TeamThreadMeta => ({
  owner: null,
  master: false,
  masterOrder: null,
  shared: false,
  assignee: null,
  associatedParent: null,
  updatedAt: t(0),
  ...patch,
});

const thread = (
  id: string,
  title: string,
  options: {
    readonly minute?: number;
    readonly parent?: string;
    readonly delegatedFrom?: { readonly environmentId: EnvironmentId; readonly threadId: string };
    readonly team?: Partial<TeamThreadMeta>;
    readonly providerNative?: boolean;
  } = {},
): TeamSharedThread => ({
  threadId: ThreadId.make(id),
  projectId: project,
  title,
  createdAt: t(options.minute ?? 0),
  updatedAt: t(options.minute ?? 0),
  archived: false,
  status: "idle",
  awaitingInput: false,
  lineage: {
    parentThreadId: options.parent ? ThreadId.make(options.parent) : null,
    relationshipToParent: options.parent ? "subagent" : null,
    rootThreadId: ThreadId.make(options.parent ?? id),
  },
  ...(options.delegatedFrom
    ? {
        delegatedFrom: {
          environmentId: options.delegatedFrom.environmentId,
          threadId: ThreadId.make(options.delegatedFrom.threadId),
          title: "Aero Open master",
        },
      }
    : {}),
  providerNative: options.providerNative ?? false,
  visibility: options.team ? "shared" : "delegated",
  team: options.team ? meta(options.team) : null,
});

const profile = (operator: TeamPerson, machineLabel: string): TeamWorkspaceProfile => ({
  teamId: "aero-open",
  teamName: "Aero Open",
  operator,
  machineLabel,
  projectId: project,
  updatedAt: t(0),
});

// Matthew's master runs on his PC and delegates to George's PC, which delegates again there.
// George has a master of his own with the same title, and the task on his PC is not his.
const listings: ReadonlyArray<TeamListing> = [
  {
    environmentId: pcA,
    machineLabel: "Matthew's PC",
    profile: profile(matthew, "Matthew's PC"),
    threads: [
      thread("m-master", "Aero Open master", {
        team: { owner: matthew, master: true, shared: true, masterOrder: 1 },
      }),
      thread("m-notes", "Release notes", { minute: 3, team: { owner: matthew, shared: true } }),
    ],
  },
  {
    environmentId: pcB,
    machineLabel: "George's PC",
    profile: profile(george, "George's PC"),
    threads: [
      thread("g-master", "Aero Open master", {
        team: { owner: george, master: true, shared: true, masterOrder: 1 },
      }),
      thread("b-task", "Test doubles matchmaking", {
        minute: 1,
        delegatedFrom: { environmentId: pcA, threadId: "m-master" },
      }),
      thread("b-bug", "Reproduce tie-break bug", {
        minute: 2,
        parent: "b-task",
        team: { assignee: george },
      }),
      thread("b-native", "Explore subagent", { minute: 4, parent: "b-bug", providerNative: true }),
    ],
  },
];

describe("buildTeamWorkspace", () => {
  it("keeps same-titled masters apart, in their owners' sections on their own machines", () => {
    const model = buildTeamWorkspace({ listings, me: matthew });
    expect(model.people.map((section) => [section.person.name, section.isMe])).toEqual([
      ["Matthew", true],
      ["George", false],
    ]);
    const [mine, theirs] = model.people;
    expect(mine!.masters.map((node) => node.ref)).toEqual([
      { environmentId: pcA, threadId: "m-master" },
    ]);
    expect(theirs!.masters.map((node) => node.ref)).toEqual([
      { environmentId: pcB, threadId: "g-master" },
    ]);
    expect(mine!.otherChats.map((node) => node.thread.title)).toEqual(["Release notes"]);
    // Work running on George's PC stays beneath Matthew's master, not in George's section.
    expect(theirs!.otherChats).toEqual([]);
    expect(mine!.masters[0]!.children.map((node) => node.machineLabel)).toEqual(["George's PC"]);
  });

  it("walks a nested cross-machine delegation back to its immediate parent and its master", () => {
    const model = buildTeamWorkspace({ listings, me: matthew });
    const key = teamThreadKey({ environmentId: pcB, threadId: ThreadId.make("b-bug") });
    const ancestry = teamAncestry(model, key)!;
    expect(ancestry.path.map((node) => node.thread.title)).toEqual([
      "Aero Open master",
      "Test doubles matchmaking",
      "Reproduce tie-break bug",
    ]);
    expect(ancestry.path[0]!.ref.environmentId).toBe(pcA);
    expect(ancestry.path[1]!.ref).toEqual({ environmentId: pcB, threadId: "b-task" });
    expect(ancestry.originPerson).toEqual(matthew);
    expect(ancestry.unreachableParent).toBeNull();
    // The assignment someone set is canonical: the secondary list holds the same node.
    expect(teamAssignedTo(model, george)).toEqual([model.byKey.get(key)]);
  });

  it("shows work whose parent machine is offline apart, with the title it recorded", () => {
    const offline = buildTeamWorkspace({ listings: [listings[1]!], me: matthew });
    expect(offline.detached).toHaveLength(1);
    expect(offline.detached[0]!.parent).toEqual({ environmentId: pcA, threadId: "m-master" });
    expect(offline.detached[0]!.recordedTitle).toBe("Aero Open master");
    const ancestry = teamAncestry(
      offline,
      teamThreadKey({ environmentId: pcB, threadId: ThreadId.make("b-bug") }),
    )!;
    expect(ancestry.master).toBeNull();
    expect(ancestry.originPerson).toBeNull();
    expect(ancestry.unreachableParent?.ref.threadId).toBe("m-master");
  });

  it("never guesses an owner from the machine a shared chat is on", () => {
    const model = buildTeamWorkspace({
      listings: [
        { ...listings[1]!, threads: [thread("loose", "Loose chat", { team: { shared: true } })] },
      ],
      me: matthew,
    });
    expect(model.unowned.map((node) => node.thread.title)).toEqual(["Loose chat"]);
    expect(model.people.flatMap((section) => section.otherChats)).toEqual([]);
  });

  it("finds threads only by environment and id", () => {
    const model = buildTeamWorkspace({ listings, me: matthew });
    expect(
      findTeamNode(model, { environmentId: pcA, threadId: ThreadId.make("g-master") }),
    ).toBeNull();
  });
});

describe("teamThreadAccess", () => {
  const parent = {
    ref: { environmentId: pcB, threadId: ThreadId.make("b-bug") },
    source: "subagent" as const,
    recordedTitle: null,
  };
  it.each([
    [{ connection: "connected", canOperate: true }, "reply"],
    [{ connection: "connected", canOperate: false }, "watch"],
    [{ connection: "offline", canOperate: true }, "connect"],
  ] as const)("%o can %s", (state, kind) => {
    expect(
      teamThreadAccess({ thread: { providerNative: false, archived: false }, parent, ...state })
        .kind,
    ).toBe(kind);
  });
  it("sends a provider's own subagent to its parent chat", () => {
    expect(
      teamThreadAccess({
        thread: { providerNative: true, archived: false },
        parent,
        connection: "connected",
        canOperate: true,
      }),
    ).toEqual({ kind: "provider-subagent", parent });
  });
});

describe("mergeTeamBoards", () => {
  const post = (
    id: string,
    minute: number,
    resolvedAt: number | null,
    author = matthew,
  ): TeamBoardPost => ({
    id,
    teamId: "aero-open",
    author,
    authorEnvironmentId: author === matthew ? pcA : pcB,
    createdAt: t(minute),
    body: id,
    pin: null,
    resolved: resolvedAt === null ? null : { by: george, at: t(resolvedAt) },
    stateAt: t(resolvedAt ?? minute),
  });

  it("shows each post once, with its latest state, and says which machine is behind", () => {
    const merged = mergeTeamBoards([
      { environmentId: pcA, posts: [post("a", 1, null), post("b", 1, null, george)] },
      { environmentId: pcB, posts: [post("b", 1, 5, george), post("c", 2, null, george)] },
    ]);
    expect(merged.posts.map((entry) => [entry.id, entry.resolved !== null])).toEqual([
      ["c", false],
      ["a", false],
      ["b", true],
    ]);
    expect(merged.behind.get(pcA)?.map((entry) => entry.id)).toEqual(["b", "c"]);
    expect(merged.behind.get(pcB)?.map((entry) => entry.id)).toEqual(["a"]);
  });
});
