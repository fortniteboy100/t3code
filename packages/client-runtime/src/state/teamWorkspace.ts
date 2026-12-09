import { type EnvironmentId, TEAM_WORKSPACE_WS_METHODS } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import type { Atom, AtomRegistry } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { createEnvironmentRpcCommand, createEnvironmentRpcQueryAtomFamily } from "./runtime.ts";

/**
 * Team workspace reads, one environment at a time. Listings are small and change when someone
 * shares, designates or delegates, so they refresh on a short interval while shown; the chats
 * themselves stay live through the ordinary thread subscriptions.
 */
export function createTeamWorkspaceEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  const profile = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "environment-data:team-workspace:profile",
    tag: TEAM_WORKSPACE_WS_METHODS.getProfile,
    staleTimeMs: 30_000,
  });
  const shared = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "environment-data:team-workspace:shared",
    tag: TEAM_WORKSPACE_WS_METHODS.listShared,
    staleTimeMs: 5_000,
    refreshIntervalMs: 15_000,
  });
  const usage = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "environment-data:team-workspace:usage",
    tag: TEAM_WORKSPACE_WS_METHODS.getUsageSummary,
    staleTimeMs: 60_000,
    refreshIntervalMs: 60_000,
  });
  const candidates = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "environment-data:team-workspace:candidates",
    tag: TEAM_WORKSPACE_WS_METHODS.listCandidates,
    staleTimeMs: 5_000,
  });
  const posts = createEnvironmentRpcQueryAtomFamily(runtime, {
    label: "environment-data:team-workspace:posts",
    tag: TEAM_WORKSPACE_WS_METHODS.listPosts,
    staleTimeMs: 5_000,
    refreshIntervalMs: 20_000,
  });

  const refreshThreads = (registry: AtomRegistry.AtomRegistry, environmentId: EnvironmentId) =>
    Effect.sync(() => {
      registry.refresh(shared({ environmentId, input: {} }));
      registry.refresh(shared({ environmentId, input: { includeActivity: true } }));
      registry.refresh(candidates({ environmentId, input: {} }));
    });
  const refreshProfile = (registry: AtomRegistry.AtomRegistry, environmentId: EnvironmentId) =>
    Effect.sync(() => {
      registry.refresh(profile({ environmentId, input: {} }));
      registry.refresh(shared({ environmentId, input: {} }));
      registry.refresh(shared({ environmentId, input: { includeActivity: true } }));
      registry.refresh(candidates({ environmentId, input: {} }));
      registry.refresh(posts({ environmentId, input: {} }));
    });
  const refreshPosts = (registry: AtomRegistry.AtomRegistry, environmentId: EnvironmentId) =>
    Effect.sync(() => registry.refresh(posts({ environmentId, input: {} })));

  return {
    profile,
    shared,
    usage,
    candidates,
    posts,
    refreshPosts,
    setProfile: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:team-workspace:set-profile",
      tag: TEAM_WORKSPACE_WS_METHODS.setProfile,
      onSuccess: ({ environmentId }, registry) => refreshProfile(registry, environmentId),
    }),
    updateThread: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:team-workspace:update-thread",
      tag: TEAM_WORKSPACE_WS_METHODS.updateThread,
      concurrency: {
        mode: "singleFlight",
        key: ({ environmentId, input }) => JSON.stringify([environmentId, input.threadId]),
      },
      onSuccess: ({ environmentId }, registry) => refreshThreads(registry, environmentId),
    }),
    createPost: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:team-workspace:create-post",
      tag: TEAM_WORKSPACE_WS_METHODS.createPost,
      onSuccess: ({ environmentId }, registry) => refreshPosts(registry, environmentId),
    }),
    setPostResolved: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:team-workspace:set-post-resolved",
      tag: TEAM_WORKSPACE_WS_METHODS.setPostResolved,
      onSuccess: ({ environmentId }, registry) => refreshPosts(registry, environmentId),
    }),
    // Copies here what another machine holds. Several copies at once would only repeat work.
    mergePosts: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:team-workspace:merge-posts",
      tag: TEAM_WORKSPACE_WS_METHODS.mergePosts,
      concurrency: { mode: "singleFlight", key: ({ environmentId }) => environmentId },
      onSuccess: ({ environmentId }, registry, result) =>
        result.changed > 0 ? refreshPosts(registry, environmentId) : Effect.void,
    }),
  };
}
