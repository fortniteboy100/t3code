import { describe, expect, it } from "vite-plus/test";
import { ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

import {
  deriveThreadRelationshipGraph,
  immediateThreadRelationships,
  resolveMergeBackTargetThreadId,
  selectLatestSubagentsByChildThread,
  settledRemoteChildStatus,
  settledThreadRelationshipStatus,
  threadRelationshipRowStatus,
} from "./threadRelationships.ts";

describe("a delegated child's status on its parent's row", () => {
  const failedAt = DateTime.makeUnsafe("2026-12-09T05:00:00.000Z");
  const child = (patch: Record<string, unknown> = {}) =>
    ({
      status: "failed",
      lastErrorClass: "provider_error",
      lastErrorCode: "api_error_500",
      latestRunStopRequested: false,
      latestRunCompletedAt: failedAt,
      latestRunStartedAt: null,
      updatedAt: failedAt,
      lastVisitedAt: null,
      ...patch,
    }) as never;

  it("keeps a real, unseen failure red", () => {
    expect(settledThreadRelationshipStatus("failed", child())).toBe("failed");
    expect(settledThreadRelationshipStatus("error", child())).toBe("error");
  });

  it("shows a usage limit as paused, including a /compact the limit stopped", () => {
    expect(
      settledThreadRelationshipStatus("failed", child({ lastErrorClass: "usage_limit" })),
    ).toBe("paused");
    expect(
      settledThreadRelationshipStatus(
        "failed",
        child({ lastErrorClass: "usage_limit", lastErrorCode: "compaction_failed" }),
      ),
    ).toBe("paused");
    // A compaction that failed for another reason is still a failure.
    expect(
      settledThreadRelationshipStatus("failed", child({ lastErrorCode: "compaction_failed" })),
    ).toBe("failed");
  });

  it("shows a stop the user asked for, or a killed provider process, as stopped", () => {
    expect(settledThreadRelationshipStatus("failed", child({ latestRunStopRequested: true }))).toBe(
      "interrupted",
    );
    expect(
      settledThreadRelationshipStatus(
        "failed",
        child({ lastErrorCode: "process_killed_by_signal" }),
      ),
    ).toBe("interrupted");
  });

  it("settles a failure the person already opened or cleared, and shows a newer one again", () => {
    const visited = DateTime.makeUnsafe("2026-12-09T05:10:00.000Z");
    const before = DateTime.makeUnsafe("2026-12-09T04:50:00.000Z");
    expect(settledThreadRelationshipStatus("failed", child({ lastVisitedAt: visited }))).toBe(
      "cleared",
    );
    expect(settledThreadRelationshipStatus("failed", child({ lastVisitedAt: before }))).toBe(
      "failed",
    );
  });

  it("leaves every other row exactly as it was", () => {
    for (const status of ["running", "completed", "interrupted", "pending", null]) {
      expect(
        settledThreadRelationshipStatus(status, child({ lastErrorClass: "usage_limit" })),
      ).toBe(status);
    }
    // No chat to read, or a chat whose latest run did not fail: nothing to reclassify.
    expect(settledThreadRelationshipStatus("failed", null)).toBe("failed");
    expect(settledThreadRelationshipStatus("failed", undefined)).toBe("failed");
    expect(
      settledThreadRelationshipStatus(
        "failed",
        child({ status: "completed", lastErrorClass: "usage_limit" }),
      ),
    ).toBe("failed");
  });

  it("reads a chat on another PC for a pause or a stop, but cannot know a visit", () => {
    const remote = (runtime: Record<string, unknown>) =>
      ({
        runtime: { status: "failed", lastErrorClass: null, lastErrorCode: null, ...runtime },
      }) as never;
    expect(settledRemoteChildStatus("failed", remote({ lastErrorClass: "usage_limit" }))).toBe(
      "paused",
    );
    expect(
      settledRemoteChildStatus("failed", remote({ lastErrorCode: "process_killed_by_signal" })),
    ).toBe("interrupted");
    expect(settledRemoteChildStatus("failed", remote({ lastErrorClass: "provider_error" }))).toBe(
      "failed",
    );
    expect(settledRemoteChildStatus("failed", null)).toBe("failed");
    expect(settledRemoteChildStatus("failed", { runtime: null } as never)).toBe("failed");
  });
});

describe("thread relationships", () => {
  it.each([["running", "completed"]])(
    "keeps parent %s independent of child %s",
    (parentStatus, childStatus) => {
      const parent = ThreadId.make("parent");
      const child = ThreadId.make("child");
      const graph = deriveThreadRelationshipGraph({
        threads: [
          {
            id: parent,
            activityRunStatus: parentStatus,
            status: "cancelled",
            lineage: { parentThreadId: null },
          },
          {
            id: child,
            activityRunStatus: childStatus,
            lineage: { parentThreadId: parent, relationshipToParent: "fork" },
          },
        ] as never,
        projection: null,
      });
      expect(
        threadRelationshipRowStatus(graph, immediateThreadRelationships(graph, child)[0]!),
      ).toBe(parentStatus);
      expect(
        threadRelationshipRowStatus(graph, immediateThreadRelationships(graph, parent)[0]!),
      ).toBe(childStatus);
    },
  );

  it.each(["fork", "subagent"] as const)(
    "keeps the parent edge of an opened %s omitted from the shell",
    (relationshipToParent) => {
      const parent = ThreadId.make("parent");
      const child = ThreadId.make("omitted-child");
      const projection = {
        thread: {
          id: child,
          forkedFrom:
            relationshipToParent === "fork"
              ? { type: "run", threadId: parent, runId: "source-run" }
              : null,
          lineage: { rootThreadId: parent, parentThreadId: parent, relationshipToParent },
        },
        subagents: [],
        contextTransfers: [],
      } as never;
      const graph = deriveThreadRelationshipGraph({ threads: [], projection });
      expect(immediateThreadRelationships(graph, child)).toEqual([
        expect.objectContaining({
          threadId: parent,
          edge: expect.objectContaining({
            sourceThreadId: parent,
            targetThreadId: child,
            kind: relationshipToParent,
          }),
        }),
      ]);
      expect(resolveMergeBackTargetThreadId(projection)).toBe(
        relationshipToParent === "fork" ? parent : null,
      );
    },
  );

  it("combines subagent and transfer edges with archived shell state", () => {
    const parent = ThreadId.make("thread-parent");
    const child = ThreadId.make("thread-child");
    const transferTarget = ThreadId.make("thread-transfer");
    const graph = deriveThreadRelationshipGraph({
      threads: [
        {
          id: parent,
          title: "Parent",
          status: "completed",
          archivedAt: null,
          forkedFrom: null,
          lineage: { rootThreadId: parent, parentThreadId: null, relationshipToParent: null },
        },
        {
          id: child,
          title: "Subagent",
          status: "completed",
          archivedAt: "2026-06-24T00:00:00.000Z",
          forkedFrom: null,
          lineage: {
            rootThreadId: parent,
            parentThreadId: parent,
            relationshipToParent: "subagent",
          },
        },
      ] as never,
      projection: {
        thread: { id: parent },
        subagents: [{ childThreadId: child, status: "completed" }],
        contextTransfers: [
          {
            sourceThreadId: child,
            targetThreadId: transferTarget,
            status: "completed",
          },
        ],
      } as never,
    });

    expect(graph.nodes.get(child)?.thread?.archivedAt).not.toBeNull();
    expect(graph.nodes.get(transferTarget)?.missing).toBe(true);
    expect(graph.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sourceThreadId: parent,
          targetThreadId: child,
          kind: "subagent",
        }),
        expect.objectContaining({
          sourceThreadId: child,
          targetThreadId: transferTarget,
          kind: "transfer",
        }),
      ]),
    );
  });

  it("resolves merge-back only for forks and prefers the recorded fork source", () => {
    const source = ThreadId.make("thread-source");
    const fallbackParent = ThreadId.make("thread-parent");
    const fork = ThreadId.make("thread-fork");

    expect(
      resolveMergeBackTargetThreadId({
        thread: {
          id: fork,
          forkedFrom: { type: "run", threadId: source, runId: "run-source" },
          lineage: {
            rootThreadId: source,
            parentThreadId: fallbackParent,
            relationshipToParent: "fork",
          },
        },
      } as never),
    ).toBe(source);
    expect(
      resolveMergeBackTargetThreadId({
        thread: {
          id: fork,
          forkedFrom: null,
          lineage: {
            rootThreadId: source,
            parentThreadId: fallbackParent,
            relationshipToParent: "fork",
          },
        },
      } as never),
    ).toBe(fallbackParent);
    expect(
      resolveMergeBackTargetThreadId({
        thread: {
          id: fork,
          forkedFrom: null,
          lineage: {
            rootThreadId: source,
            parentThreadId: fallbackParent,
            relationshipToParent: "subagent",
          },
        },
      } as never),
    ).toBeNull();
  });
});

