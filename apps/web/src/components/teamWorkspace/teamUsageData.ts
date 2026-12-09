import {
  ProviderDriverKind,
  type TeamId,
  type TeamUsageReading,
  TeamWorkspaceUsageSummary,
} from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { isUsageReadingStale } from "@t3tools/shared/usageLimits";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { AsyncResult, Atom } from "effect/reactivity";
import { createContext, use, useEffect } from "react";

import { useLocalStorage, readLocalStorageValue } from "../../hooks/useLocalStorage";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useStableCallback } from "../../hooks/useStableCallback";
import { environmentAtomList, environmentIdsKey } from "../../state/environmentAtomList";
import { usePrimaryEnvironmentId } from "../../state/environments";
import {
  teamWorkspaceEnvironment,
  useTeamWorkspace,
  type TeamMachine,
} from "../../state/teamWorkspace";
import { buildCommandCentreActivity } from "./commandCentreActivity";
import { countUsageInUse, countUsageInUseByMaster, usageInUseKey } from "./teamUsageInUse";
import {
  forecastUsage,
  recordUsageSample,
  type PersonUsageView,
  type TeamUsageWindowKind,
  type UsageWindowView,
} from "./teamUsage.logic";

const standardDrivers = ["claudeAgent", "codex", "gemini"].map((driver) =>
  ProviderDriverKind.make(driver),
);
const noProfile = Atom.make(null);
const noUsage = Atom.make([]);
const usageByTeam = Atom.family((teamId: TeamId) =>
  environmentAtomList("team-workspace:usage", (environmentId) =>
    teamWorkspaceEnvironment.usage({ environmentId, input: { teamId } }),
  ),
);

const ReadingSchema = TeamWorkspaceUsageSummary.fields.providers.value.fields.session.members[0];
const UsageSampleSchema = Schema.Struct({
  usedPercent: ReadingSchema.fields.usedPercent,
  checkedAt: ReadingSchema.fields.checkedAt,
  resetsAt: ReadingSchema.fields.resetsAt,
});
const HistorySchema = Schema.Record(Schema.String, Schema.Array(UsageSampleSchema));
const UsageCacheSchema = Schema.Record(
  Schema.String,
  Schema.Struct({ summary: TeamWorkspaceUsageSummary, history: HistorySchema }),
);
type UsageCache = typeof UsageCacheSchema.Type;
type UsageHistory = typeof HistorySchema.Type;
const emptyCache: UsageCache = {};
const noSummary = Schema.NullOr(TeamWorkspaceUsageSummary);

const machineUsageKey = (machine: TeamMachine) =>
  JSON.stringify([machine.environmentId, machine.operator?.id]);

const historyKey = (driver: ProviderDriverKind, kind: TeamUsageWindowKind) =>
  JSON.stringify([driver, kind]);

function updateHistory(history: UsageHistory, summary: TeamWorkspaceUsageSummary): UsageHistory {
  const next = { ...history };
  for (const { driver, session, weekly } of summary.providers) {
    for (const [kind, reading] of [
      ["session", session],
      ["weekly", weekly],
    ] as const) {
      if (reading === null || reading.stale) continue;
      const key = historyKey(driver, kind);
      next[key] = recordUsageSample(history[key] ?? [], reading);
    }
  }
  return next;
}

function buildWindow(
  reading: TeamUsageReading | null,
  cached: UsageCache[string] | undefined,
  driver: ProviderDriverKind,
  kind: TeamUsageWindowKind,
  unavailable: boolean,
  now: number,
): UsageWindowView {
  if (reading === null) return { reading, stale: false, forecast: null };
  const stale = unavailable || reading.stale || isUsageReadingStale(reading, now);
  const history = cached?.history[historyKey(driver, kind)] ?? [];
  return { reading, stale, forecast: stale ? null : forecastUsage(history, reading, now) };
}

function personMachines(machines: readonly TeamMachine[]) {
  const people = new Map<string, TeamMachine>();
  for (const machine of machines) {
    if (!machine.operator) continue;
    const id = machine.operator.id;
    const existing = people.get(id);
    if (!existing || (existing.state !== "connected" && machine.state === "connected")) {
      people.set(id, machine);
    }
  }
  return [...people.values()].sort((left, right) =>
    (left.operator?.name ?? left.label).localeCompare(right.operator?.name ?? right.label),
  );
}

export interface TeamUsageProviderView {
  readonly driver: ProviderDriverKind;
  readonly people: readonly PersonUsageView[];
}

export interface TeamUsageData {
  readonly now: number;
  /** Who owns each PC: the person whose account its chats and tasks spend. */
  readonly ownerByEnvironment: ReadonlyMap<string, { readonly id: string; readonly name: string }>;
  /** Thread keys of the chats marked as masters. */
  readonly masters: ReadonlySet<string>;
  /** What each master's subtree spends right now: master thread key -> usageInUseKey -> count. */
  readonly inUseByMaster: ReadonlyMap<string, ReadonlyMap<string, number>>;
  readonly providers: readonly TeamUsageProviderView[];
}

