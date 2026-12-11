import { useAtomValue } from "@effect/atom-react";
import type { TeamWorkspaceModel } from "@t3tools/client-runtime/team-workspace";
import type { TeamThreadRef } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import { msg, useGT, useMessages } from "gt-react";
import { ArrowRightLeftIcon } from "lucide-react";
import { useEffect, useId, useRef } from "react";

import { usePrimarySettings } from "../../hooks/useSettings";
import { useClearFailedStatus } from "../../hooks/useThreadActions";
import { cn } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import type { TeamMachine } from "../../state/teamWorkspace";
import { formatCompactDateTimeTimestamp, formatElapsedDurationLabel } from "../../timestampFormat";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { ActivityStatus, CommandCentreActivityRow } from "./commandCentreActivity";
import {
  groupCommandCentreTasks,
  modelColors,
  modelFamily,
  taskMotion,
} from "./commandCentreMapLogic";
import { childPixels, masterPixels, pixelText } from "./commandCentrePixels";
import { commandCentreRowMenuProps, failureContextMenuProps } from "./failureContextMenu";

const statusCopy = {
  idle: msg("Idle"),
  queued: msg("Queued"),
  running: msg("Working"),
  waiting: msg("Needs you"),
  done: msg("Done"),
  failed: msg("Failed"),
  paused: msg("Paused: usage limit"),
  stopped: msg("Stopped"),
} satisfies Record<ActivityStatus | "idle", string>;
const clearedCopy = msg("Cleared");
const otherCompanyCopy = msg("Other");

const statusColors = {
  idle: "text-arcade-muted",
  queued: "text-arcade-muted",
  running: "text-arcade-green",
  waiting: "text-arcade-time",
  done: "text-arcade-green",
  failed: "text-arcade-failed",
  paused: "text-arcade-time",
  stopped: "text-arcade-muted",
} satisfies Record<keyof typeof statusCopy, string>;

type OpenThread = (ref: TeamThreadRef) => void;
type Dismiss = (rows: readonly CommandCentreActivityRow[]) => void;

const tileGrid =
  "grid grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] content-start gap-3";

function MachineStatus({ machine, now }: { machine: TeamMachine; now: number }) {
  const gt = useGT();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const online = machine.state === "connected" && !machine.stale;
  return (
    <div className="min-w-0 space-y-1">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <span
          aria-hidden
          className={
            online ? "size-2 shrink-0 bg-arcade-online" : "size-2 shrink-0 bg-arcade-offline"
          }
        />
        <span className="truncate">{machine.label}</span>
      </h3>
      {online ? (
        <DiskSpace machine={machine} />
      ) : (
        <div className="text-arcade-muted">
          {machine.observedAt
            ? gt`Last seen ${{ time: formatCompactDateTimeTimestamp(DateTime.formatIso(machine.observedAt), timestampFormat, now) }}`
            : gt`Offline`}
        </div>
      )}
    </div>
  );
}

function DiskSpace({ machine }: { machine: TeamMachine }) {
  const gt = useGT();
  const result = useAtomValue(
    serverEnvironment.liveHostResources({ environmentId: machine.environmentId, input: {} }),
  );
  const bytes = Option.getOrNull(AsyncResult.value(result))?.diskFreeBytes;
  return (
    <div className="text-arcade-green">
      {bytes == null
        ? gt`Online`
        : gt`Online · ${{ space: Math.round(bytes / 1024 ** 3) }} GiB free`}
    </div>
  );
}

function AgentSprite({ master = false }: { master?: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox={master ? "-9 -10 18 20" : "-6 -6 12 12"}
      shapeRendering="crispEdges"
      className={`shrink-0 fill-current ${master ? "size-7" : "size-5"}`}
    >
      <path d={master ? masterPixels : childPixels} />
      <path d={master ? "M-4-3h8v4h-8z" : "M-2-1h4v2h-4z"} className="fill-black" />
    </svg>
  );
}

