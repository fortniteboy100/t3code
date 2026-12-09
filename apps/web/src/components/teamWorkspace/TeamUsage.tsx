import type { ProviderDriverKind } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { part, plural, T, useGT } from "gt-react";
import { GaugeIcon, PanelRightCloseIcon, PanelRightOpenIcon } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";

import { readLocalStorageValue, writeLocalStorageValue } from "../../hooks/useLocalStorage";
import { usePrimarySettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { formatCompactDateTimeTimestamp } from "../../timestampFormat";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { UsageOrb } from "../usage/UsageOrb";
import {
  mostUsageHeadroom,
  personUsedPercent,
  TEAM_USAGE_WINDOWS,
  usageHandoffHint,
  type PersonUsageView,
  type TeamUsageWindowKind,
  type UsageForecast,
  type UsageWindowView,
} from "./teamUsage.logic";
import {
  TeamUsageContext,
  useDisplayedTeamUsage,
  useTeamUsageData,
  type TeamUsageProviderView,
} from "./teamUsageData";
import { usageSeverityColor } from "./usageSeverity";
import { InUseBadge, InUseDot, providerColor, providerName, UsageBar } from "./teamUsageParts";

type TimestampFormat = Parameters<typeof formatCompactDateTimeTimestamp>[1];

const OPEN_STORAGE_KEY = "t3code:team-workspace:usage-widget-open";

function Forecast({
  forecast,
  timestampFormat,
  now,
}: {
  readonly forecast: UsageForecast | null;
  readonly timestampFormat: TimestampFormat;
  readonly now: number;
}) {
  const gt = useGT();
  if (!forecast) return null;
  if (forecast.kind === "before-reset-safe") {
    return <span>{gt`At this pace, won't run out before reset`}</span>;
  }
  const iso = new Date(forecast.at).toISOString();
  const time = formatCompactDateTimeTimestamp(iso, timestampFormat, now);
  return <time dateTime={iso}>{gt`At this pace, runs out ${{ time }}`}</time>;
}

function UsageWindow({
  kind,
  window,
  moreHeadroom = false,
  driver,
  timestampFormat,
  now,
  compact = false,
  tooltip = false,
  live = 0,
}: {
  readonly kind: TeamUsageWindowKind;
  readonly window: UsageWindowView;
  readonly moreHeadroom?: boolean;
  readonly driver: ProviderDriverKind;
  readonly timestampFormat: TimestampFormat;
  readonly now: number;
  readonly compact?: boolean;
  readonly tooltip?: boolean;
  /** Tasks and chats spending this account right now. */
  readonly live?: number;
}) {
  const gt = useGT();
  const label = kind === "session" ? gt`5-hour` : gt`Weekly`;
  const { reading, stale, forecast } = window;
  if (!reading) {
    return (
      <div className="min-w-0 text-2xs leading-snug">
        <div className="font-medium">{label}</div>
        <div className="mt-0.5 text-muted-foreground">{gt`Unavailable`}</div>
      </div>
    );
  }
  const used = Math.round(reading.usedPercent);
  const resetsAt = reading.resetsAt;
  return (
    <div className="min-w-0 text-2xs leading-snug">
      <div className="flex flex-wrap items-baseline justify-between gap-x-1 gap-y-0.5">
        <span className="font-medium text-muted-foreground">{label}</span>
        <span
          className={cn(
            "font-semibold tabular-nums",
            stale ? "text-muted-foreground" : moreHeadroom && "text-success",
          )}
        >
          {gt`${{ used }}% used`}
        </span>
      </div>
      {!tooltip ? (
        <UsageBar used={used} driver={driver} stale={stale} live={live} className="my-1" />
      ) : null}
      {stale ? <div className="font-medium text-warning">{gt`Stale reading`}</div> : null}
      {moreHeadroom ? (
        <div className={compact ? "sr-only" : "font-medium text-success"}>{gt`More headroom`}</div>
      ) : null}
      {compact ? null : (
        <div className="mt-0.5 grid gap-0.5 text-muted-foreground tabular-nums">
          {resetsAt ? (
            <time dateTime={resetsAt}>
              {gt`Resets ${{ resetsAt: formatCompactDateTimeTimestamp(resetsAt, timestampFormat, now) }}`}
            </time>
          ) : (
            <span>{gt`Reset time unavailable`}</span>
          )}
          <time dateTime={reading.checkedAt}>
            {gt`Checked ${{ checkedAt: formatCompactDateTimeTimestamp(reading.checkedAt, timestampFormat, now) }}`}
          </time>
          {tooltip ? (
            <Forecast forecast={forecast} timestampFormat={timestampFormat} now={now} />
          ) : null}
        </div>
      )}
    </div>
  );
}

function HandoffHint({ provider }: { readonly provider: TeamUsageProviderView }) {
  const gt = useGT();
  const hint = usageHandoffHint(provider.people);
  if (!hint) return null;
  const { risk, alternative } = hint;
  const window = risk.kind === "session" ? gt`5-hour` : gt`Weekly`;
  const used = Math.round(risk.used);
  const left = Math.floor(alternative.remaining);
  const person = risk.name;
  const teammate = alternative.name;
  return (
    <p className="rounded-md bg-warning-surface px-2 py-1.5 text-2xs leading-snug text-warning-foreground">
      {risk.reason === "forecast"
        ? gt`${{ person }} is on pace to run out (${{ window }}). ${{ teammate }} has ${{ left }}% left. Give the next task to ${{ teammate }}?`
        : gt`${{ person }} is at ${{ used }}% (${{ window }}). ${{ teammate }} has ${{ left }}% left. Give the next task to ${{ teammate }}?`}
    </p>
  );
}

function AccountTooltip({
  person,
  provider,
  timestampFormat,
  now,
  hint = false,
}: {
  readonly person: PersonUsageView;
  readonly provider: TeamUsageProviderView;
  readonly timestampFormat: TimestampFormat;
  readonly now: number;
  readonly hint?: boolean;
}) {
  const gt = useGT();
  const inUse = person.inUse ?? 0;
  const color = providerColor(provider.driver);
  return (
    <div className="grid min-w-44 gap-2 py-1">
      <strong className="text-xs font-semibold">
        {person.name} · {providerName(provider.driver)}
      </strong>
      {inUse > 0 ? (
        <span className="flex items-center gap-1.5 text-2xs font-medium">
          <InUseDot color={color} />
          {gt`${plural({ count: inUse }, { one: part`In use: ${{ count: inUse }} task`, other: part`In use: ${{ count: inUse }} tasks` })}`}
        </span>
      ) : null}
      {TEAM_USAGE_WINDOWS.map((kind) => (
        <UsageWindow
          key={kind}
          kind={kind}
          window={person.windows[kind]}
          driver={provider.driver}
          timestampFormat={timestampFormat}
          now={now}
          tooltip
        />
      ))}
      {hint ? <HandoffHint provider={provider} /> : null}
    </div>
  );
}

export function TeamUsageSummary({ compact = false }: { readonly compact?: boolean }) {
  const team = useDisplayedTeamUsage();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const gt = useGT();
  if (!team?.providers[0]?.people.length) {
    return (
      <p className="px-3 py-3 text-xs text-muted-foreground">{gt`Usage readings unavailable.`}</p>
    );
  }

  return (
    <div className={cn("grid min-w-0 gap-2", compact ? "p-2" : "p-3")}>
      {team.providers.map((provider) => {
        const { driver, people } = provider;
        const color = providerColor(driver);
        const headroom = {
          session: mostUsageHeadroom(people, "session"),
          weekly: mostUsageHeadroom(people, "weekly"),
        };
        return (
          <section
            key={driver}
            className="grid min-w-0 gap-2 rounded-lg border border-border/75 bg-background/45 p-2.5"
          >
            <h3 className="flex items-center gap-2 text-xs font-semibold">
              <span
                aria-hidden
                className="size-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: color }}
              />
              {providerName(driver)}
            </h3>
            <div className="grid grid-cols-2 gap-x-2 gap-y-3">
              {people.map((person) => (
                <SharedTooltipTrigger
                  key={person.id}
                  side="left"
                  render={
                    <div
                      tabIndex={0}
                      className="row-span-3 grid min-w-0 grid-rows-subgrid rounded-sm border-s border-border/80 ps-2 focus-visible:outline-2 focus-visible:outline-ring"
                    />
                  }
                  label={
                    <AccountTooltip
                      person={person}
                      provider={provider}
                      timestampFormat={timestampFormat}
                      now={team.now}
                    />
                  }
                >
                  <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-1.5">
                    <h4 className="min-w-0 wrap-anywhere text-xs font-semibold">{person.name}</h4>
                    <InUseBadge count={person.inUse ?? 0} color={color} />
                  </div>
                  {TEAM_USAGE_WINDOWS.map((kind) => (
                    <UsageWindow
                      key={kind}
                      kind={kind}
                      window={person.windows[kind]}
                      moreHeadroom={headroom[kind] === person.id}
                      driver={driver}
                      timestampFormat={timestampFormat}
                      now={team.now}
                      compact={compact}
                      live={person.inUse ?? 0}
                    />
                  ))}
                </SharedTooltipTrigger>
              ))}
            </div>
            <HandoffHint provider={provider} />
          </section>
        );
      })}
    </div>
  );
}

export function TeamUsageWidget({ modal = false }: { readonly modal?: boolean }) {
  const gt = useGT();
  const team = useDisplayedTeamUsage();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const regionId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(() =>
    readLocalStorageValue(OPEN_STORAGE_KEY, false, Schema.Boolean),
  );
  if (!team) return null;

  const changeOpen = (value: boolean) => {
    setOpen(value);
    writeLocalStorageValue(OPEN_STORAGE_KEY, value, false, Schema.Boolean);
  };
  const toggleLabel = open ? gt`Collapse team usage` : gt`Expand team usage`;
  return (
    <aside
      aria-label={gt`Team usage`}
      className={cn(
        "flex min-h-0 shrink-0 flex-col border-s border-border bg-card text-card-foreground",
        !modal && "mt-(--workspace-controls-top) pt-(--workspace-topbar-height)",
        open ? "w-[min(240px,45vw)] xl:w-[264px]" : "w-9",
      )}
    >
      <div
        className={cn(
          "flex h-10 shrink-0 items-center border-b border-border/75",
          open ? "justify-between px-2" : "justify-center",
        )}
      >
        {open ? (
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <GaugeIcon aria-hidden className="size-4 text-muted-foreground" />
            <T>Team usage</T>
          </h2>
        ) : null}
        <SharedTooltipTrigger
          side="left"
          label={toggleLabel}
          render={
            <Button
              ref={toggleRef}
              variant="ghost"
              size="icon-sm"
              aria-label={toggleLabel}
              aria-expanded={open}
              aria-controls={regionId}
              onClick={() => changeOpen(!open)}
            />
          }
        >
          {open ? <PanelRightCloseIcon aria-hidden /> : <PanelRightOpenIcon aria-hidden />}
        </SharedTooltipTrigger>
      </div>
      <div id={regionId} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {open ? (
          <TeamUsageSummary compact />
        ) : (
          <div className="grid justify-items-center gap-1.5 py-2">
            {team.providers.map((provider) => (
              <div
                key={provider.driver}
                className="grid justify-items-center empty:hidden [&+div]:border-t [&+div]:border-border/75 [&+div]:pt-1.5"
              >
                {provider.people.map((person) => {
                  const label = gt`Usage for ${{ person: person.name }}, ${{ provider: providerName(provider.driver) }}`;
                  const { used, stale } = personUsedPercent(person);
                  const inUse = person.inUse ?? 0;
                  const color = providerColor(provider.driver);
                  return (
                    <SharedTooltipTrigger
                      key={person.id}
                      side="left"
                      label={
                        <AccountTooltip
                          person={person}
                          provider={provider}
                          timestampFormat={timestampFormat}
                          now={team.now}
                          hint
                        />
                      }
                      render={
                        <Button
                          variant="ghost"
                          size="icon-xs-pill"
                          aria-label={label}
                          onClick={() => {
                            toggleRef.current?.focus();
                            changeOpen(true);
                          }}
                        />
                      }
                    >
                      <span className={cn("relative", (stale || used === null) && "opacity-55")}>
                        {inUse > 0 ? (
                          <span
                            aria-hidden
                            className="absolute -inset-0.5 rounded-full border-2 motion-safe:animate-pulse"
                            style={{ borderColor: color, boxShadow: `0 0 6px ${color}` }}
                          />
                        ) : null}
                        <UsageOrb
                          used={used ?? 0}
                          color={color}
                          fill={usageSeverityColor(used ?? 0, provider.driver)}
                        >
                          {Array.from(person.name)[0]?.toLocaleUpperCase()}
                        </UsageOrb>
                      </span>
                    </SharedTooltipTrigger>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}

export function TeamUsageLayout({
  children,
  modalOpen,
}: {
  readonly children: ReactNode;
  readonly modalOpen: boolean;
}) {
  const team = useTeamUsageData();
  return (
    <TeamUsageContext value={team}>
      {children}
      {modalOpen ? null : <TeamUsageWidget />}
    </TeamUsageContext>
  );
}
