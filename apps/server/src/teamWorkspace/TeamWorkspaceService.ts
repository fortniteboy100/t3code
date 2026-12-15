import {
  isListedThreadLineage,
  isProviderNativeSubagentThread,
  orchestrationV2RunWorkStartedAt,
  type EnvironmentId,
  type OrchestrationV2ThreadShell,
  type TeamBoardPost,
  type TeamActivityRun,
  type TeamCandidateThread,
  type TeamPostPin,
  type TeamSharedThread,
  type TeamThreadMeta,
  type TeamThreadPatch,
  type TeamWorkspaceListSharedResult,
  type TeamWorkspaceProfile,
  type TeamWorkspaceProfileInput,
  type ThreadId,
  TeamBoardPost as TeamBoardPostSchema,
  TeamThreadMeta as TeamThreadMetaSchema,
  TeamWorkspaceError,
  TeamWorkspaceProfile as TeamWorkspaceProfileSchema,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";

const RECENT_ACTIVITY_DAYS = 7;
const TIMELINE_HOURS = 6;

export class TeamWorkspaceService extends Context.Service<
  TeamWorkspaceService,
  {
    readonly getProfile: () => Effect.Effect<
      { readonly environmentId: EnvironmentId; readonly profile: TeamWorkspaceProfile | null },
      TeamWorkspaceError
    >;
    readonly setProfile: (
      input: TeamWorkspaceProfileInput,
    ) => Effect.Effect<TeamWorkspaceProfile, TeamWorkspaceError>;
    readonly listShared: (
      includeActivity?: boolean,
    ) => Effect.Effect<TeamWorkspaceListSharedResult, TeamWorkspaceError>;
    readonly listCandidates: () => Effect.Effect<
      { readonly threads: ReadonlyArray<TeamCandidateThread> },
      TeamWorkspaceError
    >;
    readonly updateThread: (
      patch: TeamThreadPatch,
    ) => Effect.Effect<TeamThreadMeta, TeamWorkspaceError>;
    readonly listPosts: () => Effect.Effect<
      { readonly environmentId: EnvironmentId; readonly posts: ReadonlyArray<TeamBoardPost> },
      TeamWorkspaceError
    >;
    readonly createPost: (input: {
      readonly id: string;
      readonly body: string;
      readonly pin: TeamPostPin | null;
    }) => Effect.Effect<TeamBoardPost, TeamWorkspaceError>;
    readonly setPostResolved: (input: {
      readonly id: string;
      readonly resolved: boolean;
    }) => Effect.Effect<TeamBoardPost, TeamWorkspaceError>;
    readonly mergePosts: (
      posts: ReadonlyArray<TeamBoardPost>,
    ) => Effect.Effect<{ readonly changed: number }, TeamWorkspaceError>;
  }
>()("t3/teamWorkspace/TeamWorkspaceService") {}

const fail = (reason: TeamWorkspaceError["reason"], message: string) =>
  Effect.fail(new TeamWorkspaceError({ reason, message }));

const storage = (message: string) => (cause: unknown) =>
  new TeamWorkspaceError({
    reason: "storage",
    message: `${message}${cause instanceof Error ? `: ${cause.message}` : ""}`,
  });

const ProfileJson = Schema.fromJsonString(Schema.toCodecJson(TeamWorkspaceProfileSchema));
const MetaJson = Schema.fromJsonString(Schema.toCodecJson(TeamThreadMetaSchema));
const PostJson = Schema.fromJsonString(Schema.toCodecJson(TeamBoardPostSchema));
const decodeProfile = Schema.decodeUnknownEffect(ProfileJson);
const encodeProfile = Schema.encodeEffect(ProfileJson);
const decodeMeta = Schema.decodeUnknownEffect(MetaJson);
const encodeMeta = Schema.encodeEffect(MetaJson);
const decodePost = Schema.decodeUnknownEffect(PostJson);
const encodePost = Schema.encodeEffect(PostJson);

/**
 * The tables are created here rather than by a numbered migration: this is a fork's feature, and
 * a migration id would collide with the next upstream one. Upstream builds ignore these tables.
 */
const ensureTables = (sql: SqlClient.SqlClient) =>
  Effect.all(
    [
      sql`CREATE TABLE IF NOT EXISTS team_workspace_profile (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        profile_json TEXT NOT NULL
      )`,
      sql`CREATE TABLE IF NOT EXISTS team_workspace_threads (
        thread_id TEXT PRIMARY KEY,
        meta_json TEXT NOT NULL
      )`,
      sql`CREATE TABLE IF NOT EXISTS team_workspace_posts (
        post_id TEXT PRIMARY KEY,
        team_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        post_json TEXT NOT NULL
      )`,
      sql`CREATE INDEX IF NOT EXISTS team_workspace_posts_team_created
        ON team_workspace_posts (team_id, created_at)`,
    ],
    { discard: true },
  );

/** Masters are always shared: designating one is choosing to show it to the team. */
function applyThreadPatch(
  current: TeamThreadMeta | null,
  patch: TeamThreadPatch,
  input: { readonly now: DateTime.Utc; readonly nextMasterOrder: number },
): TeamThreadMeta {
  const base: TeamThreadMeta = current ?? {
    owner: null,
    master: false,
    masterOrder: null,
    shared: false,
    assignee: null,
    associatedParent: null,
    updatedAt: input.now,
  };
  const master = patch.master ?? (patch.shared === false ? false : base.master);
  const shared = master || (patch.shared ?? base.shared);
  return {
    owner: patch.owner === undefined ? base.owner : patch.owner,
    master,
    masterOrder: master ? (base.master ? base.masterOrder : input.nextMasterOrder) : null,
    shared,
    assignee: patch.assignee === undefined ? base.assignee : patch.assignee,
    associatedParent:
      patch.associatedParent === undefined ? base.associatedParent : patch.associatedParent,
    updatedAt: input.now,
  };
}

/** The resolved state another machine recorded replaces ours only when it is newer. */
function mergeIncomingPost(
  existing: TeamBoardPost | null,
  incoming: TeamBoardPost,
): TeamBoardPost | null {
  if (existing === null) return incoming;
  if (!DateTime.isGreaterThan(incoming.stateAt, existing.stateAt)) return null;
  return { ...existing, resolved: incoming.resolved, stateAt: incoming.stateAt };
}

type ListedEntry = {
  readonly id: ThreadId;
  readonly lineage: OrchestrationV2ThreadShell["lineage"];
  readonly delegatedFrom?: OrchestrationV2ThreadShell["delegatedFrom"];
};

/**
 * What a viewer may discover here: shared threads and masters, work delegated beneath them, and
 * work another environment delegated into this one. Everything else stays out, however it is
 * named. Forks are not delegation and stay out unless shared themselves.
 */
function selectVisibleThreads(input: {
  readonly entries: ReadonlyArray<ListedEntry>;
  readonly meta: ReadonlyMap<ThreadId, TeamThreadMeta>;
  readonly environmentId: EnvironmentId;
}): Map<ThreadId, "shared" | "delegated"> {
  const children = new Map<ThreadId, ThreadId[]>();
  const add = (parent: ThreadId, child: ThreadId) => {
    const list = children.get(parent);
    if (list === undefined) children.set(parent, [child]);
    else list.push(child);
  };
  for (const entry of input.entries) {
    if (entry.lineage.relationshipToParent === "subagent" && entry.lineage.parentThreadId) {
      add(entry.lineage.parentThreadId, entry.id);
    }
    const associated = input.meta.get(entry.id)?.associatedParent;
    if (associated && associated.environmentId === input.environmentId) {
      add(associated.threadId, entry.id);
    }
  }
  const visible = new Map<ThreadId, "shared" | "delegated">();
  const queue: ThreadId[] = [];
  for (const entry of input.entries) {
    const meta = input.meta.get(entry.id);
    if (meta?.shared === true) {
      visible.set(entry.id, "shared");
      queue.push(entry.id);
    } else if (
      entry.delegatedFrom != null ||
      (meta?.associatedParent != null &&
        meta.associatedParent.environmentId !== input.environmentId)
    ) {
      visible.set(entry.id, "delegated");
      queue.push(entry.id);
    }
  }
  while (queue.length > 0) {
    const parent = queue.shift()!;
    for (const child of children.get(parent) ?? []) {
      if (visible.has(child)) continue;
      visible.set(child, "delegated");
      queue.push(child);
    }
  }
  return visible;
}

export const layer = Layer.effect(
  TeamWorkspaceService,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const projections = yield* ProjectionStore.ProjectionStoreV2;
    const environmentId = yield* ServerEnvironment.ServerEnvironment.pipe(
      Effect.flatMap((environment) => environment.getEnvironmentId),
    );
    yield* ensureTables(sql).pipe(Effect.mapError(storage("Could not create team tables")));

    const readProfile = Effect.fn("TeamWorkspaceService.readProfile")(function* () {
      const rows = yield* sql<{ profile_json: string }>`
        SELECT profile_json FROM team_workspace_profile WHERE id = 1
      `;
      const row = rows[0];
      return row === undefined ? null : yield* decodeProfile(row.profile_json);
    });

    const readAllMeta = Effect.fn("TeamWorkspaceService.readAllMeta")(function* () {
      const rows = yield* sql<{ thread_id: string; meta_json: string }>`
        SELECT thread_id, meta_json FROM team_workspace_threads
      `;
      const meta = new Map<ThreadId, TeamThreadMeta>();
      for (const row of rows) {
        const decoded = yield* Effect.result(decodeMeta(row.meta_json));
        if (decoded._tag === "Success") meta.set(row.thread_id as ThreadId, decoded.success);
        else
          yield* Effect.logWarning("Skipping undecodable team thread row", { id: row.thread_id });
      }
      return meta;
    });

    const requireProject = Effect.fn("TeamWorkspaceService.requireProject")(function* () {
      const profile = yield* readProfile().pipe(Effect.mapError(storage("Could not read profile")));
      if (profile === null || profile.projectId === null) {
        return yield* fail(
          "not_configured",
          "Team workspace is not set up on this machine yet: choose the project in setup.",
        );
      }
      return { profile, projectId: profile.projectId };
    });

    const toSharedThread = (
      shell: OrchestrationV2ThreadShell,
      visibility: "shared" | "delegated",
      meta: TeamThreadMeta | undefined,
    ): TeamSharedThread => ({
      threadId: shell.id,
      projectId: shell.projectId,
      title: shell.title,
      createdAt: shell.createdAt,
      updatedAt: shell.updatedAt,
      archived: shell.archivedAt !== null,
      status: shell.status,
      awaitingInput: shell.pendingRuntimeRequest !== null,
      ...(shell.status === "failed"
        ? {
            lastErrorClass: shell.lastErrorClass ?? null,
            lastErrorCode: shell.lastErrorCode ?? null,
            ...(shell.latestRunStopRequested === undefined
              ? {}
              : { latestRunStopRequested: shell.latestRunStopRequested }),
          }
        : {}),
      ...(shell.lastVisitedAt === undefined ? {} : { lastVisitedAt: shell.lastVisitedAt }),
      ...(shell.delegatedWork === undefined ? {} : { delegatedWork: shell.delegatedWork }),
      lineage: shell.lineage,
      ...(shell.delegatedFrom == null ? {} : { delegatedFrom: shell.delegatedFrom }),
      providerNative: isProviderNativeSubagentThread(shell),
      visibility,
      team: meta ?? null,
    });

    const readActivityRun = Effect.fn("TeamWorkspaceService.readActivityRun")(function* (
      shell: OrchestrationV2ThreadShell,
    ) {
      const runId = shell.activeRunId ?? shell.latestRunId;
      const status = shell.activityRunStatus ?? shell.status;
      const fallback: TeamActivityRun = {
        ...(runId == null ? {} : { runId }),
        status,
        model: { requested: shell.modelSelection?.model ?? null, executed: null },
        startedAt:
          shell.activityRunStartedAt ??
          shell.latestRunStartedAt ??
          shell.latestRunRequestedAt ??
          shell.createdAt,
        completedAt: shell.latestRunCompletedAt ?? null,
      };
      if (runId == null) return fallback;
      const { runs } = yield* projections.getThreadRecords(shell.id, ["runs"], {
        runIds: [runId],
      });
      const run = runs[0];
      if (run === undefined) return fallback;
      const providerRecords =
        run.rootNodeId === null
          ? null
          : yield* projections.getRunProviderRecords(shell.id, run.id, run.rootNodeId);
      return {
        runId,
        ...(run.delegatedTaskId === undefined ? {} : { delegatedTaskId: run.delegatedTaskId }),
        status,
        model: {
          requested: run.modelSelection.model,
          executed:
            providerRecords?.providerTurns.findLast((turn) => turn.model !== undefined)?.model ??
            null,
        },
        startedAt: orchestrationV2RunWorkStartedAt(run),
        completedAt: run.completedAt,
      } satisfies TeamActivityRun;
    });

    const listShared = Effect.fn("TeamWorkspaceService.listShared")(function* (
      includeActivity = false,
    ) {
      const profile = yield* readProfile().pipe(Effect.mapError(storage("Could not read profile")));
      if (profile === null || profile.projectId === null) {
        return { environmentId, profile, threads: [] };
      }
      const observedAt = includeActivity ? yield* DateTime.now : undefined;
      const since = observedAt && DateTime.subtract(observedAt, { days: RECENT_ACTIVITY_DAYS });
      const timelineStart = observedAt && DateTime.subtract(observedAt, { hours: TIMELINE_HOURS });
      const projectId = profile.projectId;
      const meta = yield* readAllMeta().pipe(Effect.mapError(storage("Could not read threads")));
      const entries = yield* projections
        .listActiveThreads(projectId)
        .pipe(Effect.mapError(storage("Could not list threads")));
      const visible = selectVisibleThreads({ entries, meta, environmentId });
      // Archived masters and shared threads are not active, but stay listed as archived.
      for (const [threadId, row] of meta) {
        if (row.shared && !visible.has(threadId)) visible.set(threadId, "shared");
      }
      // Archived subagents of listed threads stay listed as archived, so finished work is not lost.
      const archivedSubagents = new Set<ThreadId>();
      const activeIds = new Set(entries.map((entry) => entry.id));
      for (const rootId of visible.keys()) {
        if (archivedSubagents.has(rootId)) continue;
        if (entries.find((entry) => entry.id === rootId)?.lineage.parentThreadId != null) continue;
        const nested = yield* projections
          .listLiveNestedThreads(rootId)
          .pipe(Effect.mapError(storage("Could not list nested threads")));
        for (let grew = true; grew;) {
          grew = false;
          for (const { threadId, parentThreadId } of nested) {
            if (visible.has(threadId) || activeIds.has(threadId) || !visible.has(parentThreadId)) {
              continue;
            }
            visible.set(threadId, "delegated");
            archivedSubagents.add(threadId);
            grew = true;
          }
        }
      }
      const threads: TeamSharedThread[] = [];
      for (const [threadId, visibility] of visible) {
        const shell = yield* projections
          .getThreadShell(threadId)
          .pipe(Effect.mapError(storage("Could not read thread")));
        if (shell === null || shell.projectId !== projectId) continue;
        if (
          archivedSubagents.has(threadId) &&
          (shell.archivedAt === null || shell.lineage.relationshipToParent !== "subagent")
        ) {
          continue;
        }
        const thread = toSharedThread(shell, visibility, meta.get(threadId));
        if (since === undefined || thread.providerNative) {
          threads.push(thread);
          continue;
        }
        const tasks = yield* projections
          .listRecentAppOwnedTasks(threadId, since)
          .pipe(Effect.mapError(storage("Could not read delegated tasks")));
        const isActivityThread =
          (thread.team?.master === true && !thread.archived) ||
          thread.delegatedFrom != null ||
          thread.lineage.relationshipToParent === "subagent";
        const activityRun =
          isActivityThread &&
          (thread.awaitingInput ||
            shell.activeRunId != null ||
            DateTime.isGreaterThanOrEqualTo(thread.updatedAt, since))
            ? yield* readActivityRun(shell).pipe(
                Effect.mapError(storage("Could not read activity")),
              )
            : undefined;
        const activityHistory =
          isActivityThread && timelineStart !== undefined
            ? yield* projections
                .listRecentActivityRuns(threadId, timelineStart)
                .pipe(Effect.mapError(storage("Could not read timeline")))
            : [];
        threads.push({
          ...thread,
          ...(activityHistory.length === 0 ? {} : { activityHistory }),
          ...(activityRun === undefined ? {} : { activityRun }),
          ...(tasks.length === 0
            ? {}
            : {
                tasks: tasks.map((task) => ({
                  id: task.id,
                  title: task.remoteChild?.title ?? task.title,
                  status:
                    task.remoteChild?.needsInput &&
                    (task.status === "running" || task.status === "pending")
                      ? "waiting"
                      : task.status,
                  startedAt: task.startedAt,
                  completedAt: task.completedAt,
                  updatedAt: task.updatedAt,
                  child: task.remoteChild
                    ? {
                        environmentId: task.remoteChild.environmentId,
                        threadId: task.remoteChild.threadId,
                      }
                    : task.childThreadId === null
                      ? null
                      : { environmentId, threadId: task.childThreadId },
                  remoteLabel: task.remoteChild?.label ?? null,
                  ...(task.remoteChild?.runId === undefined
                    ? {}
                    : { childRunId: task.remoteChild.runId }),
                  model: {
                    requested: task.modelSelection?.model ?? task.model,
                    executed: task.executedModel ?? null,
                  },
                })),
              }),
        });
      }
      return {
        environmentId,
        profile,
        threads,
        ...(observedAt === undefined ? {} : { observedAt }),
      };
    });

    const listCandidates = Effect.fn("TeamWorkspaceService.listCandidates")(function* () {
      const { projectId } = yield* requireProject();
      const meta = yield* readAllMeta().pipe(Effect.mapError(storage("Could not read threads")));
      const entries = yield* projections
        .listActiveThreads(projectId)
        .pipe(Effect.mapError(storage("Could not list threads")));
      return {
        threads: entries
          .filter((entry) => isListedThreadLineage(entry.lineage))
          .map((entry) => ({
            threadId: entry.id,
            title: entry.title,
            updatedAt: entry.updatedAt,
            delegated: entry.delegatedFrom != null,
            team: meta.get(entry.id) ?? null,
          })),
      };
    });

    const updateThread = Effect.fn("TeamWorkspaceService.updateThread")(function* (
      patch: TeamThreadPatch,
    ) {
      const { projectId } = yield* requireProject();
      const thread = yield* projections
        .findThread(patch.threadId)
        .pipe(Effect.mapError(storage("Could not read thread")));
      if (thread === null || thread.deletedAt !== null) {
        return yield* fail("thread_not_found", "That chat no longer exists on this machine.");
      }
      if (thread.projectId !== projectId) {
        return yield* fail("outside_project", "Only chats in the team's project can be shared.");
      }
      if (patch.associatedParent != null) {
        if (
          thread.delegatedFrom != null ||
          (thread.lineage.relationshipToParent === "subagent" &&
            thread.lineage.parentThreadId !== null)
        ) {
          return yield* fail(
            "has_delegation_record",
            "This chat already records the chat that delegated it.",
          );
        }
        if (
          patch.associatedParent.environmentId === environmentId &&
          patch.associatedParent.threadId === patch.threadId
        ) {
          return yield* fail("invalid", "A chat cannot be its own parent.");
        }
      }
      const now = yield* DateTime.now;
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const all = yield* readAllMeta();
            const nextMasterOrder =
              Math.max(0, ...[...all.values()].map((row) => row.masterOrder ?? 0)) + 1;
            const next = applyThreadPatch(all.get(patch.threadId) ?? null, patch, {
              now,
              nextMasterOrder,
            });
            const json = yield* encodeMeta(next);
            yield* sql`
              INSERT INTO team_workspace_threads (thread_id, meta_json)
              VALUES (${patch.threadId}, ${json})
              ON CONFLICT (thread_id) DO UPDATE SET meta_json = excluded.meta_json
            `;
            return next;
          }),
        )
        .pipe(Effect.mapError(storage("Could not save the chat's team details")));
    });

    const setProfile = Effect.fn("TeamWorkspaceService.setProfile")(function* (
      input: TeamWorkspaceProfileInput,
    ) {
      const profile: TeamWorkspaceProfile = { ...input, updatedAt: yield* DateTime.now };
      const json = yield* encodeProfile(profile).pipe(
        Effect.mapError(storage("Could not encode profile")),
      );
      yield* sql`
        INSERT INTO team_workspace_profile (id, profile_json) VALUES (1, ${json})
        ON CONFLICT (id) DO UPDATE SET profile_json = excluded.profile_json
      `.pipe(Effect.mapError(storage("Could not save profile")));
      return profile;
    });

    const readPost = (id: string) =>
      sql<{
        post_json: string;
      }>`SELECT post_json FROM team_workspace_posts WHERE post_id = ${id}`.pipe(
        Effect.flatMap((rows) =>
          rows[0] === undefined ? Effect.succeed(null) : decodePost(rows[0].post_json),
        ),
      );

    const writePost = (post: TeamBoardPost) =>
      encodePost(post).pipe(
        Effect.flatMap(
          (json) => sql`
            INSERT INTO team_workspace_posts (post_id, team_id, created_at, post_json)
            VALUES (${post.id}, ${post.teamId}, ${DateTime.formatIso(post.createdAt)}, ${json})
            ON CONFLICT (post_id) DO UPDATE SET post_json = excluded.post_json
          `,
        ),
      );

    const requireProfile = Effect.fn("TeamWorkspaceService.requireProfile")(function* () {
      const profile = yield* readProfile().pipe(Effect.mapError(storage("Could not read profile")));
      if (profile === null) {
        return yield* fail("not_configured", "Set up Team workspace on this machine first.");
      }
      return profile;
    });

    const listPosts = Effect.fn("TeamWorkspaceService.listPosts")(function* () {
      const profile = yield* readProfile().pipe(Effect.mapError(storage("Could not read profile")));
      if (profile === null) return { environmentId, posts: [] };
      const rows = yield* sql<{ post_json: string }>`
        SELECT post_json FROM team_workspace_posts WHERE team_id = ${profile.teamId}
        ORDER BY created_at DESC, post_id DESC LIMIT 300
      `.pipe(Effect.mapError(storage("Could not read the noticeboard")));
      const posts: TeamBoardPost[] = [];
      for (const row of rows) {
        const decoded = yield* Effect.result(decodePost(row.post_json));
        if (decoded._tag === "Success") posts.push(decoded.success);
      }
      return { environmentId, posts };
    });

    const createPost = Effect.fn("TeamWorkspaceService.createPost")(function* (input: {
      readonly id: string;
      readonly body: string;
      readonly pin: TeamPostPin | null;
    }) {
      const profile = yield* requireProfile();
      if (input.body.trim().length === 0 && input.pin === null) {
        return yield* fail("invalid", "Write something or pin a message.");
      }
      const now = yield* DateTime.now;
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            // The same id again is a retry of a post that already landed: return it unchanged.
            const existing = yield* readPost(input.id);
            if (existing !== null) return existing;
            const post: TeamBoardPost = {
              id: input.id,
              teamId: profile.teamId,
              author: profile.operator,
              authorEnvironmentId: environmentId,
              createdAt: now,
              body: input.body.trim(),
              pin: input.pin,
              resolved: null,
              stateAt: now,
            };
            yield* writePost(post);
            return post;
          }),
        )
        .pipe(Effect.mapError(storage("Could not save the post")));
    });

    const setPostResolved = Effect.fn("TeamWorkspaceService.setPostResolved")(function* (input: {
      readonly id: string;
      readonly resolved: boolean;
    }) {
      const profile = yield* requireProfile();
      const now = yield* DateTime.now;
      const result = yield* sql
        .withTransaction(
          Effect.gen(function* () {
            const existing = yield* readPost(input.id);
            if (existing === null) return null;
            // A later local change always wins over the state it replaces, even on a slow clock.
            const stateAt = DateTime.isGreaterThan(now, existing.stateAt)
              ? now
              : DateTime.makeUnsafe(DateTime.toEpochMillis(existing.stateAt) + 1);
            const next: TeamBoardPost = {
              ...existing,
              resolved: input.resolved ? { by: profile.operator, at: now } : null,
              stateAt,
            };
            yield* writePost(next);
            return next;
          }),
        )
        .pipe(Effect.mapError(storage("Could not update the post")));
      if (result === null)
        return yield* fail("post_not_found", "That post is not on this machine.");
      return result;
    });

    const mergePosts = Effect.fn("TeamWorkspaceService.mergePosts")(function* (
      posts: ReadonlyArray<TeamBoardPost>,
    ) {
      const profile = yield* requireProfile();
      return yield* sql
        .withTransaction(
          Effect.gen(function* () {
            let changed = 0;
            for (const incoming of posts) {
              if (incoming.teamId !== profile.teamId) continue;
              const next = mergeIncomingPost(yield* readPost(incoming.id), incoming);
              if (next === null) continue;
              yield* writePost(next);
              changed += 1;
            }
            return { changed };
          }),
        )
        .pipe(Effect.mapError(storage("Could not copy posts")));
    });

    const getProfile = Effect.fn("TeamWorkspaceService.getProfile")(function* () {
      const profile = yield* readProfile().pipe(Effect.mapError(storage("Could not read profile")));
      return { environmentId, profile };
    });

    return {
      getProfile,
      setProfile,
      listShared,
      listCandidates,
      updateThread,
      listPosts,
      createPost,
      setPostResolved,
      mergePosts,
    };
  }),
);
