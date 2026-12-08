import {
  type ProviderDriverKind,
  type ServerProviderUsageLimits,
  type TeamId,
  type TeamProviderUsage,
  type TeamUsageReading,
  TeamWorkspaceError,
  type TeamWorkspaceUsageSummary,
} from "@t3tools/contracts";
import { isFiveHourUsageWindow, isUsageReadingStale } from "@t3tools/shared/usageLimits";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import type { ProviderRegistry } from "../provider/ProviderRegistry.ts";
import type { UsageLimitSources } from "../usage/UsageLimitSources.ts";
import type { TeamWorkspaceService } from "./TeamWorkspaceService.ts";

type ProviderUsage = { -readonly [K in keyof TeamProviderUsage]: TeamProviderUsage[K] };

export const getTeamUsageSummary = Effect.fn("TeamWorkspaceUsage.getSummary")(function* (
  team: Pick<TeamWorkspaceService["Service"], "getProfile">,
  registry: Pick<ProviderRegistry["Service"], "getProviders">,
  sources: Pick<UsageLimitSources["Service"], "current">,
  teamId: TeamId,
) {
  const { profile } = yield* team.getProfile();
  if (profile?.teamId !== teamId) {
    return yield* new TeamWorkspaceError({
      reason: "not_configured",
      message: "This machine has not joined that team.",
    });
  }

  const now = yield* Clock.currentTimeMillis;
  const providers = new Map<ProviderDriverKind, ProviderUsage>();
  const add = (
    driver: ProviderDriverKind,
    limits?: ServerProviderUsageLimits,
    sourceFailed = false,
  ) => {
    const usage: ProviderUsage = providers.get(driver) ?? { driver, session: null, weekly: null };
    if (limits !== undefined && !limits.needsUsageAccess) {
      for (const window of limits.windows) {
        const slot =
          window.kind === "weekly" ? "weekly" : isFiveHourUsageWindow(window) ? "session" : null;
        if (slot === null) continue;
        const figures = {
          usedPercent: window.usedPercent,
          ...(window.resetsAt === undefined ? {} : { resetsAt: window.resetsAt }),
          checkedAt: limits.checkedAt,
        };
        const stale =
          sourceFailed || limits.unavailable !== undefined || isUsageReadingStale(figures, now);
        const reading: TeamUsageReading = { ...figures, stale };
        const previous = usage[slot];
        if (
          previous === null ||
          (previous.stale && !stale) ||
          (previous.stale === stale &&
            (reading.usedPercent > previous.usedPercent ||
              (reading.usedPercent === previous.usedPercent &&
                reading.checkedAt > previous.checkedAt)))
        ) {
          usage[slot] = reading;
        }
      }
    }
    providers.set(driver, usage);
  };

  for (const provider of yield* registry.getProviders) {
    if (provider.enabled && provider.installed) add(provider.driver, provider.usageLimits);
  }
  for (const source of yield* sources.current) {
    for (const account of source.accounts) {
      add(account.driver, account.usageLimits, source.error !== undefined);
    }
  }
  return {
    providers: [...providers.values()].sort((a, b) => a.driver.localeCompare(b.driver)),
  } satisfies TeamWorkspaceUsageSummary;
});
