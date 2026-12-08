import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { PROVIDER_DISPLAY_NAMES, type ServerProviderUsageWindow } from "@t3tools/contracts";
import { collectLimitAccounts } from "@t3tools/shared/usageLimits";
import { useGT } from "gt-react";
import { useState } from "react";

import { usePrimarySettings } from "../../hooks/useSettings";
import { environmentPresentations } from "../../state/presentation";
import { formatCompactDateTimeTimestamp } from "../../timestampFormat";
import { providerClients } from "../settings/providerDriverMeta";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { barColor } from "../usage/UsageLimits";
import { collectChatUsageLimits } from "./ChatUsageIndicator.logic";

const FALLBACK_COLORS = [
  "var(--color-emerald-500)",
  "var(--color-amber-500)",
  "var(--color-fuchsia-500)",
];

function UsageWindow({
  label,
  window,
  timestampFormat,
  now,
}: {
  readonly label: string;
  readonly window: ServerProviderUsageWindow;
  readonly timestampFormat: Parameters<typeof formatCompactDateTimeTimestamp>[1];
  readonly now: number;
}) {
  const gt = useGT();
  const used = Math.round(window.usedPercent);
  const resetsAt = window.resetsAt
    ? formatCompactDateTimeTimestamp(window.resetsAt, timestampFormat, now)
    : "";
  return (
    <div>
      <div className="flex justify-between gap-4">
        <span>{label}</span>
        <span className="tabular-nums">{gt`${{ used }}% used`}</span>
      </div>
      {resetsAt && (
        <time className="block text-muted-foreground" dateTime={window.resetsAt}>
          {gt`Resets ${{ resetsAt }}`}
        </time>
      )}
    </div>
  );
}

export function ChatUsageIndicator() {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const gt = useGT();
  const [now] = useState(Date.now);
  const limits = collectChatUsageLimits(collectLimitAccounts(presentations));
  if (limits.length === 0) return null;

  return (
    <div className="flex shrink-0 flex-wrap justify-end gap-1 pe-(--workspace-gutter-end) pb-1">
      {limits.map(({ driver, windows, used }, index) => {
        const name = providerClients.get(driver)?.label ?? PROVIDER_DISPLAY_NAMES[driver] ?? driver;
        const color = barColor(driver, FALLBACK_COLORS[index]);
        return (
          <SharedTooltipTrigger
            key={driver}
            align="end"
            render={
              <Link
                to="/usage"
                search={{ metric: "limits" }}
                aria-label={gt`Open usage limits for ${{ name }}`}
                className="grid size-7 place-items-center rounded-full outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              />
            }
            label={
              <div className="grid gap-1.5 py-0.5">
                <strong className="font-semibold">{name}</strong>
                {windows.session && (
                  <UsageWindow
                    label={gt`5-hour`}
                    window={windows.session}
                    timestampFormat={timestampFormat}
                    now={now}
                  />
                )}
                {windows.weekly && (
                  <UsageWindow
                    label={gt`Weekly`}
                    window={windows.weekly}
                    timestampFormat={timestampFormat}
                    now={now}
                  />
                )}
                {!windows.session && !windows.weekly && windows.fallback && (
                  <UsageWindow
                    label={windows.fallback.label}
                    window={windows.fallback}
                    timestampFormat={timestampFormat}
                    now={now}
                  />
                )}
              </div>
            }
          >
            <span
              aria-hidden
              className="relative size-5 overflow-hidden rounded-full border border-current/55 bg-current/10"
              style={{ color }}
            >
              <span
                className="absolute inset-x-0 bottom-0 border-t border-current/50 bg-current/75"
                style={{ height: `${used}%`, borderTopWidth: used === 0 ? 0 : undefined }}
              />
            </span>
          </SharedTooltipTrigger>
        );
      })}
    </div>
  );
}
