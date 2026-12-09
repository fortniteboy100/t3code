import type { TeamUsageReading } from "@t3tools/contracts";

const MINUTE = 60_000;
const HISTORY_AGE_MS = 90 * MINUTE;
const MIN_SAMPLE_SPAN_MS = 5 * MINUTE;
export const USAGE_HISTORY_LIMIT = 12;

export type UsageSample = Pick<TeamUsageReading, "usedPercent" | "checkedAt" | "resetsAt">;
export type UsageForecast =
  | { readonly kind: "runs-out"; readonly at: number }
  | { readonly kind: "before-reset-safe" };

export const TEAM_USAGE_WINDOWS = ["session", "weekly"] as const;
export type TeamUsageWindowKind = (typeof TEAM_USAGE_WINDOWS)[number];

function sameUsageWindow(left: UsageSample, right: UsageSample): boolean {
  return (
    left.resetsAt !== undefined &&
    right.resetsAt !== undefined &&
    Date.parse(left.resetsAt) === Date.parse(right.resetsAt)
  );
}

export function recordUsageSample(
  history: readonly UsageSample[],
  reading: UsageSample,
): readonly UsageSample[] {
  const checkedAt = Date.parse(reading.checkedAt);
  const latest = history.at(-1);
  if (!Number.isFinite(checkedAt) || (latest && checkedAt < Date.parse(latest.checkedAt))) {
    return history;
  }
  const { usedPercent, resetsAt } = reading;
  const sample: UsageSample = { usedPercent, checkedAt: reading.checkedAt, resetsAt };
  if (!latest || !sameUsageWindow(latest, sample) || latest.usedPercent > usedPercent) {
    return [sample];
  }
  if (checkedAt === Date.parse(latest.checkedAt)) {
    return latest.usedPercent === usedPercent ? history : [...history.slice(0, -1), sample];
  }
  return [
    ...history.filter((entry) => checkedAt - Date.parse(entry.checkedAt) <= HISTORY_AGE_MS),
    sample,
  ].slice(-USAGE_HISTORY_LIMIT);
}

export function forecastUsage(
  history: readonly UsageSample[],
  reading: UsageSample,
  now: number,
): UsageForecast | null {
  const samples = recordUsageSample(history, reading);
  const first = samples[0];
  const latest = samples.at(-1);
  const checkedAt = Date.parse(reading.checkedAt);
  const resetsAt = Date.parse(reading.resetsAt ?? "");
  if (
    !first ||
    !latest ||
    Date.parse(latest.checkedAt) !== checkedAt ||
    !Number.isFinite(resetsAt) ||
    resetsAt <= Math.max(now, checkedAt) ||
    now - checkedAt > HISTORY_AGE_MS
  ) {
    return null;
  }
  const duration = checkedAt - Date.parse(first.checkedAt);
  if (duration < MIN_SAMPLE_SPAN_MS) return null;
  if (reading.usedPercent >= 100) return { kind: "runs-out", at: checkedAt };
  const spend = reading.usedPercent - first.usedPercent;
  if (spend <= 0) return { kind: "before-reset-safe" };

  const at = Math.max(now, checkedAt + ((100 - reading.usedPercent) * duration) / spend);
  return at < resetsAt ? { kind: "runs-out", at } : { kind: "before-reset-safe" };
}

export interface UsageWindowView {
  readonly reading: TeamUsageReading | null;
  readonly stale: boolean;
  readonly forecast: UsageForecast | null;
}

export interface PersonUsageView {
  readonly id: string;
  readonly name: string;
  /** Tasks and chats spending this account right now (see teamUsageInUse). */
  readonly inUse?: number;
  readonly windows: Readonly<Record<TeamUsageWindowKind, UsageWindowView>>;
}

const NEAR_LIMIT = 85;

function windowRisk(window: UsageWindowView) {
  return (
    !window.stale &&
    window.reading !== null &&
    (window.reading.usedPercent >= NEAR_LIMIT || window.forecast?.kind === "runs-out")
  );
}

function usablePercent(window: UsageWindowView): number | null {
  return window.stale ? null : (window.reading?.usedPercent ?? null);
}

export function mostUsageHeadroom(
  people: readonly PersonUsageView[],
  kind: TeamUsageWindowKind,
): string | null {
  const compared = people
    .flatMap((person) => {
      const used = usablePercent(person.windows[kind]);
      return used === null ? [] : [{ id: person.id, used }];
    })
    .sort((left, right) => left.used - right.used);
  const [best, next] = compared;
  return best && next && best.used < next.used ? best.id : null;
}

export function usageHandoffHint(people: readonly PersonUsageView[]) {
  const risks = people
    .flatMap((person) =>
      TEAM_USAGE_WINDOWS.flatMap((kind) => {
        const window = person.windows[kind];
        return windowRisk(window) && window.reading
          ? [
              {
                id: person.id,
                name: person.name,
                kind,
                used: window.reading.usedPercent,
                reason: window.reading.usedPercent >= NEAR_LIMIT ? "usage" : "forecast",
              },
            ]
          : [];
      }),
    )
    .sort((left, right) => right.used - left.used);

  for (const risk of risks) {
    const alternatives = people
      .flatMap((person) => {
        const used = usablePercent(person.windows[risk.kind]);
        if (
          person.id === risk.id ||
          used === null ||
          TEAM_USAGE_WINDOWS.some((kind) => windowRisk(person.windows[kind]))
        ) {
          return [];
        }
        return [{ name: person.name, remaining: 100 - used }];
      })
      .sort((left, right) => right.remaining - left.remaining);
    const alternative = alternatives[0];
    if (alternative) return { risk, alternative };
  }
  return null;
}

/** The most constrained window's percent, from current readings when there are any. */
export function personUsedPercent(person: PersonUsageView) {
  const available = TEAM_USAGE_WINDOWS.map((kind) => person.windows[kind]).filter(
    (window) => window.reading !== null,
  );
  const current = available.filter((window) => !window.stale);
  const shown = current.length ? current : available;
  return {
    used: shown.length
      ? Math.max(...shown.map((window) => window.reading?.usedPercent ?? 0))
      : null,
    stale: current.length === 0 && available.length > 0,
  };
}
