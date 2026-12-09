import type { TeamWorkspaceModel } from "@t3tools/client-runtime/team-workspace";
import type { TeamThreadRef } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import type { CommandCentreActivityRow } from "./commandCentreActivity";
import { modelFamily } from "./commandCentreMapLogic";

export const HOUR = 3_600_000;
export const TIMELINE_WINDOW = 6 * HOUR;

type Run = {
  readonly key: string;
  readonly agent: string;
  readonly title: string | null;
  readonly ref: TeamThreadRef;
  readonly model: string | null;
  readonly start: number;
  readonly end: number;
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
    for (const run of node.thread.activityHistory ?? []) {
      const key = JSON.stringify([node.key, run.runId]);
      const start = DateTime.toEpochMillis(run.startedAt);
      runs.set(key, {
        key,
        agent: node.key,
        title: node.thread.title,
        ref: node.ref,
        model: run.model.executed ?? run.model.requested,
        start,
        end: run.completedAt ? DateTime.toEpochMillis(run.completedAt) : now,
      });
    }
  }
  for (const row of rows) {
    if (row.delegatedOnly) continue;
    const key = row.runId ? JSON.stringify([row.agentKey, row.runId]) : row.key;
    runs.set(key, {
      key,
      agent: row.agentKey,
      title: row.title,
      ref: row.ref,
      model: row.model.executed ?? row.model.requested,
      start: DateTime.toEpochMillis(row.startedAt),
      end: row.completedAt || row.lastSeen ? row.elapsedUntil : now,
    });
  }
  return bucketTimeline(runs.values(), now);
}
