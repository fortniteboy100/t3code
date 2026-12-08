import { useAtomValue } from "@effect/atom-react";
import {
  buildTeamWorkspace,
  mergeTeamBoards,
  type TeamListing,
  type TeamWorkspaceModel,
} from "@t3tools/client-runtime/team-workspace";
import { createTeamWorkspaceEnvironmentAtoms } from "@t3tools/client-runtime/state/teamWorkspace";
import {
  AuthOrchestrationOperateScope,
  AuthSettingsWriteScope,
  type EnvironmentId,
  type TeamBoardPost,
  type TeamId,
  type TeamPerson,
  TeamWorkspaceListSharedResult,
  type TeamWorkspaceProfile,
  TeamWorkspaceUsageSummary,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { AsyncResult } from "effect/reactivity";
import { useEffect, useRef } from "react";

import { connectionAtomRuntime } from "../connection/runtime";
import { useStableCallback } from "../hooks/useStableCallback";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { environmentAtomList, environmentIdsKey } from "./environmentAtomList";
import {
  useEnvironments,
  usePrimaryEnvironmentId,
  type EnvironmentPresentation,
} from "./environments";
import { useEnvironmentsDenyingScope, useEnvironmentsWithScope } from "./session";
import { useAtomCommand } from "./use-atom-command";

export const teamWorkspaceEnvironment = createTeamWorkspaceEnvironmentAtoms(connectionAtomRuntime);

const sharedListsAtom = environmentAtomList("team-workspace:shared-lists", (environmentId) =>
  teamWorkspaceEnvironment.shared({ environmentId, input: {} }),
);
const activityListsAtom = environmentAtomList("team-workspace:activity-lists", (environmentId) =>
  teamWorkspaceEnvironment.shared({ environmentId, input: { includeActivity: true } }),
);
const postListsAtom = environmentAtomList("team-workspace:post-lists", (environmentId) =>
  teamWorkspaceEnvironment.posts({ environmentId, input: {} }),
);

export type WorkspaceView = "team" | "full";
const WorkspaceViewSchema = Schema.Literals(["team", "full"]);
const WORKSPACE_VIEW_STORAGE_KEY = "t3code:workspace-view";

export function useWorkspaceView() {
  return useLocalStorage<WorkspaceView, WorkspaceView>(
    WORKSPACE_VIEW_STORAGE_KEY,
    "full",
    WorkspaceViewSchema,
  );
}

/**
 * Each PC's last listing, kept on this client so a PC that is off when T3 starts still shows,
 * named and marked offline, with the chats it shared before.
 */
const LAST_LISTINGS_STORAGE_KEY = "t3code:team-workspace:last-listings";
const LAST_ACTIVITY_STORAGE_KEY = "t3code:team-workspace:last-activity";
const LastListingsSchema = Schema.Record(
  Schema.String,
  Schema.toCodecJson(TeamWorkspaceListSharedResult),
);
type LastListings = typeof LastListingsSchema.Type;
const NO_LAST_LISTINGS: LastListings = {};

export type TeamMachineState = "connected" | "connecting" | "offline" | "signed-out";

export interface TeamMachine {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly operator: TeamPerson | null;
  readonly state: TeamMachineState;
  readonly canOperate: boolean;
  readonly canManage: boolean;
  readonly isHome: boolean;
  /** The listing shown is the last one read, from before the machine dropped. */
  readonly stale: boolean;
  readonly observedAt?: DateTime.Utc;
}

export interface TeamWorkspaceState {
  readonly homeEnvironmentId: EnvironmentId | null;
  readonly home: TeamWorkspaceProfile | null;
  /** Whether the home profile has been read yet. */
  readonly homeLoaded: boolean;
  readonly me: TeamPerson | null;
  readonly machines: ReadonlyArray<TeamMachine>;
  readonly model: TeamWorkspaceModel;
}

function machineState(environment: EnvironmentPresentation): TeamMachineState {
  switch (environment.connection.phase) {
    case "connected":
      return "connected";
    case "connecting":
      return "connecting";
    case "reconnecting":
      // T3 retries a dropped PC forever; once an attempt has failed, the PC is not answering, so
      // the team view calls it offline and offers Reconnect instead of "Connecting…" for good.
      return environment.connection.error === null || environment.connection.awaitingApproval
        ? "connecting"
        : "offline";
    case "error":
    case "unsupported":
      return environment.connection.error?.toLowerCase().includes("auth")
        ? "signed-out"
        : "offline";
    default:
      return "offline";
  }
}

/** Each PC's last listing saved on this client, kept up to date with every fresh one. */
function useLastListings(
  ids: ReadonlyArray<EnvironmentId>,
  results: ReadonlyArray<AsyncResult.AsyncResult<TeamWorkspaceListSharedResult, unknown>>,
  includeActivity: boolean,
): LastListings {
  const [lastListings, setLastListings] = useLocalStorage(
    includeActivity ? LAST_ACTIVITY_STORAGE_KEY : LAST_LISTINGS_STORAGE_KEY,
    NO_LAST_LISTINGS,
    LastListingsSchema,
  );
  const fresh: LastListings = Object.fromEntries(
    ids.flatMap((id, index) => {
      const result = results[index];
      return result?._tag === "Success" ? [[id, result.value] as const] : [];
    }),
  );
  const freshKey = JSON.stringify(fresh);
  const lastSavedKey = useRef("");
  // Merge only: saved connections load after start-up, so pruning by the current list would drop
  // an offline PC. A listing whose connection was removed is never read, as only connections show.
  const saveListings = useStableCallback(() =>
    setLastListings((current) => ({ ...current, ...fresh })),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- saves listings to localStorage, an external store read at the next start.
  useEffect(() => {
    if (freshKey === "{}" || freshKey === lastSavedKey.current) return;
    lastSavedKey.current = freshKey;
    saveListings();
  }, [freshKey, saveListings]);
  return lastListings;
}

/**
 * Every connected machine's shared listing joined into one model. Only machines that joined the
 * same team as this client's own machine take part; a listing kept from before a machine dropped
 * stays readable and is marked stale.
 */
export function useTeamWorkspace(includeActivity = false): TeamWorkspaceState {
  const { environments } = useEnvironments();
  const homeEnvironmentId = usePrimaryEnvironmentId();
  const ids = environments.map((environment) => environment.environmentId);
  const lists = includeActivity ? activityListsAtom : sharedListsAtom;
  const results = useAtomValue(lists(environmentIdsKey(ids)));
  const operable = useEnvironmentsWithScope(environments, AuthOrchestrationOperateScope);
  const notOperable = useEnvironmentsDenyingScope(environments, AuthOrchestrationOperateScope);
  const manageable = useEnvironmentsWithScope(environments, AuthSettingsWriteScope);

  const homeIndex = ids.findIndex((id) => id === homeEnvironmentId);
  const homeResult = homeIndex === -1 ? undefined : results[homeIndex];
  const lastListings = useLastListings(ids, results, includeActivity);
  const [priorTeamListings] = useLocalStorage(
    LAST_LISTINGS_STORAGE_KEY,
    NO_LAST_LISTINGS,
    LastListingsSchema,
  );
  const savedListing = (id: EnvironmentId) =>
    lastListings[id] ?? (includeActivity ? priorTeamListings[id] : undefined);
  const home = homeResult
    ? ((
        Option.getOrNull(AsyncResult.value(homeResult)) ??
        (includeActivity && homeEnvironmentId !== null
          ? savedListing(homeEnvironmentId)
          : undefined)
      )?.profile ?? null)
    : null;
  const homeLoaded = home !== null || (homeResult !== undefined && homeResult._tag !== "Initial");

  const machines: TeamMachine[] = [];
  const listings: TeamListing[] = [];
  environments.forEach((environment, index) => {
    const result = results[index]!;
    const fresh = result._tag === "Success" ? result.value : null;
    const value =
      Option.getOrNull(AsyncResult.value(result)) ??
      savedListing(environment.environmentId) ??
      null;
    const profile = value?.profile ?? null;
    const isHome = environment.environmentId === homeEnvironmentId;
    const inTeam = home !== null && profile !== null && profile.teamId === home.teamId;
    if (!isHome && !inTeam) return;
    const label = profile?.machineLabel ?? environment.label;
    const connected = machineState(environment);
    // Right after a (re)connect the host has not yet said what this client may do: say
    // "Connecting…" until it has, rather than flash "read-only".
    const state =
      connected === "connected" &&
      !operable.has(environment.environmentId) &&
      !notOperable.has(environment.environmentId)
        ? "connecting"
        : connected;
    machines.push({
      environmentId: environment.environmentId,
      label,
      operator: profile?.operator ?? null,
      state,
      canOperate: operable.has(environment.environmentId),
      canManage: manageable.has(environment.environmentId),
      isHome,
      stale: value !== null && (state !== "connected" || fresh === null),
      ...(value?.observedAt === undefined ? {} : { observedAt: value.observedAt }),
    });
    if (value !== null && profile !== null) {
      listings.push({
        environmentId: environment.environmentId,
        machineLabel: label,
        profile,
        threads: value.threads,
      });
    }
  });
  machines.sort((a, b) => Number(b.isHome) - Number(a.isHome) || a.label.localeCompare(b.label));
  const me = home?.operator ?? null;
  return {
    homeEnvironmentId,
    home,
    homeLoaded,
    me,
    machines,
    model: buildTeamWorkspace({ listings, me }),
  };
}

const LastUsageSchema = Schema.NullOr(TeamWorkspaceUsageSummary);

export function useTeamUsage(machine: TeamMachine, teamId: TeamId) {
  const { environmentId, state } = machine;
  const result = useAtomValue(teamWorkspaceEnvironment.usage({ environmentId, input: { teamId } }));
  const [lastUsage, setLastUsage] = useLocalStorage(
    `t3code:team-workspace:usage:${JSON.stringify([teamId, environmentId])}`,
    null,
    LastUsageSchema,
  );
  const fresh = result._tag === "Success" ? result.value : null;
  const saveUsage = useStableCallback(setLastUsage);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- persists the redacted reading for when the PC is offline.
  useEffect(() => {
    if (fresh !== null && !result.waiting) saveUsage(fresh);
  }, [fresh, result.waiting, saveUsage]);
  return {
    summary: Option.getOrNull(AsyncResult.value(result)) ?? lastUsage,
    stale: state !== "connected" || fresh === null || result.waiting,
    loading: state === "connected" && result._tag === "Initial",
  };
}

export interface TeamBoardState {
  readonly posts: ReadonlyArray<TeamBoardPost>;
  /** Machines whose copy of the board could not be read just now. */
  readonly unreadable: ReadonlyArray<EnvironmentId>;
}

/**
 * The board as every team machine holds it, joined by post id. Posts a machine lacks are copied to
 * it where this client may write, so each machine keeps the whole board when another one is off.
 */
export function useTeamBoard(machines: ReadonlyArray<TeamMachine>): TeamBoardState {
  const ids = machines.map((machine) => machine.environmentId);
  const results = useAtomValue(postListsAtom(environmentIdsKey(ids)));
  const mergePosts = useAtomCommand(teamWorkspaceEnvironment.mergePosts, {
    reportFailure: false,
  });
  const boards = machines.flatMap((machine, index) => {
    const value = Option.getOrNull(AsyncResult.value(results[index]!));
    return value === null ? [] : [{ environmentId: machine.environmentId, posts: value.posts }];
  });
  const merged = mergeTeamBoards(boards);
  const unreadable = machines
    .filter((_, index) => results[index]!._tag === "Failure")
    .map((machine) => machine.environmentId);

  const pushes = machines
    .filter((machine) => machine.state === "connected" && machine.canOperate)
    .flatMap((machine) => {
      const behind = merged.behind.get(machine.environmentId);
      return behind === undefined ? [] : [{ environmentId: machine.environmentId, posts: behind }];
    });
  const pushKey = pushes
    .map(
      (push) =>
        `${push.environmentId}:${push.posts.map((post) => `${post.id}@${DateTime.toEpochMillis(post.stateAt)}`).join(",")}`,
    )
    .join("|");
  const lastPushKey = useRef("");
  const pushMissing = useStableCallback(() => {
    for (const push of pushes) {
      void mergePosts({
        environmentId: push.environmentId,
        input: { posts: push.posts.slice(0, 500) },
      });
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- copies posts to other machines' servers, an external system.
  useEffect(() => {
    if (pushKey === "" || pushKey === lastPushKey.current) return;
    lastPushKey.current = pushKey;
    pushMissing();
  }, [pushKey, pushMissing]);

  return { posts: merged.posts, unreadable };
}
