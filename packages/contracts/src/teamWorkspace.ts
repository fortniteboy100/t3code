import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";

import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthSettingsWriteScope,
  EnvironmentAuthorizationError,
} from "./auth.ts";
import {
  EnvironmentId,
  IsoDateTime,
  MessageId,
  NodeId,
  ProjectId,
  RunId,
  ThreadId,
  TrimmedNonEmptyString,
  TrimmedString,
} from "./baseSchemas.ts";
import {
  OrchestrationV2AppThreadLineage,
  OrchestrationV2DelegatedFrom,
  OrchestrationV2ProviderFailureClass,
  OrchestrationV2ShellThreadStatus,
  OrchestrationV2ThreadShell,
  OrchestrationV2Subagent,
} from "./orchestrationV2.ts";
import { ProviderDriverKind } from "./providerInstance.ts";
import { ServerProviderUsageWindow } from "./providerUsageLimits.ts";

/**
 * Team workspace: people, the chats they designate as masters, and the work those masters
 * delegate, across the environments a small team connects. A person is never derived from a
 * machine, folder, Git author or title: every owner, assignee and author here was set by
 * someone explicitly.
 */

const Slug = TrimmedNonEmptyString.check(
  Schema.isMaxLength(64),
  Schema.isPattern(/^[a-z0-9][a-z0-9_-]*$/),
);

export const TeamId = Slug;
export type TeamId = typeof TeamId.Type;
export const TeamPersonId = Slug;
export type TeamPersonId = typeof TeamPersonId.Type;

const DisplayName = TrimmedNonEmptyString.check(
  Schema.isMaxLength(60),
  Schema.isPattern(/^[^\p{Cc}]+$/u),
);

export const TeamPerson = Schema.Struct({
  id: TeamPersonId,
  name: DisplayName,
});
export type TeamPerson = typeof TeamPerson.Type;

/** A thread named by the environment that holds it: stable across restarts and title changes. */
export const TeamThreadRef = Schema.Struct({
  environmentId: EnvironmentId,
  threadId: ThreadId,
});
export type TeamThreadRef = typeof TeamThreadRef.Type;

/** What this environment's operator set up: the team it joined and its local copy of the project. */
export const TeamWorkspaceProfile = Schema.Struct({
  teamId: TeamId,
  teamName: DisplayName,
  /** The person who runs this machine. It is the author of posts written here. */
  operator: TeamPerson,
  /** The machine's name as the team sees it. */
  machineLabel: DisplayName,
  /** This environment's own project for the team. Folder paths differ between machines. */
  projectId: Schema.NullOr(ProjectId),
  updatedAt: Schema.DateTimeUtc,
});
export type TeamWorkspaceProfile = typeof TeamWorkspaceProfile.Type;

export const TeamWorkspaceProfileInput = Schema.Struct({
  teamId: TeamId,
  teamName: DisplayName,
  operator: TeamPerson,
  machineLabel: DisplayName,
  projectId: Schema.NullOr(ProjectId),
});
export type TeamWorkspaceProfileInput = typeof TeamWorkspaceProfileInput.Type;

/** Team facts about one thread, kept by the environment that holds the thread. */
export const TeamThreadMeta = Schema.Struct({
  owner: Schema.NullOr(TeamPerson),
  master: Schema.Boolean,
  /** Masters list in this order within their owner's section; it never follows activity. */
  masterOrder: Schema.NullOr(Schema.Number),
  shared: Schema.Boolean,
  /** Only when someone assigned it: running on a machine assigns nobody. */
  assignee: Schema.NullOr(TeamPerson),
  /** Set by hand for an old thread that has no delegation record of its parent. */
  associatedParent: Schema.NullOr(TeamThreadRef),
  updatedAt: Schema.DateTimeUtc,
});
export type TeamThreadMeta = typeof TeamThreadMeta.Type;

/**
 * Why a thread is listed: someone shared it, or it is work delegated beneath a listed thread or
 * into this environment from another one. Nothing else is ever listed.
 */
export const TeamThreadVisibility = Schema.Literals(["shared", "delegated"]);
export type TeamThreadVisibility = typeof TeamThreadVisibility.Type;

const TeamActivityModel = Schema.Struct({
  requested: Schema.NullOr(Schema.String),
  executed: Schema.NullOr(Schema.String),
});

