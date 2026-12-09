import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import {
  PROVIDER_DISPLAY_NAMES,
  type EnvironmentId,
  type ProviderDriverKind,
  type ServerProviderUsageWindow,
} from "@t3tools/contracts";
import { collectLimitAccounts } from "@t3tools/shared/usageLimits";
import { useGT } from "gt-react";
import { useState } from "react";

import { usePrimarySettings } from "../../hooks/useSettings";
import { environmentPresentations } from "../../state/presentation";
import { formatCompactDateTimeTimestamp } from "../../timestampFormat";
import { providerClients } from "../settings/providerDriverMeta";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { barColor } from "../usage/usageProviders";
import { UsageOrb } from "../usage/UsageOrb";
import {
  ComposerUsageStrip,
  MasterUsageGrid,
  stripAccountFromPerson,
  type UsageStripAccount,
} from "../teamWorkspace/ComposerUsageStrip";
import { useDisplayedTeamUsage } from "../teamWorkspace/teamUsageData";
import { providerColor, providerName } from "../teamWorkspace/teamUsageParts";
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

/**
 * Under the composer: the usage accounts this chat's next prompt can spend. With a team it is each
 * person's account for the chat's provider, the PC owner's marked; without one, the local account.
 */
export function ChatUsageIndicator({
  driver,
  environmentId,
  threadKey,
  running,
}: {
  readonly driver: ProviderDriverKind | null;
  readonly environmentId: EnvironmentId | null;
  /** The chat's team thread key, to tell whether it is a master chat. */
  readonly threadKey: string | null;
  /** A turn is running in this chat. */
  readonly running: boolean;
}) {
  const team = useDisplayedTeamUsage();
  const owner = team && environmentId ? team.ownerByEnvironment.get(environmentId) : undefined;
  const provider = team && driver ? team.providers.find((entry) => entry.driver === driver) : null;
  if (team && owner && threadKey !== null && team.masters.has(threadKey)) {
    return (
      <div className="@container shrink-0 ps-(--workspace-gutter-start) pe-(--workspace-gutter-end) pt-1.5 pb-1">
        <MasterUsageGrid
          providers={team.providers}
          inUse={team.inUseByMaster.get(threadKey)}
          ownerId={owner.id}
          ownDriver={driver}
          running={running}
        />
      </div>
    );
  }
  if (!team || !driver || !owner || !provider) {
    return <LocalChatUsageIndicator driver={driver} running={running} />;
  }
  const accounts = provider.people.map((person) => {
    const mine = person.id === owner.id;
    return stripAccountFromPerson(person, {
      provider: providerName(driver),
      driver,
      color: providerColor(driver),
      mine,
      live: Math.max(person.inUse ?? 0, mine && running ? 1 : 0),
    });
  });
  return (
    <div className="@container shrink-0 ps-(--workspace-gutter-start) pe-(--workspace-gutter-end) pb-1">
      <ComposerUsageStrip accounts={accounts} />
    </div>
  );
}

function LocalChatUsageIndicator({
  driver,
  running,
}: {
  readonly driver: ProviderDriverKind | null;
  readonly running: boolean;
}) {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const gt = useGT();
  const [now] = useState(Date.now);
  const limits = collectChatUsageLimits(collectLimitAccounts(presentations));
  const own = driver ? limits.find((limit) => limit.driver === driver) : undefined;
  const account: UsageStripAccount | null = driver
    ? {
        id: driver,
        person: null,
        provider: providerName(driver),
        driver,
        color: providerColor(driver),
        mine: true,
        live: running ? 1 : 0,
        session: own?.windows.session?.usedPercent ?? null,
        weekly: own?.windows.weekly?.usedPercent ?? null,
        stale: false,
      }
    : null;
  if (limits.length === 0 && !account) return null;

  return (
    <div className="@container flex shrink-0 flex-col gap-1 ps-(--workspace-gutter-start) pe-(--workspace-gutter-end) pb-1">
      {account ? <ComposerUsageStrip accounts={[account]} /> : null}
      <div className="flex flex-wrap justify-end gap-1">
        {limits.map(({ driver: limitDriver, windows, used }, index) => {
          if (limitDriver === driver) return null;
          const name =
            providerClients.get(limitDriver)?.label ??
            PROVIDER_DISPLAY_NAMES[limitDriver] ??
            limitDriver;
          const color = barColor(limitDriver, FALLBACK_COLORS[index]);
          return (
            <SharedTooltipTrigger
              key={limitDriver}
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
              <UsageOrb used={used} color={color} />
            </SharedTooltipTrigger>
          );
        })}
      </div>
    </div>
  );
}
