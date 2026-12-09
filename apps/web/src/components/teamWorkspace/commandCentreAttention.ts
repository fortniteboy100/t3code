import type { CommandCentreActivityRow } from "./commandCentreActivity";

type AttentionRow = Pick<
  CommandCentreActivityRow,
  "key" | "kind" | "status" | "ref" | "lastSeen" | "delegatedOnly"
>;
type AttentionState = {
  readonly observed: ReadonlySet<string>;
  readonly seen: ReadonlySet<string>;
};

export function collectAttention<Row extends AttentionRow>(
  previous: AttentionState,
  online: readonly string[],
  rows: readonly Row[],
) {
  const observed = new Set([...previous.observed, ...online]);
  const seen = new Set(previous.seen);
  const alerts: Row[] = [];
  for (const row of rows) {
    const environment = row.ref.environmentId;
    if (
      !online.includes(environment) ||
      row.lastSeen !== null ||
      row.kind !== "task" ||
      (row.status !== "failed" && row.status !== "waiting")
    )
      continue;
    const key = JSON.stringify([row.key, row.status]);
    if (seen.has(key)) continue;
    seen.add(key);
    if (previous.observed.has(environment)) alerts.push(row);
  }
  return { observed, seen, alerts };
}
