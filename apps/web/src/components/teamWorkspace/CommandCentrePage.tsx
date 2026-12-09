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
import { useTeamWorkspace, type TeamMachine } from "../../state/teamWorkspace";
import { formatCompactDateTimeTimestamp, formatElapsedDurationLabel } from "../../timestampFormat";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { SidebarInset } from "../ui/sidebar";
import { Button } from "../ui/button";
import { useNavigateToMainApp } from "../sidebar/mainAppLocation";
import { CommandCentreMap } from "./CommandCentreMap";
import { CommandCentrePager, useCommandCentrePagination } from "./CommandCentrePager";
import { COMMAND_CENTRE_TIMELINE_PAGE_SIZE, CommandCentreTimeline } from "./CommandCentreTimeline";
import { buildTimeline } from "./commandCentreTimelineLogic";
import { useCommandCentreMute } from "./useCommandCentreAttention";
import { TeamUsageSummary } from "./TeamUsage";
import { rowSpendsUsage, usageOwnerForRow } from "./teamUsageInUse";
import { providerName } from "./teamUsageParts";
import {
  buildCommandCentreActivity,
  type ActivityStatus,
  type CommandCentreActivityRow,
} from "./commandCentreActivity";
import { useOpenTeamThread } from "./teamWorkspacePresentation";

type TimestampFormat = Parameters<typeof formatCompactDateTimeTimestamp>[1];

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
  machines,
  timestampFormat,
  now,
}: {
  title: string;
  rows: readonly CommandCentreActivityRow[];
  machines: readonly TeamMachine[];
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
          const spender =
            row.lastSeen === null && rowSpendsUsage(row) ? usageOwnerForRow(row, machines) : null;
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
                  {spender ? (
                    <span className="font-medium">
                      {gt`uses ${{ person: spender.personName }} · ${{ provider: providerName(spender.driver) }}`}
                    </span>
                  ) : null}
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
          className="mx-auto grid gap-3 px-3 py-3 @min-[62rem]:h-full @min-[62rem]:min-h-[30rem] @min-[62rem]:grid-cols-[minmax(13rem,1fr)_minmax(0,2.6fr)_minmax(17rem,1.3fr)] @min-[62rem]:grid-rows-[minmax(0,1fr)_min(34dvh,var(--command-timeline-height))] @min-[62rem]:gap-4 @min-[62rem]:px-4"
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
              machines={team.machines}
              timestampFormat={timestampFormat}
              now={now}
            />
            <ActivityGroup
              title={gt`Running now`}
              rows={running}
              machines={team.machines}
              timestampFormat={timestampFormat}
              now={now}
            />
            <ActivityGroup
              title={gt`Recent`}
              rows={recent}
              machines={team.machines}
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
              <div className="border-t border-border/65">
                <TeamUsageSummary />
              </div>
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
