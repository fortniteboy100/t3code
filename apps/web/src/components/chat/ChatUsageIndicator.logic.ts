import type { ServerProvider, ServerProviderUsageWindow } from "@t3tools/contracts";
import type { LimitAccount } from "@t3tools/shared/usageLimits";

type UsageWindows = Partial<Record<"session" | "weekly" | "fallback", ServerProviderUsageWindow>>;

export function mostConstrainedUsagePercent(windows: UsageWindows): number {
  if (!windows.session && !windows.weekly) return windows.fallback?.usedPercent ?? 0;
  return Math.max(windows.session?.usedPercent ?? 0, windows.weekly?.usedPercent ?? 0);
}

export function collectChatUsageLimits(accounts: readonly LimitAccount[]) {
  const byDriver = new Map<ServerProvider["driver"], UsageWindows>();
  for (const { driver, limits } of accounts) {
    for (const window of limits.windows) {
      const { kind, windowDurationMins } = window;
      const isFiveHour =
        kind === "session" && (windowDurationMins === undefined || windowDurationMins === 300);
      const slot = kind === "weekly" || isFiveHour ? kind : "fallback";
      const windows = byDriver.get(driver) ?? {};
      const previous = windows[slot];
      if (previous === undefined || window.usedPercent > previous.usedPercent) {
        windows[slot] = window;
        byDriver.set(driver, windows);
      }
    }
  }
  return [...byDriver]
    .map(([driver, windows]) => ({ driver, windows, used: mostConstrainedUsagePercent(windows) }))
    .sort((left, right) => right.used - left.used || left.driver.localeCompare(right.driver))
    .slice(0, 3)
    .sort((left, right) => left.driver.localeCompare(right.driver));
}
