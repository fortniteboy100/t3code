import { useAtomValue } from "@effect/atom-react";
import {
  findTeamNode,
  teamThreadKey,
  type TeamNode,
  type TeamWorkspaceModel,
} from "@t3tools/client-runtime/team-workspace";
import type { TeamThreadRef } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import { msg, useGT, useMessages } from "gt-react";
import {
  ArrowRightLeftIcon,
  ArrowUpRightIcon,
  ChevronDownIcon,
  ChevronRightIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { usePrimarySettings } from "../../hooks/useSettings";
import { useClearFailedStatus } from "../../hooks/useThreadActions";
import { cn } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import type { TeamMachine } from "../../state/teamWorkspace";
import { formatCompactDateTimeTimestamp, formatElapsedDurationLabel } from "../../timestampFormat";
import type { ActivityStatus, CommandCentreActivityRow } from "./commandCentreActivity";
import {
  groupCommandCentreTasks,
  modelColors,
  modelFamily,
  splitMasterTasks,
  taskMotion,
} from "./commandCentreMapLogic";
import { childPixels, masterPixels, pixelText } from "./commandCentrePixels";
import { commandCentreRowMenuProps } from "./failureContextMenu";
import { useTeamRowMenu } from "./teamRowMenu";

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

type Group = ReturnType<typeof groupCommandCentreTasks>["masters"][number];

const rowBase =
  "flex w-full min-w-0 items-start gap-3 border-b border-arcade-divider px-3 py-2.5 text-start hover:bg-arcade-card focus-visible:outline-2 focus-visible:outline-arcade-cyan";

/** A delegated task as one open row: who runs it, how it is going, and its whole name. */
function TaskRowView({
  row,
  now,
  onOpen,
  menuProps,
}: {
  row: CommandCentreActivityRow;
  now: number;
  onOpen: OpenThread;
  menuProps: object | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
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
    <li className="flex min-w-0" {...menuProps}>
      <button type="button" onClick={() => onOpen(row.ref)} className={rowBase}>
        <span data-motion={motion} className="command-task-signal mt-0.5" style={{ color }}>
          <AgentSprite />
        </span>
        <span className="grid min-w-0 flex-1 gap-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span
              data-testid="model-company"
              className="border px-1.5 py-0.5 text-2xs font-semibold"
              style={{ color, borderColor: color }}
            >
              {family === "other" ? m(otherCompanyCopy) : family}
            </span>
            <span className={`flex items-center gap-1 ${statusColors[row.status]}`}>
              <span aria-hidden className="size-1.5 bg-current" />
              {label}
            </span>
            <span className="text-arcade-muted tabular-nums">{elapsed}</span>
            {model ? <span className="text-arcade-muted wrap-anywhere">{model}</span> : null}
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
        </span>
        <ArrowUpRightIcon aria-hidden className="mt-1 size-3.5 shrink-0 text-arcade-muted" />
      </button>
    </li>
  );
}

/** A row with a chat of its own gets the full chat menu; one without can only be cleared here. */
function TaskRow({
  row,
  node,
  now,
  onOpen,
  onDismiss,
}: {
  row: CommandCentreActivityRow;
  node: TeamNode | null;
  now: number;
  onOpen: OpenThread;
  onDismiss: Dismiss;
}) {
  const clearFailedStatus = useClearFailedStatus();
  if (node === null) {
    return (
      <TaskRowView
        row={row}
        now={now}
        onOpen={onOpen}
        menuProps={commandCentreRowMenuProps(row, clearFailedStatus, onDismiss)}
      />
    );
  }
  return <NodeTaskRow row={row} node={node} now={now} onOpen={onOpen} onDismiss={onDismiss} />;
}

function NodeTaskRow({
  row,
  node,
  now,
  onOpen,
  onDismiss,
}: {
  row: CommandCentreActivityRow;
  node: TeamNode;
  now: number;
  onOpen: OpenThread;
  onDismiss: Dismiss;
}) {
  const finished = !["queued", "running", "waiting"].includes(row.status);
  const { menuProps } = useTeamRowMenu(node, finished ? () => onDismiss([row]) : undefined);
  return <TaskRowView row={row} now={now} onOpen={onOpen} menuProps={menuProps} />;
}

function Tasks({
  rows,
  model,
  now,
  onOpen,
  onDismiss,
}: {
  rows: readonly CommandCentreActivityRow[];
  model: TeamWorkspaceModel;
  now: number;
  onOpen: OpenThread;
  onDismiss: Dismiss;
}) {
  return (
    <ul>
      {rows.map((row) => (
        <TaskRow
          key={row.key}
          row={row}
          // Only a task with a chat of its own: one without opens its parent, whose menu is not its.
          node={row.agentKey === teamThreadKey(row.ref) ? findTeamNode(model, row.ref) : null}
          now={now}
          onOpen={onOpen}
          onDismiss={onDismiss}
        />
      ))}
    </ul>
  );
}

function FinishedToggle({
  count,
  open,
  onToggle,
}: {
  count: number;
  open: boolean;
  onToggle: () => void;
}) {
  const gt = useGT();
  if (count === 0) return null;
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="flex w-full items-center gap-1.5 border-b border-arcade-divider px-3 py-2 text-start text-xs text-arcade-muted hover:text-arcade-text focus-visible:outline-2 focus-visible:outline-arcade-cyan"
    >
      {open ? (
        <ChevronDownIcon aria-hidden className="size-3.5" />
      ) : (
        <ChevronRightIcon aria-hidden className="size-3.5" />
      )}
      {open ? gt`Hide finished (${{ count }})` : gt`Show finished (${{ count }})`}
    </button>
  );
}