function TaskRow({
  row,
  now,
  onOpen,
  onDismiss,
}: {
  row: CommandCentreActivityRow;
  now: number;
  onOpen: OpenThread;
  onDismiss: Dismiss;
}) {
  const gt = useGT();
  const m = useMessages();
  const clearFailedStatus = useClearFailedStatus();
  const model = row.model.executed ?? row.model.requested;
  const family = modelFamily(model);
  const color = modelColors[family];
  const label = m(row.cleared ? clearedCopy : statusCopy[row.status]);
  const offline = row.lastSeen !== null;
  const remote = row.ref.environmentId !== row.origin.environmentId;
  const recentlyUpdated = now - DateTime.toEpochMillis(row.updatedAt) <= 2 * 60_000;
  const motion = offline ? "still" : taskMotion(row.status, !recentlyUpdated);
  const title = row.title ?? gt`Delegated task`;
  const elapsed = formatElapsedDurationLabel(
    DateTime.formatIso(row.startedAt),
    row.elapsedUntil,
    m,
  );
  return (
    <li className="flex min-w-0" {...commandCentreRowMenuProps(row, clearFailedStatus, onDismiss)}>
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              onClick={() => onOpen(row.ref)}
              className="grid min-h-28 w-full min-w-0 content-start gap-2 border border-arcade-divider bg-arcade-card p-3 hover:border-arcade-cyan focus-visible:outline-2 focus-visible:outline-arcade-cyan"
            />
          }
        >
          <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <span className="flex items-center gap-2">
              <span data-motion={motion} className="command-task-signal" style={{ color }}>
                <AgentSprite />
              </span>
              <span
                data-testid="model-company"
                className="border px-1.5 py-0.5 text-2xs font-semibold"
                style={{ color, borderColor: color }}
              >
                {family === "other" ? m(otherCompanyCopy) : family}
              </span>
            </span>
            <span className={`flex items-center gap-1 text-xs ${statusColors[row.status]}`}>
              <span aria-hidden className="size-1.5 bg-current" />
              {label}
            </span>
          </span>
          <span className="text-sm leading-snug font-medium wrap-anywhere text-arcade-text">
            {title}
          </span>
          {remote && row.machine ? (
            <span className="flex items-start gap-1 text-xs text-arcade-cyan">
              <ArrowRightLeftIcon aria-hidden className="mt-0.5 size-3 shrink-0" />
              <span>
                {gt`Runs on ${{ machine: row.machine }}`}
                {offline ? <span className="text-arcade-muted"> · {gt`Offline`}</span> : null}
              </span>
            </span>
          ) : null}
          {row.parent && row.parent !== row.master ? (
            <span className="text-xs text-arcade-muted">{gt`From ${{ parent: row.parent }}`}</span>
          ) : null}
        </TooltipTrigger>
        <TooltipPopup>
          <div>
            <strong className="block">{title}</strong>
            <span>
              {model ?? gt`Model unavailable`} · {label} · {elapsed}
            </span>
            {row.master ? (
              <span className="block">{gt`Master · ${{ master: row.master }}`}</span>
            ) : null}
            {offline ? <span className="block">{gt`Offline`}</span> : null}
          </div>
        </TooltipPopup>
      </Tooltip>
    </li>
  );
}

function MasterGroup({
  group,
  now,
  onOpen,
  onDismiss,
}: {
  group: ReturnType<typeof groupCommandCentreTasks>["masters"][number];
  now: number;
  onOpen: OpenThread;
  onDismiss: Dismiss;
}) {
  const gt = useGT();
  const m = useMessages();
  const clearFailedStatus = useClearFailedStatus();
  const { node, activity, tasks } = group;
  const titleId = useId();
  const status = activity?.status ?? "idle";
  const completed = tasks.filter((task) => task.status === "done").length;
  return (
    <article aria-labelledby={titleId} className="grid gap-3">
      <h4
        {...failureContextMenuProps(
          activity?.status === "failed" ? activity : null,
          clearFailedStatus,
        )}
      >
        <button
          type="button"
          onClick={() => onOpen(node.ref)}
          className="flex w-full items-start gap-2 border border-current/65 bg-arcade-card px-3 py-2 text-start hover:border-current focus-visible:outline-2"
        >
          <AgentSprite master />
          <span className="min-w-0 flex-1">
            <span id={titleId} className="block text-sm font-semibold wrap-anywhere">
              {node.thread.title}
            </span>
            {tasks.length > 0 ? (
              <span className="block text-xs text-arcade-muted">
                {gt`${{ completed }} of ${{ total: tasks.length }} tasks complete`}
              </span>
            ) : null}
          </span>
          <span className={`shrink-0 pt-0.5 text-xs ${statusColors[status]}`}>
            {m(statusCopy[status])}
          </span>
        </button>
      </h4>
      {tasks.length > 0 ? (
        <ul className={`command-task-branches ${tileGrid}`}>
          {tasks.map((row) => (
            <TaskRow key={row.key} row={row} now={now} onOpen={onOpen} onDismiss={onDismiss} />
          ))}
        </ul>
      ) : null}
    </article>
  );
}