function useUsageCache(
  teamId: TeamId | undefined,
  machines: readonly TeamMachine[],
  results: readonly AsyncResult.AsyncResult<TeamWorkspaceUsageSummary, unknown>[],
) {
  const [cache, setCache] = useLocalStorage(
    "t3code:team-workspace:usage-history:" + (teamId ?? ""),
    emptyCache,
    UsageCacheSchema,
  );
  const snapshots = machines.map((machine, index) => {
    const result = results[index];
    return {
      machine,
      fresh: machine.state === "connected" && result?._tag === "Success" ? result.value : null,
    };
  });
  const snapshotKey = JSON.stringify(
    snapshots.map(({ machine, fresh }) => [machineUsageKey(machine), fresh]),
  );
  const save = useStableCallback(() => {
    if (teamId === undefined) return;
    setCache((previous) => {
      const next = { ...previous };
      for (const { machine, fresh } of snapshots) {
        const key = machineUsageKey(machine);
        const cached = previous[key];
        if (fresh) {
          next[key] = { summary: fresh, history: updateHistory(cached?.history ?? {}, fresh) };
        } else if (!cached) {
          const legacy = readLocalStorageValue(
            "t3code:team-workspace:usage:" + JSON.stringify([teamId, machine.environmentId]),
            null,
            noSummary,
          );
          if (legacy) next[key] = { summary: legacy, history: {} };
        }
      }
      return next;
    });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- persists latest samples so forecasts and stale readings survive app restarts.
  useEffect(save, [snapshotKey, save]);
  return cache;
}

export function useTeamUsageData(): TeamUsageData | null {
  const primaryId = usePrimaryEnvironmentId();
  const profile = useAtomValue(
    primaryId
      ? teamWorkspaceEnvironment.profile({ environmentId: primaryId, input: {} })
      : noProfile,
  );
  const hasTeam = profile !== null && Option.getOrNull(AsyncResult.value(profile))?.profile != null;
  const workspace = useTeamWorkspace(true, hasTeam);
  const teamId = workspace.home?.teamId;
  const machines = personMachines(workspace.machines);
  const results = useAtomValue(
    teamId === undefined
      ? noUsage
      : usageByTeam(teamId)(environmentIdsKey(machines.map((machine) => machine.environmentId))),
  );
  const cache = useUsageCache(teamId, machines, results);
  const { rows } = buildCommandCentreActivity(workspace.model, workspace.machines, 0);
  const inUse = countUsageInUse(rows, workspace.machines);
  const now = Date.parse(useNowMinute() + "Z");
  if (teamId === undefined) return null;

  const accounts = machines.map((machine, index) => {
    const result = results[index];
    const cached = cache[machineUsageKey(machine)];
    const summary =
      (result ? Option.getOrNull(AsyncResult.value(result)) : null) ?? cached?.summary;
    return {
      machine,
      cached,
      unavailable: machine.state !== "connected" || result?._tag !== "Success",
      providers: new Map(summary?.providers.map((usage) => [usage.driver, usage])),
    };
  });
  const drivers = new Set(standardDrivers);
  for (const account of accounts) {
    for (const [driver, usage] of account.providers) {
      if (usage.session || usage.weekly) drivers.add(driver);
    }
  }
  return {
    now,
    masters: new Set(
      [...workspace.model.byKey.values()]
        .filter((node) => node.thread.team?.master === true)
        .map((node) => node.key),
    ),
    inUseByMaster: countUsageInUseByMaster(rows, workspace.machines),
    ownerByEnvironment: new Map(
      workspace.machines.flatMap((machine) =>
        machine.operator ? [[machine.environmentId, machine.operator] as const] : [],
      ),
    ),
    providers: [...drivers].map((driver) => ({
      driver,
      people: accounts.map(({ machine, cached, unavailable, providers }) => {
        const provider = providers.get(driver);
        const id = machine.operator?.id ?? machine.environmentId;
        return {
          id,
          name: machine.operator?.name ?? machine.label,
          inUse: inUse.get(usageInUseKey(id, driver)) ?? 0,
          windows: {
            session: buildWindow(
              provider?.session ?? null,
              cached,
              driver,
              "session",
              unavailable,
              now,
            ),
            weekly: buildWindow(
              provider?.weekly ?? null,
              cached,
              driver,
              "weekly",
              unavailable,
              now,
            ),
          },
        };
      }),
    })),
  };
}

export const TeamUsageContext = createContext<TeamUsageData | null>(null);

export function useDisplayedTeamUsage() {
  return use(TeamUsageContext);
}