export const TeamDelegatedTask = Schema.Struct({
  id: OrchestrationV2Subagent.fields.id,
  title: OrchestrationV2Subagent.fields.title,
  status: OrchestrationV2Subagent.fields.status,
  startedAt: OrchestrationV2Subagent.fields.startedAt,
  completedAt: OrchestrationV2Subagent.fields.completedAt,
  updatedAt: OrchestrationV2Subagent.fields.updatedAt,
  child: Schema.NullOr(TeamThreadRef),
  remoteLabel: Schema.NullOr(Schema.String),
  childRunId: Schema.optional(RunId),
  model: TeamActivityModel,
});
export type TeamDelegatedTask = typeof TeamDelegatedTask.Type;

const TeamActivityRun = Schema.Struct({
  runId: Schema.optional(RunId),
  delegatedTaskId: Schema.optional(NodeId),
  status: OrchestrationV2ShellThreadStatus,
  model: TeamActivityModel,
  startedAt: Schema.DateTimeUtc,
  completedAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type TeamActivityRun = typeof TeamActivityRun.Type;

export const TeamSharedThread = Schema.Struct({
  threadId: ThreadId,
  projectId: ProjectId,
  title: Schema.String,
  createdAt: Schema.DateTimeUtc,
  updatedAt: Schema.DateTimeUtc,
  archived: Schema.Boolean,
  status: OrchestrationV2ShellThreadStatus,
  /** An approval or question waits on a person. */
  awaitingInput: Schema.Boolean,
  /**
   * Why the latest run failed, and what the host last recorded about when its person looked.
   * Clients decide from these whether a failure is a pause, a stop or a real error, and whether
   * it was already cleared. Absent from older servers: the failure then reads as a plain one.
   */
  lastErrorClass: Schema.optional(Schema.NullOr(OrchestrationV2ProviderFailureClass)),
  lastErrorCode: Schema.optional(Schema.NullOr(Schema.String)),
  latestRunStopRequested: Schema.optional(Schema.Boolean),
  lastVisitedAt: Schema.optional(Schema.NullOr(Schema.DateTimeUtc)),
  lineage: OrchestrationV2AppThreadLineage,
  delegatedFrom: Schema.optional(OrchestrationV2DelegatedFrom),
  /** A provider's own subagent: readable, but it takes no messages. Its parent does. */
  providerNative: Schema.Boolean,
  visibility: TeamThreadVisibility,
  team: Schema.NullOr(TeamThreadMeta),
  activityRun: Schema.optional(TeamActivityRun),
  activityHistory: Schema.optional(Schema.Array(TeamActivityRun)),
  delegatedWork: OrchestrationV2ThreadShell.fields.delegatedWork,
  tasks: Schema.optional(Schema.Array(TeamDelegatedTask)),
});
export type TeamSharedThread = typeof TeamSharedThread.Type;

export const TeamWorkspaceListSharedResult = Schema.Struct({
  environmentId: EnvironmentId,
  profile: Schema.NullOr(TeamWorkspaceProfile),
  threads: Schema.Array(TeamSharedThread),
  observedAt: Schema.optional(Schema.DateTimeUtc),
});
export type TeamWorkspaceListSharedResult = typeof TeamWorkspaceListSharedResult.Type;

const TeamUsageReading = Schema.Struct({
  usedPercent: ServerProviderUsageWindow.fields.usedPercent,
  resetsAt: ServerProviderUsageWindow.fields.resetsAt,
  checkedAt: IsoDateTime,
  stale: Schema.Boolean,
});
export type TeamUsageReading = typeof TeamUsageReading.Type;

const TeamProviderUsage = Schema.Struct({
  driver: ProviderDriverKind,
  session: Schema.NullOr(TeamUsageReading),
  weekly: Schema.NullOr(TeamUsageReading),
});
export type TeamProviderUsage = typeof TeamProviderUsage.Type;

export const TeamWorkspaceUsageSummary = Schema.Struct({
  providers: Schema.Array(TeamProviderUsage),
});
export type TeamWorkspaceUsageSummary = typeof TeamWorkspaceUsageSummary.Type;

/** A thread of the project, for the operator choosing what to share. Never served to viewers. */
export const TeamCandidateThread = Schema.Struct({
  threadId: ThreadId,
  title: Schema.String,
  updatedAt: Schema.DateTimeUtc,
  delegated: Schema.Boolean,
  team: Schema.NullOr(TeamThreadMeta),
});
export type TeamCandidateThread = typeof TeamCandidateThread.Type;

export const TeamThreadPatch = Schema.Struct({
  threadId: ThreadId,
  owner: Schema.optional(Schema.NullOr(TeamPerson)),
  master: Schema.optional(Schema.Boolean),
  shared: Schema.optional(Schema.Boolean),
  assignee: Schema.optional(Schema.NullOr(TeamPerson)),
  associatedParent: Schema.optional(Schema.NullOr(TeamThreadRef)),
});
export type TeamThreadPatch = typeof TeamThreadPatch.Type;

export const TEAM_POST_BODY_MAX_LENGTH = 4_000;
export const TeamPostId = TrimmedNonEmptyString.check(
  Schema.isMaxLength(80),
  Schema.isPattern(/^[A-Za-z0-9_-]+$/),
);
export type TeamPostId = typeof TeamPostId.Type;

/** A chat message a post points at, with enough context to read it if the chat cannot open. */
export const TeamPostPin = Schema.Struct({
  thread: TeamThreadRef,
  threadTitle: Schema.String,
  /** Absent when the message could not be named; the link then opens the chat only. */
  messageId: Schema.NullOr(MessageId),
  excerpt: Schema.String.check(Schema.isMaxLength(600)),
  /** The chat that delegated the pinned chat, when there was one. */
  parent: Schema.NullOr(Schema.Struct({ thread: TeamThreadRef, title: Schema.String })),
});
export type TeamPostPin = typeof TeamPostPin.Type;

export const TeamBoardPost = Schema.Struct({
  id: TeamPostId,
  teamId: TeamId,
  author: TeamPerson,
  /** Where the post was first written. Copies on other machines keep it. */
  authorEnvironmentId: EnvironmentId,
  createdAt: Schema.DateTimeUtc,
  body: TrimmedString.check(Schema.isMaxLength(TEAM_POST_BODY_MAX_LENGTH)),
  pin: Schema.NullOr(TeamPostPin),
  resolved: Schema.NullOr(Schema.Struct({ by: TeamPerson, at: Schema.DateTimeUtc })),
  /** When `resolved` last changed: the later change wins when two machines disagree. */
  stateAt: Schema.DateTimeUtc,
});
export type TeamBoardPost = typeof TeamBoardPost.Type;

export class TeamWorkspaceError extends Schema.TaggedError<TeamWorkspaceError>()(
  "TeamWorkspaceError",
  {
    reason: Schema.Literals([
      "not_configured",
      "thread_not_found",
      "outside_project",
      "has_delegation_record",
      "invalid",
      "post_not_found",
      "storage",
    ]),
    message: Schema.String,
  },
) {}

export const TEAM_WORKSPACE_WS_METHODS = {
  getProfile: "teamWorkspace.getProfile",
  setProfile: "teamWorkspace.setProfile",
  listShared: "teamWorkspace.listShared",
  getUsageSummary: "teamWorkspace.getUsageSummary",
  listCandidates: "teamWorkspace.listCandidates",
  updateThread: "teamWorkspace.updateThread",
  listPosts: "teamWorkspace.listPosts",
  createPost: "teamWorkspace.createPost",
  setPostResolved: "teamWorkspace.setPostResolved",
  mergePosts: "teamWorkspace.mergePosts",
} as const;

const errors = Schema.Union([TeamWorkspaceError, EnvironmentAuthorizationError]);

export const WsTeamWorkspaceGetProfileRpc = Rpc.make(TEAM_WORKSPACE_WS_METHODS.getProfile, {
  payload: Schema.Struct({}),
  success: Schema.Struct({
    environmentId: EnvironmentId,
    profile: Schema.NullOr(TeamWorkspaceProfile),
  }),
  error: errors,
});

export const WsTeamWorkspaceSetProfileRpc = Rpc.make(TEAM_WORKSPACE_WS_METHODS.setProfile, {
  payload: TeamWorkspaceProfileInput,
  success: TeamWorkspaceProfile,
  error: errors,
});

export const WsTeamWorkspaceListSharedRpc = Rpc.make(TEAM_WORKSPACE_WS_METHODS.listShared, {
  payload: Schema.Struct({ includeActivity: Schema.optional(Schema.Boolean) }),
  success: TeamWorkspaceListSharedResult,
  error: errors,
});

export const WsTeamWorkspaceGetUsageSummaryRpc = Rpc.make(
  TEAM_WORKSPACE_WS_METHODS.getUsageSummary,
  {
    payload: Schema.Struct({ teamId: TeamId }),
    success: TeamWorkspaceUsageSummary,
    error: errors,
  },
);

export const WsTeamWorkspaceListCandidatesRpc = Rpc.make(TEAM_WORKSPACE_WS_METHODS.listCandidates, {
  payload: Schema.Struct({}),
  success: Schema.Struct({ threads: Schema.Array(TeamCandidateThread) }),
  error: errors,
});

export const WsTeamWorkspaceUpdateThreadRpc = Rpc.make(TEAM_WORKSPACE_WS_METHODS.updateThread, {
  payload: TeamThreadPatch,
  success: TeamThreadMeta,
  error: errors,
});

export const WsTeamWorkspaceListPostsRpc = Rpc.make(TEAM_WORKSPACE_WS_METHODS.listPosts, {
  payload: Schema.Struct({}),
  success: Schema.Struct({ environmentId: EnvironmentId, posts: Schema.Array(TeamBoardPost) }),
  error: errors,
});

/** The client names the id, so a retry after a dropped connection finds the post it wrote. */
export const WsTeamWorkspaceCreatePostRpc = Rpc.make(TEAM_WORKSPACE_WS_METHODS.createPost, {
  payload: Schema.Struct({
    id: TeamPostId,
    body: TrimmedString.check(Schema.isMaxLength(TEAM_POST_BODY_MAX_LENGTH)),
    pin: Schema.NullOr(TeamPostPin),
  }),
  success: TeamBoardPost,
  error: errors,
});

export const WsTeamWorkspaceSetPostResolvedRpc = Rpc.make(
  TEAM_WORKSPACE_WS_METHODS.setPostResolved,
  {
    payload: Schema.Struct({ id: TeamPostId, resolved: Schema.Boolean }),
    success: TeamBoardPost,
    error: errors,
  },
);

/** Copies posts read from another machine here, so the board survives that machine going offline. */
export const WsTeamWorkspaceMergePostsRpc = Rpc.make(TEAM_WORKSPACE_WS_METHODS.mergePosts, {
  payload: Schema.Struct({ posts: Schema.Array(TeamBoardPost).check(Schema.isMaxLength(500)) }),
  success: Schema.Struct({ changed: Schema.Number }),
  error: errors,
});

/**
 * Listing what is shared needs only thread read access, and the serving environment filters it.
 * Choosing what to share and seeing unshared chats is the operator's: it needs settings access.
 */
export const TEAM_WORKSPACE_READ_RPC_SCOPES = {
  [TEAM_WORKSPACE_WS_METHODS.getProfile]: AuthOrchestrationReadScope,
  [TEAM_WORKSPACE_WS_METHODS.listShared]: AuthOrchestrationReadScope,
  [TEAM_WORKSPACE_WS_METHODS.getUsageSummary]: AuthOrchestrationReadScope,
  [TEAM_WORKSPACE_WS_METHODS.listCandidates]: AuthSettingsWriteScope,
  [TEAM_WORKSPACE_WS_METHODS.listPosts]: AuthOrchestrationReadScope,
} as const;

/** Changes, which clients also check before sending. */
export const TEAM_WORKSPACE_GUARDED_RPC_SCOPES = {
  [TEAM_WORKSPACE_WS_METHODS.setProfile]: AuthSettingsWriteScope,
  [TEAM_WORKSPACE_WS_METHODS.updateThread]: AuthSettingsWriteScope,
  [TEAM_WORKSPACE_WS_METHODS.createPost]: AuthOrchestrationOperateScope,
  [TEAM_WORKSPACE_WS_METHODS.setPostResolved]: AuthOrchestrationOperateScope,
  [TEAM_WORKSPACE_WS_METHODS.mergePosts]: AuthOrchestrationOperateScope,
} as const;
