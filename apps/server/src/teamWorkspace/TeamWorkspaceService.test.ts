import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  EnvironmentId,
  type OrchestrationV2AppThread,
  type OrchestrationV2ThreadShell,
  ProjectId,
  ProviderDriverKind,
  TEAM_WORKSPACE_WS_METHODS,
  type TeamBoardPost,
  ThreadId,
  UsageLimitSourceId,
  WsTeamWorkspaceGetUsageSummaryRpc,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as RpcGroup from "effect/rpc/RpcGroup";
import * as RpcTest from "effect/rpc/RpcTest";
import * as TestClock from "effect/testing/TestClock";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as TeamWorkspaceService from "./TeamWorkspaceService.ts";
import { getTeamUsageSummary } from "./TeamWorkspaceUsage.ts";

const here = EnvironmentId.make("env-pc-a");
const elsewhere = EnvironmentId.make("env-pc-b");
const aero = ProjectId.make("project-aero");
const other = ProjectId.make("project-other");
const at = DateTime.makeUnsafe("2026-12-01T00:00:00.000Z");

type Fixture = {
  readonly id: string;
  readonly title: string;
  readonly projectId?: ProjectId;
  readonly parent?: string;
  readonly relationship?: "fork" | "subagent";
  readonly archived?: boolean;
  readonly delegatedFrom?: { readonly environmentId: EnvironmentId; readonly threadId: string };
};

const shellOf = (fixture: Fixture) =>
  ({
    id: ThreadId.make(fixture.id),
    projectId: fixture.projectId ?? aero,
    title: fixture.title,
    createdAt: at,
    updatedAt: at,
    archivedAt: fixture.archived === true ? at : null,
    deletedAt: null,
    status: "idle",
    pendingRuntimeRequest: null,
    createdBy: "user",
    creationSource: "web",
    lineage: {
      parentThreadId: fixture.parent === undefined ? null : ThreadId.make(fixture.parent),
      relationshipToParent:
        fixture.parent === undefined ? null : (fixture.relationship ?? "subagent"),
      rootThreadId: ThreadId.make(fixture.parent ?? fixture.id),
    },
    ...(fixture.delegatedFrom === undefined
      ? {}
      : {
          delegatedFrom: {
            environmentId: fixture.delegatedFrom.environmentId,
            threadId: ThreadId.make(fixture.delegatedFrom.threadId),
            title: "sender",
          },
        }),
  }) as unknown as OrchestrationV2ThreadShell & OrchestrationV2AppThread;

const projectionLayer = (fixtures: ReadonlyArray<Fixture>) => {
  const shells = fixtures.map(shellOf);
  const byId = new Map(shells.map((shell) => [shell.id, shell]));
  return Layer.mock(ProjectionStore.ProjectionStoreV2)({
    listActiveThreads: (projectId) =>
      Effect.succeed(
        shells.filter(
          (shell) =>
            shell.archivedAt === null && (projectId === undefined || shell.projectId === projectId),
        ),
      ),
    listLiveNestedThreads: () =>
      Effect.succeed(
        shells.flatMap((shell) =>
          shell.lineage.parentThreadId === null
            ? []
            : [{ threadId: shell.id, parentThreadId: shell.lineage.parentThreadId }],
        ),
      ),
    getThreadShell: (threadId) => Effect.succeed(byId.get(threadId) ?? null),
    findThread: (threadId) => Effect.succeed(byId.get(threadId) ?? null),
    listRecentAppOwnedTasks: () => Effect.succeed([]),
    listRecentActivityRuns: () => Effect.succeed([]),
  });
};

const environmentLayer = (environmentId: EnvironmentId) =>
  Layer.mock(ServerEnvironment.ServerEnvironment)({
    getEnvironmentId: Effect.succeed(environmentId),
  });

const serviceLayer = <ROut, E, R>(
  fixtures: ReadonlyArray<Fixture>,
  database: Layer.Layer<ROut, E, R>,
  environmentId = here,
) =>
  // Fresh, so a nested machine never reuses the outer one's service through layer memoization.
  Layer.fresh(
    TeamWorkspaceService.layer.pipe(
      Layer.provide(projectionLayer(fixtures)),
      Layer.provide(environmentLayer(environmentId)),
      Layer.provide(Layer.fresh(database)),
    ),
  );

const person = (id: string, name: string) => ({ id, name });
const matthew = person("matthew", "Matthew");
const george = person("george", "George");

const setUp = (operator = matthew, machineLabel = "Matthew's PC") =>
  Effect.gen(function* () {
    const team = yield* TeamWorkspaceService.TeamWorkspaceService;
    yield* team.setProfile({
      teamId: "aero-open",
      teamName: "Aero Open",
      operator,
      machineLabel,
      projectId: aero,
    });
    return team;
  });