function MasterHeader({
  node,
  group,
  expanded,
  working,
  needsYou,
  finished,
  onToggle,
  onOpen,
}: {
  node: TeamNode;
  group: Group;
  expanded: boolean;
  working: number;
  needsYou: number;
  finished: number;
  onToggle: () => void;
  onOpen: OpenThread;
}) {
  const gt = useGT();
  const m = useMessages();
  const status = group.activity?.status ?? "idle";
  const { menuProps } = useTeamRowMenu(node);
  const parts = [
    working > 0 ? gt`${{ count: working }} working` : null,
    needsYou > 0 ? gt`${{ count: needsYou }} need you` : null,
    finished > 0 ? gt`${{ count: finished }} finished` : null,
  ].filter((part) => part !== null);
  return (
    <div
      className="flex items-stretch border border-current/65 bg-arcade-card hover:border-current"
      {...menuProps}
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggle}
        className="flex min-w-0 flex-1 items-start gap-2 px-3 py-2 text-start focus-visible:outline-2"
      >
        {expanded ? (
          <ChevronDownIcon aria-hidden className="mt-1 size-4 shrink-0" />
        ) : (
          <ChevronRightIcon aria-hidden className="mt-1 size-4 shrink-0" />
        )}
        <AgentSprite master />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold wrap-anywhere">{node.thread.title}</span>
          <span className="block text-xs text-arcade-muted">
            {parts.length > 0 ? parts.join(" · ") : gt`Nothing delegated right now`}
          </span>
        </span>
        <span className={`shrink-0 pt-0.5 text-xs ${statusColors[status]}`}>
          {m(statusCopy[status])}
        </span>
      </button>
      <button
        type="button"
        aria-label={gt`Open ${{ title: node.thread.title }}`}
        onClick={() => onOpen(node.ref)}
        className="flex shrink-0 items-center border-s border-current/30 px-2.5 text-arcade-muted hover:text-arcade-text focus-visible:outline-2"
      >
        <ArrowUpRightIcon aria-hidden className="size-4" />
      </button>
    </div>
  );
}

