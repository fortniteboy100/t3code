import type { TeamWorkspaceModel } from "@t3tools/client-runtime/team-workspace";
import type { TeamThreadRef } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { settleFailure, type CommandCentreActivityRow } from "./commandCentreActivity";
import { modelFamily } from "./commandCentreMapLogic";

export const HOUR = 3_600_000;
const TIMELINE_WINDOW = 6 * HOUR;

type Run = {
  readonly key: string;
  readonly agent: string;
  readonly title: string | null;
  readonly ref: TeamThreadRef;
  readonly model: string | null;
  readonly start: number;
  readonly end: number;
  readonly failure?: { readonly failedAt: string | null };
};

export function bucketTimeline(runs: Iterable<Run>, now: number) {
  const start = now - TIMELINE_WINDOW;
  const lanes = new Map<
    string,
    {
      title: string | null;
      ref: TeamThreadRef;
      bars: Array<
        Run & {
          track: number;
          left: number;
          width: number;
          family: ReturnType<typeof modelFamily>;
        }
      >;
      ends: number[];
    }
  >();
  for (const run of [...runs].sort((a, b) => a.start - b.start || a.key.localeCompare(b.key))) {
    if (run.end < start || run.start > now || run.end < run.start) continue;
    const lane = lanes.get(run.agent) ?? { title: run.title, ref: run.ref, bars: [], ends: [] };
    const free = lane.ends.findIndex((end) => end < run.start);
    const track = free < 0 ? lane.ends.length : free;
    lane.ends[track] = run.end;
    const clippedStart = Math.max(start, run.start);
    lane.bars.push({
      ...run,
      track,
      family: modelFamily(run.model),
      left: ((clippedStart - start) / TIMELINE_WINDOW) * 100,
      width: ((Math.min(now, run.end) - clippedStart) / TIMELINE_WINDOW) * 100,
    });
    lanes.set(run.agent, lane);
  }
  return [...lanes].map(([key, { title, ref, bars, ends }]) => ({
    key,
    title,
    ref,
    bars,
    tracks: ends.length,
  }));
}

export function buildTimeline(
  model: TeamWorkspaceModel,
  rows: readonly CommandCentreActivityRow[],
  now: number,
) {
  const runs = new Map<string, Run>();
  for (const node of model.byKey.values()) {
    const { thread } = node;
    const history = thread.activityHistory ?? [];
    const latestRun = thread.activityRun ?? history[0];
    const matchesLatest = (run: (typeof history)[number]) =>
      latestRun !== undefined &&
      (latestRun.runId !== undefined
        ? run.runId === latestRun.runId
        : run.runId === undefined && DateTime.Equivalence(run.startedAt, latestRun.startedAt));
    const recordedRuns =
      latestRun?.status === "failed" && !history.some(matchesLatest)
        ? [...history, latestRun]
        : history;
    for (const run of recordedRuns) {
      const key = JSON.stringify([node.key, run.runId ?? DateTime.toEpochMillis(run.startedAt)]);
      // Only the latest run has the error and stop metadata needed to classify failures.
      const failure =
        run.status === "failed" && thread.status === "failed" && matchesLatest(run)
          ? settleFailure(run.status, thread, run.completedAt)
          : null;
      const start = DateTime.toEpochMillis(run.startedAt);
      runs.set(key, {
        key,
        agent: node.key,
        title: node.thread.title,
        ref: node.ref,
        model: run.model.executed ?? run.model.requested,
        start,
        end: run.completedAt ? DateTime.toEpochMillis(run.completedAt) : now,
        ...(failure?.status === "failed" ? { failure: { failedAt: failure.failedAt } } : {}),
      });
    }
  }
  for (const row of rows) {
    if (row.delegatedOnly) continue;
    const start = DateTime.toEpochMillis(row.startedAt);
    const key = JSON.stringify([row.agentKey, row.runId ?? start]);
    runs.set(key, {
      key,
      agent: row.agentKey,
      title: row.title,
      ref: row.ref,
      model: row.model.executed ?? row.model.requested,
      start,
      end: row.completedAt || row.lastSeen ? row.elapsedUntil : now,
      ...(row.status === "failed" ? { failure: { failedAt: row.failedAt } } : {}),
    });
  }
  return bucketTimeline(runs.values(), now);
}