const fixtures: ReadonlyArray<Fixture> = [
  { id: "master", title: "Aero Open master" },
  { id: "child", title: "Test doubles matchmaking", parent: "master" },
  { id: "grandchild", title: "Reproduce tie-break bug", parent: "child" },
  { id: "twin", title: "Aero Open master" },
  { id: "fork", title: "Aero Open master", parent: "master", relationship: "fork" },
  {
    id: "incoming",
    title: "Delegated from B",
    delegatedFrom: { environmentId: elsewhere, threadId: "b-master" },
  },
  { id: "elsewhere-project", title: "Aero Open master", projectId: other },
];

it.layer(NodeServices.layer)("TeamWorkspaceService", (it) => {
  it.effect("serves redacted cached usage for the configured team through the read RPC", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(DateTime.toEpochMillis(at));
      const team = yield* setUp();
      const rpcs = RpcGroup.make(WsTeamWorkspaceGetUsageSummaryRpc);
      const checkedAt = DateTime.formatIso(at);
      const resetsAt = "2026-12-01T05:00:00.000Z";
      const client = yield* RpcTest.makeClient(rpcs).pipe(
        Effect.provide(
          rpcs.toLayer({
            [TEAM_WORKSPACE_WS_METHODS.getUsageSummary]: ({ teamId }) =>
              getTeamUsageSummary(
                team,
                { getProviders: Effect.succeed([]) },
                {
                  current: Effect.succeed([
                    {
                      id: UsageLimitSourceId.make("fixture-source"),
                      kind: "cliproxy",
                      label: "Private workspace",
                      endpoint: "https://private.example",
                      checkedAt,
                      accounts: [
                        {
                          id: "private-account",
                          email: "private@example.test",
                          workspaceId: "private-workspace",
                          driver: ProviderDriverKind.make("codex"),
                          usageLimits: {
                            checkedAt,
                            credentialFingerprint: "private-fingerprint",
                            windows: [
                              {
                                id: "session",
                                label: "Private session",
                                kind: "session",
                                usedPercent: 61.5,
                                resetsAt,
                              },
                              {
                                id: "week",
                                label: "Private week",
                                kind: "weekly",
                                usedPercent: 39,
                              },
                              {
                                id: "short",
                                label: "Short limit",
                                kind: "session",
                                windowDurationMins: 60,
                                usedPercent: 100,
                              },
                            ],
                          },
                        },
                      ],
                    },
                  ]),
                },
                teamId,
              ),
          }),
        ),
      );
      const result = yield* client[TEAM_WORKSPACE_WS_METHODS.getUsageSummary]({
        teamId: "aero-open",
      });
      assert.deepStrictEqual(result, {
        providers: [
          {
            driver: ProviderDriverKind.make("codex"),
            session: { usedPercent: 61.5, resetsAt, checkedAt, stale: false },
            weekly: { usedPercent: 39, checkedAt, stale: false },
          },
        ],
      });
      const denied = yield* Effect.result(
        client[TEAM_WORKSPACE_WS_METHODS.getUsageSummary]({ teamId: "other-team" }),
      );
      assert.strictEqual(denied._tag, "Failure");
    }).pipe(Effect.provide(serviceLayer([], SqlitePersistence.layerMemory))),
  );

  it.effect("lists only shared chats, their delegated work and work delegated here", () =>
    Effect.gen(function* () {
      const team = yield* TeamWorkspaceService.TeamWorkspaceService;
      const before = yield* team.listShared();
      assert.deepStrictEqual(before.threads, []);

      yield* setUp();
      yield* team.updateThread({ threadId: ThreadId.make("master"), master: true, owner: matthew });
      const listed = yield* team.listShared();
      const visibility = Object.fromEntries(
        listed.threads.map((thread) => [thread.threadId, thread.visibility]),
      );
      // The unshared chat with the same title, the fork and the other project's chat stay out.
      assert.deepStrictEqual(visibility, {
        master: "shared",
        child: "delegated",
        grandchild: "delegated",
        incoming: "delegated",
      });
      const master = listed.threads.find((thread) => thread.threadId === "master");
      assert.deepStrictEqual(master?.team?.owner, matthew);
      assert.isTrue(master?.team?.shared);
      assert.isUndefined(listed.observedAt);

      const activity = yield* team.listShared(true);
      assert.isDefined(activity.observedAt);
      assert.deepStrictEqual(
        activity.threads.map((thread) => thread.threadId),
        listed.threads.map((thread) => thread.threadId),
      );
    }).pipe(Effect.provide(serviceLayer(fixtures, SqlitePersistence.layerMemory))),
  );

  it.effect("keeps an archived subagent of a listed chat listed, as archived", () =>
    Effect.gen(function* () {
      const team = yield* setUp();
      yield* team.updateThread({ threadId: ThreadId.make("master"), master: true, owner: matthew });
      const listed = yield* team.listShared();
      const byId = Object.fromEntries(listed.threads.map((thread) => [thread.threadId, thread]));
      assert.deepStrictEqual(Object.keys(byId).toSorted(), [
        "live-child",
        "master",
        "old-child",
        "old-grandchild",
      ]);
      assert.isTrue(byId["old-child"]?.archived);
      assert.isTrue(byId["old-grandchild"]?.archived);
      assert.isFalse(byId["live-child"]?.archived);
      assert.strictEqual(byId["old-child"]?.visibility, "delegated");
      // An archived side chat and an archived child of an unlisted chat stay out.
    }).pipe(
      Effect.provide(
        serviceLayer(
          [
            { id: "master", title: "Aero Open master" },
            { id: "live-child", title: "Live", parent: "master" },
            { id: "old-child", title: "Finished job", parent: "master", archived: true },
            { id: "old-grandchild", title: "Its helper", parent: "old-child", archived: true },
            {
              id: "old-side",
              title: "Side chat",
              parent: "master",
              relationship: "fork",
              archived: true,
            },
            { id: "unlisted", title: "Not shared" },
            { id: "unlisted-old", title: "Old", parent: "unlisted", archived: true },
          ],
          SqlitePersistence.layerMemory,
        ),
      ),
    ),
  );

  it.effect("refuses an association for a chat that already records its parent", () =>
    Effect.gen(function* () {
      const team = yield* setUp();
      const refused = yield* Effect.flip(
        team.updateThread({
          threadId: ThreadId.make("child"),
          associatedParent: { environmentId: here, threadId: ThreadId.make("twin") },
        }),
      );
      assert.strictEqual(refused.reason, "has_delegation_record");
      const outside = yield* Effect.flip(
        team.updateThread({ threadId: ThreadId.make("elsewhere-project"), shared: true }),
      );
      assert.strictEqual(outside.reason, "outside_project");
    }).pipe(Effect.provide(serviceLayer(fixtures, SqlitePersistence.layerMemory))),
  );

  it.effect("keeps designations, associations and posts across a restart", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "team-workspace-" });
      const database = SqlitePersistence.layerFromPath(path.join(directory, "statev2.sqlite"));
      const legacy: ReadonlyArray<Fixture> = [...fixtures, { id: "legacy", title: "Old task" }];

      yield* Effect.gen(function* () {
        const team = yield* setUp();
        yield* team.updateThread({
          threadId: ThreadId.make("master"),
          master: true,
          owner: matthew,
        });
        yield* team.updateThread({
          threadId: ThreadId.make("legacy"),
          associatedParent: { environmentId: here, threadId: ThreadId.make("grandchild") },
        });
        yield* team.createPost({ id: "post-1", body: "Tie-break repro is on B", pin: null });
      }).pipe(Effect.provide(serviceLayer(legacy, database)));

      const after = yield* Effect.gen(function* () {
        const team = yield* TeamWorkspaceService.TeamWorkspaceService;
        return { shared: yield* team.listShared(), posts: yield* team.listPosts() };
      }).pipe(Effect.provide(serviceLayer(legacy, database)));

      const legacyRow = after.shared.threads.find((thread) => thread.threadId === "legacy");
      assert.strictEqual(legacyRow?.visibility, "delegated");
      assert.deepStrictEqual(legacyRow?.team?.associatedParent, {
        environmentId: here,
        threadId: ThreadId.make("grandchild"),
      });
      assert.deepStrictEqual(
        after.posts.posts.map((post) => post.id),
        ["post-1"],
      );
    }),
  );

  it.effect("merges simultaneous posts from two machines once, and the later resolve wins", () =>
    Effect.gen(function* () {
      const fromB = yield* Effect.gen(function* () {
        const team = yield* setUp(george, "George's PC");
        return yield* team.createPost({ id: "post-b", body: "Board from B", pin: null });
        // Machine B has a database of its own.
      }).pipe(Effect.provide(serviceLayer([], SqlitePersistence.layerMemory, elsewhere)));

      const team = yield* setUp();
      const fromA = yield* team.createPost({ id: "post-a", body: "Board from A", pin: null });
      // A retry after a dropped connection sends the same id again.
      const retried = yield* team.createPost({ id: "post-a", body: "Board from A", pin: null });
      assert.deepStrictEqual(retried, fromA);

      assert.deepStrictEqual(yield* team.mergePosts([fromB, fromB]), { changed: 1 });
      assert.deepStrictEqual(yield* team.mergePosts([fromB]), { changed: 0 });

      yield* TestClock.adjust("1 minute");
      const resolvedHere = yield* team.setPostResolved({ id: "post-b", resolved: true });
      // An older copy from B, still unresolved, does not undo the resolve.
      assert.deepStrictEqual(yield* team.mergePosts([fromB]), { changed: 0 });
      const reopenedOnB: TeamBoardPost = {
        ...fromB,
        resolved: null,
        stateAt: DateTime.add(resolvedHere.stateAt, { minutes: 1 }),
      };
      assert.deepStrictEqual(yield* team.mergePosts([reopenedOnB]), { changed: 1 });

      const posts = (yield* team.listPosts()).posts;
      assert.deepStrictEqual(
        posts.map((post) => [post.id, post.author.name, post.resolved === null]),
        [
          ["post-b", "George", true],
          ["post-a", "Matthew", true],
        ],
      );
    }).pipe(Effect.provide(serviceLayer([], SqlitePersistence.layerMemory))),
  );
});