function MasterGroup({
  group,
  model,
  now,
  onOpen,
  onDismiss,
}: {
  group: Group;
  model: TeamWorkspaceModel;
  now: number;
  onOpen: OpenThread;
  onDismiss: Dismiss;
}) {
  const gt = useGT();
  const { node, tasks } = group;
  const { shown, finished, working, needsYou } = splitMasterTasks(tasks);
  // Open on its own when something is going on; the person's own choice wins from then on.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const expanded = chosen ?? shown.length > 0;
  const [finishedOpen, setFinishedOpen] = useState(false);
  return (
    <article aria-label={node.thread.title} className="grid gap-2">
      <MasterHeader
        node={node}
        group={group}
        expanded={expanded}
        working={working}
        needsYou={needsYou}
        finished={finished.length}
        onToggle={() => setChosen(!expanded)}
        onOpen={onOpen}
      />
      {expanded ? (
        <div className="ms-3 border-s border-current/30">
          {shown.length > 0 ? (
            <Tasks rows={shown} model={model} now={now} onOpen={onOpen} onDismiss={onDismiss} />
          ) : (
            <p className="border-b border-arcade-divider px-3 py-2.5 text-xs text-arcade-muted">
              {gt`Nothing is running or needs you.`}
            </p>
          )}
          <FinishedToggle
            count={finished.length}
            open={finishedOpen}
            onToggle={() => setFinishedOpen(!finishedOpen)}
          />
          {finishedOpen ? (
            <Tasks rows={finished} model={model} now={now} onOpen={onOpen} onDismiss={onDismiss} />
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function MachineColumn({
  machine,
  index,
  masters,
  unassigned,
  model,
  now,
  onOpen,
  onDismiss,
}: {
  machine: TeamMachine;
  index: number;
  masters: readonly Group[];
  unassigned: readonly CommandCentreActivityRow[];
  model: TeamWorkspaceModel;
  now: number;
  onOpen: OpenThread;
  onDismiss: Dismiss;
}) {
  const gt = useGT();
  const online = machine.state === "connected" && !machine.stale;
  const accent = index % 2 === 0 ? "text-arcade-cyan" : "text-arcade-amber";
  const loose = splitMasterTasks(unassigned);
  const [looseOpen, setLooseOpen] = useState(false);
  // Masters with work going on come first.
  const ordered = [...masters].sort(
    (a, b) =>
      Number(splitMasterTasks(b.tasks).shown.length > 0) -
        Number(splitMasterTasks(a.tasks).shown.length > 0) ||
      a.node.thread.title.localeCompare(b.node.thread.title),
  );
  return (
    <section
      aria-label={machine.label}
      className={`flex min-h-0 min-w-0 flex-col border border-current/30 ${accent}`}
    >
      <header className="shrink-0 border-b border-current/25 bg-arcade-card px-4 py-3 text-xs">
        <MachineStatus machine={machine} now={now} />
      </header>
      <div
        data-testid="machine-scroll"
        className={`grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain p-4 max-h-[max(24rem,75dvh)] ${online ? "" : "[&_button]:opacity-70"}`}
      >
        {ordered.map((group) => (
          <MasterGroup
            key={group.node.key}
            group={group}
            model={model}
            now={now}
            onOpen={onOpen}
            onDismiss={onDismiss}
          />
        ))}
        {unassigned.length > 0 ? (
          <section>
            <h3 className="mb-2 text-xs font-semibold text-arcade-muted">{gt`Master unavailable`}</h3>
            <Tasks
              rows={loose.shown}
              model={model}
              now={now}
              onOpen={onOpen}
              onDismiss={onDismiss}
            />
            <FinishedToggle
              count={loose.finished.length}
              open={looseOpen}
              onToggle={() => setLooseOpen(!looseOpen)}
            />
            {looseOpen ? (
              <Tasks
                rows={loose.finished}
                model={model}
                now={now}
                onOpen={onOpen}
                onDismiss={onDismiss}
              />
            ) : null}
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
            <MachineColumn
              key={machine.environmentId}
              machine={machine}
              index={index}
              masters={masters.filter(
                ({ node }) => node.ref.environmentId === machine.environmentId,
              )}
              unassigned={unassigned.filter(
                (row) => row.ref.environmentId === machine.environmentId,
              )}
              model={model}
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