function MachineGroups({
  machine,
  index,
  masters,
  unassigned,
  now,
  onOpen,
  onDismiss,
}: {
  machine: TeamMachine;
  index: number;
  masters: ReturnType<typeof groupCommandCentreTasks>["masters"];
  unassigned: readonly CommandCentreActivityRow[];
  now: number;
  onOpen: OpenThread;
  onDismiss: Dismiss;
}) {
  const gt = useGT();
  const online = machine.state === "connected" && !machine.stale;
  const accent = index % 2 === 0 ? "text-arcade-cyan" : "text-arcade-amber";
  return (
    <section
      aria-label={machine.label}
      className={`flex min-w-0 flex-col border border-current/30 ${accent}`}
    >
      <header className="border-b border-current/25 bg-arcade-card px-4 py-3 text-xs">
        <MachineStatus machine={machine} now={now} />
      </header>
      <div
        className={`grid flex-1 content-start gap-6 p-4 ${online ? "" : "[&_button]:opacity-70"}`}
      >
        {masters.length > 0 ? (
          <section aria-label={gt`Masters`} className="grid gap-6">
            {masters.map((group) => (
              <MasterGroup
                key={group.node.key}
                group={group}
                now={now}
                onOpen={onOpen}
                onDismiss={onDismiss}
              />
            ))}
          </section>
        ) : null}
        {unassigned.length > 0 ? (
          <section>
            <h3 className="mb-3 text-xs font-semibold text-arcade-muted">{gt`Master unavailable`}</h3>
            <ul className={tileGrid}>
              {unassigned.map((row) => (
                <TaskRow key={row.key} row={row} now={now} onOpen={onOpen} onDismiss={onDismiss} />
              ))}
            </ul>
          </section>
        ) : null}
        {masters.length + unassigned.length === 0 ? (
          <p className="px-1 py-2 text-xs text-arcade-muted">{gt`No delegated tasks or active master chats.`}</p>
        ) : null}
      </div>
    </section>
  );
}

export function CommandCentreMap({
  model,
  machines,
  rows,
  count,
  now,
  onOpen,
  onDismiss,
  className,
}: {
  model: TeamWorkspaceModel;
  machines: readonly TeamMachine[];
  rows: readonly CommandCentreActivityRow[];
  count: number;
  now: number;
  onOpen: OpenThread;
  onDismiss: Dismiss;
  className?: string;
}) {
  const gt = useGT();
  const m = useMessages();
  const panel = useRef<HTMLElement>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pauses CSS activity indicators while the page is hidden.
  useEffect(() => {
    const root = panel.current;
    const syncVisibility = () => root?.toggleAttribute("data-paused", document.hidden);
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => document.removeEventListener("visibilitychange", syncVisibility);
  }, []);
  const { masters, unassigned } = groupCommandCentreTasks(model, rows);
  const order = (machine: TeamMachine) => {
    if (/^matthew$/i.test(machine.operator?.name ?? "")) return 0;
    if (/^george$/i.test(machine.operator?.name ?? "")) return 1;
    return 2;
  };
  const ordered = [...machines].sort(
    (a, b) => order(a) - order(b) || a.label.localeCompare(b.label),
  );
  const score = String(count).padStart(3, "0");
  return (
    <section
      ref={panel}
      aria-label={gt`Agent map`}
      className={cn(
        "command-task-panel @container flex min-h-0 min-w-0 flex-col border-2 border-arcade-border bg-arcade-screen text-arcade-text",
        className,
      )}
    >
      <header className="flex items-center justify-between gap-4 border-b border-arcade-divider bg-arcade-screen px-4 py-3">
        <h2 className="text-sm font-semibold text-arcade-cyan">{gt`Delegated work`}</h2>
        <div
          className="flex items-center gap-2 text-arcade-yellow"
          aria-label={gt`${{ count }} live tasks`}
        >
          <svg
            aria-hidden
            shapeRendering="crispEdges"
            viewBox={`0 0 ${score.length * 24 - 6} 30`}
            className="h-5 fill-current"
          >
            <path d={pixelText(score, 6)} />
          </svg>
          <span aria-hidden className="text-xs font-semibold">{gt`Live tasks`}</span>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div
          className={cn(
            "grid min-h-full gap-4 p-4",
            ordered.length > 1 && "@min-[34rem]:grid-cols-2",
          )}
        >
          {ordered.map((machine, index) => (
            <MachineGroups
              key={machine.environmentId}
              machine={machine}
              index={index}
              masters={masters.filter(
                ({ node }) => node.ref.environmentId === machine.environmentId,
              )}
              unassigned={unassigned.filter(
                (row) => row.ref.environmentId === machine.environmentId,
              )}
              now={now}
              onOpen={onOpen}
              onDismiss={onDismiss}
            />
          ))}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-x-4 gap-y-1 border-t border-arcade-divider px-4 py-2 text-xs">
        {(Object.keys(modelColors) as Array<keyof typeof modelColors>).map((family) => (
          <span key={family} className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2" style={{ backgroundColor: modelColors[family] }} />
            {family === "other" ? m(msg("Other")) : family}
          </span>
        ))}
      </div>
    </section>
  );
}
