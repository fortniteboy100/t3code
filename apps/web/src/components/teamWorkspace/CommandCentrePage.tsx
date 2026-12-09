import { PROVIDER_DISPLAY_NAMES, type TeamId, type TeamUsageReading } from "@t3tools/contracts";
import { isUsageReadingStale } from "@t3tools/shared/usageLimits";
import * as DateTime from "effect/DateTime";
import type { CSSProperties } from "react";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  ActivityIcon,
  ArrowLeftIcon,
  ArrowUpRightIcon,
  GaugeIcon,
  MessageCircleIcon,
  MonitorIcon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react";

import { isElectron } from "../../env";
import { useNowMinute } from "../../hooks/useNowMinute";
import { usePrimarySettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { useTeamUsage, useTeamWorkspace, type TeamMachine } from "../../state/teamWorkspace";
import {
  formatCompactDateTimeTimestamp,
  formatElapsedDurationLabel,
  formatFullTimestamp,
} from "../../timestampFormat";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { SidebarInset } from "../ui/sidebar";
import { Button } from "../ui/button";
import { useNavigateToMainApp } from "../sidebar/mainAppLocation";
import { CommandCentreMap } from "./CommandCentreMap";
import { CommandCentrePager, useCommandCentrePagination } from "./CommandCentrePager";
import { COMMAND_CENTRE_TIMELINE_PAGE_SIZE, CommandCentreTimeline } from "./CommandCentreTimeline";
import { buildTimeline } from "./commandCentreTimelineLogic";
import { useCommandCentreMute } from "./useCommandCentreAttention";
import { barColor } from "../usage/UsageLimits";
import {
  buildCommandCentreActivity,
  type ActivityStatus,
  type CommandCentreActivityRow,
} from "./commandCentreActivity";
import { useOpenTeamThread } from "./teamWorkspacePresentation";

type TimestampFormat = Parameters<typeof formatFullTimestamp>[1];

const panel = "min-w-0 rounded-xl border border-border/80 bg-card text-card-foreground";
const heading = "flex items-center gap-2.5 px-4 py-3.5 text-sm font-semibold";
const subheading = "text-xs font-semibold text-muted-foreground";
const statusCopy = {
  queued: msg("Queued"),
  running: msg("Running"),
  waiting: msg("Waiting for input"),
  done: msg("Done"),
  failed: msg("Failed"),
  stopped: msg("Stopped"),
} satisfies Record<ActivityStatus, string>;
const statusStyle: Record<ActivityStatus, string> = {
  queued: "bg-muted text-muted-foreground",
  running: "bg-success/10 text-success",
  waiting: "bg-warning-surface text-warning-foreground",
  done: "bg-muted text-muted-foreground",
  failed: "bg-destructive/10 text-destructive-foreground",
  stopped: "bg-muted text-muted-foreground",
};

function ActivityGroup({
  title,
  rows,
  timestampFormat,
  now,
}: {
  title: string;
  rows: readonly CommandCentreActivityRow[];
  timestampFormat: TimestampFormat;
  now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const openThread = useOpenTeamThread();
  const page = useCommandCentrePagination(rows, 6);
  if (rows.length === 0) return null;
  return (
    <section aria-label={title} className="border-t border-border/65 px-4 pt-3 pb-1">
      <h3 className={subheading}>{title}</h3>
      <ul className="mt-1 divide-y divide-border/55">
        {page.items.map((row) => {
          const requested = row.model.requested;
          const model =
            row.model.executed ??
            (requested ? gt`${{ model: requested }} (requested)` : gt`Model unavailable`);
          const machine = row.machine ?? gt`Unknown PC`;
          const person = row.person?.name ?? gt`No owner recorded`;
          const elapsed = formatElapsedDurationLabel(
            DateTime.formatIso(row.startedAt),
            row.elapsedUntil,
            m,
          );
          const lastSeenIso = row.lastSeen ? DateTime.formatIso(row.lastSeen) : null;
          const lastSeen = lastSeenIso
            ? formatCompactDateTimeTimestamp(lastSeenIso, timestampFormat, now)
            : null;
          const title = row.title ?? gt`Delegated task`;
          return (
            <li key={row.key}>
              <button
                type="button"
                onClick={() => openThread(row.ref)}
                className="-mx-2 grid w-[calc(100%+1rem)] gap-1.5 rounded-md px-2 py-2.5 text-left hover:bg-accent/55 focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="min-w-0 flex-1 wrap-anywhere text-sm font-medium leading-snug">
                    {title}
                    <ArrowUpRightIcon
                      aria-hidden
                      className="ms-1 inline size-3 align-text-bottom text-muted-foreground"
                    />
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-2xs font-medium",
                      row.possiblyStalled
                        ? statusStyle.waiting
                        : row.lastSeen && row.status === "running"
                          ? statusStyle.done
                          : statusStyle[row.status],
                    )}
                  >
                    {row.kind === "master" && row.status === "waiting"
                      ? gt`Needs you`
                      : row.kind === "master" && row.status === "running"
                        ? gt`Working`
                        : row.possiblyStalled
                          ? gt`Possibly stalled`
                          : m(statusCopy[row.status])}
                  </span>
                </span>
                <span className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                  <span className="min-w-0 wrap-anywhere">{model}</span>
                  <span aria-hidden>·</span>
                  <span className="tabular-nums">{elapsed}</span>
                  {row.possiblyStalled ? <span>{m(statusCopy[row.status])}</span> : null}
                </span>
                <span className="flex flex-wrap gap-x-2 gap-y-0.5 text-2xs text-muted-foreground">
                  {row.kind === "master" ? (
                    <span>{gt`Master chat`}</span>
                  ) : row.master !== null ? (
                    <span>{gt`Master · ${{ master: row.master }}`}</span>
                  ) : row.parent !== null ? (
                    <span>{gt`From ${{ parent: row.parent }}`}</span>
                  ) : (
                    <span>{gt`Master unavailable`}</span>
                  )}
                  <span aria-hidden>·</span>
                  <span>{person}</span>
                  {row.assignee ? (
                    <span>{gt`Assigned to ${{ name: row.assignee.name }}`}</span>
                  ) : null}
                  <span aria-hidden>·</span>
                  <span className="inline-flex items-center gap-1">
                    <MonitorIcon aria-hidden className="size-3 shrink-0" /> {machine}
                  </span>
                  {lastSeen && lastSeenIso ? (
                    <time className="text-warning" dateTime={lastSeenIso}>
                      {gt`Last seen ${{ time: lastSeen }}`}
                    </time>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <CommandCentrePager pagination={page} />
    </section>
  );
}

function UsageWindow({
  label,
  reading,
  stale,
  color,
  timestampFormat,
}: {
  label: string;
  reading: TeamUsageReading | null;
  stale: boolean;
  color: string;
  timestampFormat: TimestampFormat;
}) {
  const gt = useGT();
  if (reading === null) {
    return (
      <div className="text-xs">
        <div className="font-medium">{label}</div>
        <div className="text-muted-foreground">{gt`Unavailable`}</div>
      </div>
    );
  }
  const used = Math.round(reading.usedPercent);
  const checkedAt = formatFullTimestamp(reading.checkedAt, timestampFormat);
  const resetsAt = reading.resetsAt ? formatFullTimestamp(reading.resetsAt, timestampFormat) : null;
  return (
    <div className="min-w-0 text-xs">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <span className="font-medium">{label}</span>
        <span className="tabular-nums">{gt`${{ used }}% used`}</span>
      </div>
      <div aria-hidden className="my-1.5 h-1 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full"
          style={{ width: `${used}%`, backgroundColor: color }}
        />
      </div>
      <div className="flex flex-wrap gap-x-2 text-2xs leading-snug text-muted-foreground tabular-nums">
        {reading.resetsAt && resetsAt ? (
          <time dateTime={reading.resetsAt}>{gt`Resets ${{ resetsAt }}`}</time>
        ) : (
          <span>{gt`Reset time unavailable`}</span>
        )}
        <time dateTime={reading.checkedAt}>{gt`Checked ${{ checkedAt }}`}</time>
        {stale ? <span className="text-warning">{gt`Stale reading`}</span> : null}
      </div>
    </div>
  );
}

function MachineUsage({
  machine,
  teamId,
  timestampFormat,
  now,
}: {
  machine: TeamMachine;
  teamId: TeamId;
  timestampFormat: TimestampFormat;
  now: number;
}) {
  const gt = useGT();
  const { summary, stale, loading } = useTeamUsage(machine, teamId);
  return (
    <section className="grid gap-3 border-t border-border/65 px-4 py-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold">
            {machine.operator?.name ?? machine.label}
          </h3>
          <span className="block truncate text-2xs text-muted-foreground">{machine.label}</span>
        </div>
        <span
          className={cn(
            "shrink-0 text-2xs",
            machine.state === "connected" ? "text-muted-foreground" : "text-warning",
          )}
        >
          {machine.state === "connected"
            ? gt`Online`
            : machine.state === "connecting"
              ? gt`Connecting…`
              : gt`Offline`}
        </span>
      </div>
      {summary?.providers.length ? (
        summary.providers.map(({ driver, session, weekly }) => (
          <div key={driver} className="grid gap-2 rounded-lg border border-border/65 px-3 py-2.5">
            <h4 className="text-xs font-semibold">{PROVIDER_DISPLAY_NAMES[driver] ?? driver}</h4>
            <div className="grid grid-cols-2 gap-3">
              <UsageWindow
                label={gt`5-hour`}
                reading={session}
                stale={
                  stale ||
                  (session !== null && (session.stale || isUsageReadingStale(session, now)))
                }
                color={barColor(driver)}
                timestampFormat={timestampFormat}
              />
              <UsageWindow
                label={gt`Weekly`}
                reading={weekly}
                stale={
                  stale || (weekly !== null && (weekly.stale || isUsageReadingStale(weekly, now)))
                }
                color={barColor(driver)}
                timestampFormat={timestampFormat}
              />
            </div>
          </div>
        ))
      ) : (
        <p className="text-xs text-muted-foreground">
          {loading ? gt`Reading cached usage…` : gt`Usage readings unavailable.`}
        </p>
      )}
    </section>
  );
}

export function CommandCentrePage() {
  const gt = useGT();
  const team = useTeamWorkspace(true);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const minute = Date.parse(`${useNowMinute()}Z`);
  const now = Math.max(
    minute,
    ...team.machines.flatMap((machine) =>
      machine.observedAt ? [DateTime.toEpochMillis(machine.observedAt)] : [],
    ),
  );
  const { attention, running, recent, liveTotal, rows } = buildCommandCentreActivity(
    team.model,
    team.machines,
    now,
  );
  const openThread = useOpenTeamThread();
  const returnToChat = useNavigateToMainApp();
  const [muted, setMuted] = useCommandCentreMute();
  const lanes = buildTimeline(team.model, rows, now);
  const timelineHeight = Math.max(
    132,
    54 + Math.min(lanes.length, COMMAND_CENTRE_TIMELINE_PAGE_SIZE) * 34,
  );
  const soundLabel = muted ? gt`Unmute attention sound` : gt`Mute attention sound`;
  const pageTitle = gt`Command centre`;
  const teamId = team.home?.teamId;
  return (
    <SidebarInset
      {...workspaceAreaProps("command-centre", 1, pageTitle)}
      role="main"
      className="h-dvh min-h-0 min-w-0"
    >
      <WorkspacePageHeader
        electron={isElectron}
        className="border-b"
        style={{ paddingInlineStart: "var(--workspace-titlebar-content-left)" }}
      >
        <Button variant="ghost" size="sm" onClick={() => void returnToChat()}>
          <ArrowLeftIcon aria-hidden />
          <T>Back to chats</T>
        </Button>
        <h1 className="truncate text-base font-semibold">{pageTitle}</h1>
        {team.home ? (
          <span className="truncate text-xs text-muted-foreground">{team.home.teamName}</span>
        ) : null}
        <Button
          variant="ghost"
          size="icon-sm"
          className="ms-auto"
          aria-label={soundLabel}
          onClick={() => setMuted(!muted)}
        >
          {muted ? <VolumeXIcon aria-hidden /> : <Volume2Icon aria-hidden />}
        </Button>
      </WorkspacePageHeader>
      <div className="@container scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div
          className="mx-auto grid gap-3 px-3 py-3 @min-[62rem]:h-full @min-[62rem]:min-h-[30rem] @min-[62rem]:grid-cols-[minmax(13rem,1fr)_minmax(0,3fr)_minmax(13rem,1fr)] @min-[62rem]:grid-rows-[minmax(0,1fr)_min(34dvh,var(--command-timeline-height))] @min-[62rem]:gap-4 @min-[62rem]:px-4"
          style={{ "--command-timeline-height": `${timelineHeight}px` } as CSSProperties}
        >
          <CommandCentreMap
            model={team.model}
            machines={team.machines}
            rows={rows}
            count={liveTotal}
            now={now}
            onOpen={openThread}
            className="@min-[62rem]:col-start-2 @min-[62rem]:row-start-1"
          />
          <CommandCentreTimeline
            lanes={lanes}
            now={now}
            onOpen={openThread}
            className="@min-[62rem]:col-span-full @min-[62rem]:row-start-2"
          />
          <section
            aria-label={gt`Running now / Recent`}
            className={cn(
              panel,
              "@min-[62rem]:col-start-1 @min-[62rem]:row-start-1 @min-[62rem]:min-h-0 @min-[62rem]:overflow-y-auto @min-[62rem]:overscroll-contain",
            )}
          >
            <h2 className={heading}>
              <ActivityIcon aria-hidden className="size-4 text-muted-foreground" />
              <T>Running now / Recent</T>
              <span className="ms-auto rounded-full bg-muted px-2 py-0.5 text-2xs font-medium text-muted-foreground tabular-nums">
                {gt`${{ count: liveTotal }} live`}
              </span>
            </h2>
            <ActivityGroup
              title={gt`Needs attention`}
              rows={attention}
              timestampFormat={timestampFormat}
              now={now}
            />
            <ActivityGroup
              title={gt`Running now`}
              rows={running}
              timestampFormat={timestampFormat}
              now={now}
            />
            <ActivityGroup
              title={gt`Recent`}
              rows={recent}
              timestampFormat={timestampFormat}
              now={now}
            />
            {attention.length + running.length + recent.length === 0 ? (
              <p className="border-t px-4 py-4 text-sm text-muted-foreground">
                {!team.homeLoaded
                  ? gt`Reading team activity…`
                  : teamId === undefined
                    ? gt`Set up the Team workspace to see activity here.`
                    : gt`No delegated tasks or active master chats.`}
              </p>
            ) : null}
          </section>
          <div className="flex min-w-0 flex-col gap-4 @min-[62rem]:col-start-3 @min-[62rem]:row-start-1 @min-[62rem]:min-h-0 @min-[62rem]:overflow-y-auto @min-[62rem]:overscroll-contain">
            <section aria-label={gt`Usage`} className={cn(panel, "flex-1")}>
              <h2 className={heading}>
                <GaugeIcon aria-hidden className="size-4 text-muted-foreground" />
                <T>Usage</T>
              </h2>
              {teamId === undefined ? (
                <p className="border-t px-4 py-4 text-sm text-muted-foreground">{gt`Usage readings unavailable.`}</p>
              ) : (
                team.machines.map((machine) => (
                  <MachineUsage
                    key={machine.environmentId}
                    machine={machine}
                    teamId={teamId}
                    timestampFormat={timestampFormat}
                    now={now}
                  />
                ))
              )}
            </section>
            <section aria-label={gt`Team chat`} className={panel}>
              <h2 className={heading}>
                <MessageCircleIcon aria-hidden className="size-4 text-muted-foreground" />
                <T>Team chat</T>
                <span className="ms-auto text-xs font-normal text-muted-foreground">
                  <T>Coming next</T>
                </span>
              </h2>
            </section>
          </div>
        </div>
      </div>
    </SidebarInset>
  );
}