const current = ThreadId.make("thread-current");

describe("web thread lineage ordering", () => {
  it("prefers a newer pending follow-up over a completed task, but keeps a running task over a queued follow-up stamped later", () => {
    const childA = ThreadId.make("thread-child-followup");
    const childB = ThreadId.make("thread-child-running");
    const earlier = DateTime.makeUnsafe("2026-06-01T10:00:00.000Z");
    const later = DateTime.makeUnsafe("2026-06-01T10:05:00.000Z");

    const selected = selectLatestSubagentsByChildThread([
      {
        id: "pending-after-completed",
        childThreadId: childA,
        status: "pending",
        startedAt: null,
        updatedAt: later,
      },
      {
        id: "completed-older",
        childThreadId: childA,
        status: "completed",
        startedAt: earlier,
        updatedAt: earlier,
      },
      {
        id: "queued-behind-running",
        childThreadId: childB,
        status: "pending",
        startedAt: later,
        updatedAt: later,
      },
      {
        id: "still-running",
        childThreadId: childB,
        status: "running",
        startedAt: earlier,
        updatedAt: earlier,
      },
    ]);

    expect(selected.get(childA)?.id).toBe("pending-after-completed");
    expect(selected.get(childB)?.id).toBe("still-running");

    const graph = deriveThreadRelationshipGraph({
      threads: [],
      projection: {
        thread: {
          id: current,
          forkedFrom: null,
          lineage: { rootThreadId: current, parentThreadId: null, relationshipToParent: null },
        },
        subagents: [
          {
            childThreadId: childA,
            status: "pending",
            startedAt: null,
            updatedAt: later,
          },
          {
            childThreadId: childA,
            status: "completed",
            startedAt: earlier,
            updatedAt: earlier,
          },
          {
            childThreadId: childB,
            status: "pending",
            startedAt: later,
            updatedAt: later,
          },
          {
            childThreadId: childB,
            status: "running",
            startedAt: earlier,
            updatedAt: earlier,
          },
        ],
        contextTransfers: [],
      } as never,
    });
    expect(graph.edges).toEqual([
      {
        sourceThreadId: current,
        targetThreadId: childA,
        kind: "subagent",
        status: "pending",
      },
      {
        sourceThreadId: current,
        targetThreadId: childB,
        kind: "subagent",
        status: "running",
      },
    ]);
  });
});
