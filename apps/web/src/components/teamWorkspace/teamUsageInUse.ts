import { ProviderDriverKind } from "@t3tools/contracts";

import type { TeamMachine } from "../../state/teamWorkspace";
import type { CommandCentreActivityRow } from "./commandCentreActivity";
import { modelFamily } from "./commandCentreMapLogic";

const driverByFamily = {
  Claude: ProviderDriverKind.make("claudeAgent"),
  Codex: ProviderDriverKind.make("codex"),
  Gemini: ProviderDriverKind.make("gemini"),
} as const;

/** The provider account a model spends, or null for a model outside the three team providers. */
export function usageDriverForModel(model: string | null): ProviderDriverKind | null {
  const family = modelFamily(model);
  return family === "other" ? null : driverByFamily[family];
}

export const usageInUseKey = (personId: string, driver: ProviderDriverKind) =>
  JSON.stringify([personId, driver]);

type UsageRow = Pick<
  CommandCentreActivityRow,
  "kind" | "status" | "model" | "machine" | "lastSeen" | "delegatedOnly" | "masterKey"
>;
type UsageMachine = Pick<TeamMachine, "label" | "state" | "stale" | "operator">;

export interface UsageOwner {
  readonly personId: string;
  readonly personName: string;
  readonly driver: ProviderDriverKind;
}

/**
 * Whose account a row spends: the owner of the PC it runs on, on the model's provider. Null when
 * the PC, its owner or the model's provider is unknown (nothing is guessed).
 */
export function usageOwnerForRow(
  row: Pick<UsageRow, "model" | "machine">,
  machines: readonly UsageMachine[],
): UsageOwner | null {
  const driver = usageDriverForModel(row.model.executed ?? row.model.requested);
  if (driver === null || row.machine === null) return null;
  const onPc = machines.filter((machine) => machine.label === row.machine);
  const operator = onPc[0]?.operator;
  // Two PCs sharing a label could belong to different people: say nothing.
  if (!operator || onPc.some((machine) => machine.operator?.id !== operator.id)) return null;
  return { personId: operator.id, personName: operator.name, driver };
}

/**
 * Queued or running tasks spend usage; a chat only while a turn runs. Waiting, finished and
 * stopped work does not, nor does work that was only delegated onward.
 */
export function rowSpendsUsage(row: Pick<UsageRow, "kind" | "status" | "delegatedOnly">) {
  if (row.delegatedOnly) return false;
  return row.kind === "master"
    ? row.status === "running"
    : row.status === "running" || row.status === "queued";
}

/** The rows spending an account right now (online PC, owner and provider known), with whose. */
function spendingRows(rows: readonly UsageRow[], machines: readonly UsageMachine[]) {
  const spending: { readonly row: UsageRow; readonly key: string }[] = [];
  for (const row of rows) {
    if (row.lastSeen !== null || !rowSpendsUsage(row)) continue;
    const owner = usageOwnerForRow(row, machines);
    const machine = machines.find((candidate) => candidate.label === row.machine);
    if (!owner || machine?.state !== "connected" || machine.stale) continue;
    spending.push({ row, key: usageInUseKey(owner.personId, owner.driver) });
  }
  return spending;
}

function tally(keys: Iterable<string>) {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return counts;
}

/** Tasks and chats spending each person's provider account right now, keyed by usageInUseKey. */
export function countUsageInUse(
  rows: readonly UsageRow[],
  machines: readonly UsageMachine[],
): ReadonlyMap<string, number> {
  return tally(spendingRows(rows, machines).map(({ key }) => key));
}

/**
 * The same counts for each master's whole subtree (the master's own turn plus its nested and
 * cross-PC tasks), keyed by the master's thread key. A master's rows share its `masterKey`.
 */
export function countUsageInUseByMaster(
  rows: readonly UsageRow[],
  machines: readonly UsageMachine[],
): ReadonlyMap<string, ReadonlyMap<string, number>> {
  const keysByMaster = new Map<string, string[]>();
  for (const { row, key } of spendingRows(rows, machines)) {
    if (row.masterKey === null) continue;
    keysByMaster.set(row.masterKey, [...(keysByMaster.get(row.masterKey) ?? []), key]);
  }
  return new Map([...keysByMaster].map(([master, keys]) => [master, tally(keys)]));
}
