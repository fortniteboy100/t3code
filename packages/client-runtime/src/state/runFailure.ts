import * as DateTime from "effect/DateTime";

/**
 * What a failed run really was. The provider's own structured reason decides: a usage or rate
 * limit is a pause, and a stop the user asked for, or a provider process killed by a signal (an
 * app restart, a task kill), is a stop. Only a small list of codes is read when the provider gave
 * no class; wording is never matched. Everything else stays a failure.
 */
export type RunFailureKind = "failed" | "paused" | "stopped";

export interface RunFailureReason {
  readonly lastErrorClass?: string | null | undefined;
  readonly lastErrorCode?: string | null | undefined;
  /** The user asked this run to stop. */
  readonly stopRequested?: boolean | null | undefined;
}

/** Codes providers report for a usage or rate limit when they leave the class unset. */
const USAGE_LIMIT_CODES: ReadonlySet<string> = new Set([
  "usage_limit",
  "rate_limited",
  "api_error_429",
]);
/** Codes for a provider process that was stopped from outside rather than one that crashed. */
const STOPPED_CODES: ReadonlySet<string> = new Set(["process_killed_by_signal"]);

export function classifyRunFailure(reason: RunFailureReason): RunFailureKind {
  const { lastErrorClass, lastErrorCode } = reason;
  if (lastErrorClass === "usage_limit") return "paused";
  if (lastErrorClass == null && lastErrorCode != null && USAGE_LIMIT_CODES.has(lastErrorCode)) {
    return "paused";
  }
  if (reason.stopRequested === true) return "stopped";
  if (lastErrorCode != null && STOPPED_CODES.has(lastErrorCode)) return "stopped";
  return "failed";
}

/**
 * Whether the user has already dealt with a failure: they opened the thread, or cleared it, at
 * or after the failure. With no visit recorded the failure is still unseen, and a failure that
 * cannot be dated is never hidden.
 */
export function isFailureAcknowledged(input: {
  readonly failedAt: string | null | undefined;
  readonly lastVisitedAt: string | null | undefined;
}): boolean {
  if (!input.lastVisitedAt) return false;
  const failedAtMs = Date.parse(input.failedAt ?? "");
  const visitedAtMs = Date.parse(input.lastVisitedAt);
  if (Number.isNaN(failedAtMs) || Number.isNaN(visitedAtMs)) return false;
  return visitedAtMs >= failedAtMs;
}

/**
 * The visit time that acknowledges a failure: now, but never before the failure itself, so a
 * clock running behind the host's still clears it. A later failure is later than this, and shows.
 */
export function failureClearVisitTime(failedAt: string | null | undefined, nowMs: number): string {
  const failedAtMs = Date.parse(failedAt ?? "");
  return DateTime.formatIso(
    DateTime.makeUnsafe(Number.isNaN(failedAtMs) ? nowMs : Math.max(nowMs, failedAtMs + 1)),
  );
}

/** What a delegated-work or lineage row can know about the chat behind it. */
export interface RelationshipFailureSource extends RunFailureReason {
  /** The chat's latest run status; only a failed run is reread. */
  readonly status?: string | null | undefined;
  /** When the latest run ended, or the closest time the chat records for it. */
  readonly failedAt?: DateTime.Utc | string | null | undefined;
  /** The last time the chat was opened or its failure cleared. */
  readonly lastVisitedAt?: DateTime.Utc | string | null | undefined;
}

const isoOrNull = (value: DateTime.Utc | string | null | undefined): string | null =>
  value === null || value === undefined
    ? null
    : typeof value === "string"
      ? value
      : DateTime.formatIso(value);

/**
 * Rereads a `failed` row status against its chat: a limit is `paused`, a stop is `interrupted`,
 * a failure already opened or cleared is `cleared`. Any other row is returned unchanged.
 */
export function settleRelationshipStatus(
  status: string | null,
  source: RelationshipFailureSource | null | undefined,
): string | null {
  if ((status !== "failed" && status !== "error") || source == null || source.status !== "failed") {
    return status;
  }
  const kind = classifyRunFailure(source);
  if (kind === "paused") return "paused";
  if (kind === "stopped") return "interrupted";
  return isFailureAcknowledged({
    failedAt: isoOrNull(source.failedAt),
    lastVisitedAt: isoOrNull(source.lastVisitedAt),
  })
    ? "cleared"
    : status;
}
