import {
  findTeamNode,
  teamAncestry,
  teamThreadAccess,
  teamThreadKey,
  type TeamNode,
} from "@t3tools/client-runtime/team-workspace";
import type { TeamPerson, TeamThreadPatch, TeamThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { CornerLeftUpIcon, FlagIcon, Link2Icon, RefreshCwIcon } from "lucide-react";

import { environmentCatalog } from "../../connection/catalog";
import { useThreadRouteRef } from "../../hooks/useThreadRouteTarget";
import { cn } from "../../lib/utils";
import { useThreadShell } from "../../state/entities";
import { teamWorkspaceEnvironment, type TeamWorkspaceState } from "../../state/teamWorkspace";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { TeamStatus } from "./TeamThreadTree";
import {
  teamAccessLabel,
  teamParentSourceLabel,
  useOpenTeamThread,
} from "./teamWorkspacePresentation";

const NOBODY = "__nobody__";

function PersonSelect({
  label,
  value,
  people,
  disabled,
  onChange,
}: {
  label: string;
  value: TeamPerson | null;
  people: ReadonlyArray<TeamPerson>;
  disabled: boolean;
  onChange: (person: TeamPerson | null) => void;
}) {
  const gt = useGT();
  return (
    <label className="flex min-w-0 items-center justify-between gap-2 text-xs">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <Select
        value={value?.id ?? NOBODY}
        disabled={disabled}
        onValueChange={(next) => {
          if (next === null) return;
          onChange(next === NOBODY ? null : (people.find((person) => person.id === next) ?? null));
        }}
      >
        <SelectTrigger size="sm" className="min-w-0 max-w-[60%]">
          <SelectValue>
            {value ? value.name : <span className="text-muted-foreground">{gt`Nobody`}</span>}
          </SelectValue>
        </SelectTrigger>
        <SelectPopup>
          <SelectItem value={NOBODY}>{gt`Nobody`}</SelectItem>
          {people.map((person) => (
            <SelectItem key={person.id} value={person.id}>
              {person.name}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </label>
  );
}

/**
 * Where the open chat sits in the team: whose work it is, the chain of chats that delegated it,
 * where it runs, who it is assigned to, and what this connection lets you do with it.
 */
export function TeamCurrentChat({ team }: { team: TeamWorkspaceState }) {
  const routeRef = useThreadRouteRef();
  if (routeRef === null) return null;
  const node = findTeamNode(team.model, routeRef);
  return node ? (
    <ListedChat key={node.key} node={node} team={team} />
  ) : (
    <UnlistedChat routeRef={routeRef} team={team} />
  );
}

function ListedChat({ node, team }: { node: TeamNode; team: TeamWorkspaceState }) {
  const gt = useGT();
  const openThread = useOpenTeamThread();
  const retryNow = useAtomCommand(environmentCatalog.retryNow);
  const updateThread = useAtomCommand(teamWorkspaceEnvironment.updateThread);
  const ancestry = teamAncestry(team.model, node.key);
  const machine = team.machines.find((entry) => entry.environmentId === node.ref.environmentId);
  const parentNode = node.parent ? findTeamNode(team.model, node.parent.ref) : null;
  const access = teamThreadAccess({
    thread: node.thread,
    parent: node.parent,
    connection: machine?.state ?? "offline",
    canOperate: machine?.canOperate ?? false,
  });
  const meta = node.thread.team;
  const people = team.model.people.map((section) => section.person);
  const canManage = machine?.canManage === true && machine.state === "connected";
  const patch = (input: Omit<TeamThreadPatch, "threadId">) =>
    void updateThread({
      environmentId: node.ref.environmentId,
      input: { threadId: node.ref.threadId, ...input },
    });
  const origin = ancestry?.originPerson ?? null;
  const master = ancestry?.master ?? null;
  const path = ancestry?.path ?? [node];

  return (
    <section
      aria-label={gt`This chat in the team`}
      className="mx-2 flex flex-col gap-2 rounded-lg border bg-background/60 p-2 text-xs"
      data-team-current={node.key}
    >
      <nav aria-label={gt`Delegation path`} className="flex min-w-0 flex-wrap items-center gap-1">
        <span className="font-semibold">
          {origin ? origin.name : (meta?.owner?.name ?? gt`No owner set`)}
        </span>
        {ancestry?.unreachableParent ? (
          <>
            <span aria-hidden className="text-muted-foreground">
              ›
            </span>
            <span className="truncate text-muted-foreground italic">
              {ancestry.unreachableParent.recordedTitle ?? gt`a chat that is not listed`}
            </span>
          </>
        ) : null}
        {path.map((step) => (
          <span key={step.key} className="inline-flex min-w-0 items-center gap-1">
            <span aria-hidden className="text-muted-foreground">
              ›
            </span>
            {step.key === node.key ? (
              <span aria-current="page" className="truncate font-medium">
                {step.thread.title}
              </span>
            ) : (
              <button
                type="button"
                className="truncate text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                onClick={() => openThread(step.ref)}
              >
                {step.thread.title}
              </button>
            )}
          </span>
        ))}
      </nav>

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5">
        <dt className="text-muted-foreground">{gt`Status`}</dt>
        <dd>
          <TeamStatus node={node} />
        </dd>
        <dt className="text-muted-foreground">{gt`Runs on`}</dt>
        <dd className="truncate">{node.machineLabel}</dd>
        <dt className="text-muted-foreground">{gt`Work for`}</dt>
        <dd className="truncate">{origin?.name ?? meta?.owner?.name ?? gt`No owner recorded`}</dd>
        <dt className="text-muted-foreground">{gt`Assigned to`}</dt>
        <dd className="truncate">{meta?.assignee?.name ?? gt`Nobody assigned`}</dd>
        {node.parent ? (
          <>
            <dt className="text-muted-foreground">{gt`From`}</dt>
            <dd className="truncate">
              {(parentNode?.thread.title ?? node.parent.recordedTitle ?? gt`an unlisted chat`) +
                " · " +
                teamParentSourceLabel(gt, node.parent.source)}
            </dd>
          </>
        ) : null}
      </dl>

      <div
        className={cn(
          "flex min-w-0 items-center gap-2 rounded-md px-2 py-1",
          access.kind === "reply"
            ? "bg-success/10"
            : access.kind === "connect"
              ? "bg-warning-surface"
              : "bg-muted",
        )}
        data-team-access={access.kind}
      >
        <span className="min-w-0 flex-1 font-medium text-pretty">
          {teamAccessLabel(gt, access, node.machineLabel)}
        </span>
        {access.kind === "connect" && access.phase === "offline" ? (
          <Button size="xs" variant="outline" onClick={() => void retryNow(node.ref.environmentId)}>
            <RefreshCwIcon aria-hidden />
            {gt`Reconnect`}
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-1">
        {node.parent ? (
          <Button
            size="xs"
            variant="outline"
            disabled={parentNode === null}
            onClick={() => node.parent && openThread(node.parent.ref)}
          >
            <CornerLeftUpIcon aria-hidden />
            {gt`Open parent chat`}
          </Button>
        ) : null}
        {master && master.key !== node.key ? (
          <Button size="xs" variant="outline" onClick={() => openThread(master.ref)}>
            <FlagIcon aria-hidden />
            {gt`Jump to master`}
          </Button>
        ) : null}
      </div>
      {node.parent && parentNode === null ? (
        <p className="text-2xs text-muted-foreground">
          {gt`The parent chat is not shared, or its PC is not connected. Its title was recorded when it delegated this chat.`}
        </p>
      ) : null}

      {canManage ? (
        <details className="group/manage">
          <summary className="cursor-pointer text-muted-foreground select-none hover:text-foreground">
            {gt`Team settings for this chat`}
          </summary>
          <div className="mt-2 flex flex-col gap-2">
            <label className="flex items-center justify-between gap-2">
              <span>{gt`Master chat`}</span>
              <Switch
                size="sm"
                checked={meta?.master === true}
                onCheckedChange={(checked) => patch({ master: checked })}
              />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span>{gt`Shared with the team`}</span>
              <Switch
                size="sm"
                checked={meta?.shared === true}
                disabled={node.thread.visibility === "delegated" && meta?.shared !== true}
                onCheckedChange={(checked) => patch({ shared: checked })}
              />
            </label>
            {node.thread.visibility === "delegated" && meta?.shared !== true ? (
              <p className="text-2xs text-muted-foreground">
                {gt`Listed because a shared chat delegated it.`}
              </p>
            ) : null}
            <PersonSelect
              label={gt`Owner`}
              value={meta?.owner ?? null}
              people={people}
              disabled={false}
              onChange={(owner) => patch({ owner })}
            />
            <PersonSelect
              label={gt`Assigned to`}
              value={meta?.assignee ?? null}
              people={people}
              disabled={false}
              onChange={(assignee) => patch({ assignee })}
            />
            {node.parent === null || node.parent.source === "association" ? (
              <AssociateParent node={node} team={team} />
            ) : null}
          </div>
        </details>
      ) : null}
    </section>
  );
}

/** For an old chat with no delegation record: say by hand which chat assigned it. */
function AssociateParent({ node, team }: { node: TeamNode; team: TeamWorkspaceState }) {
  const gt = useGT();
  const updateThread = useAtomCommand(teamWorkspaceEnvironment.updateThread);
  const options = [...team.model.byKey.values()].filter(
    (candidate) => candidate.key !== node.key && !isBelow(candidate, node),
  );
  const current = node.parent?.source === "association" ? teamThreadKey(node.parent.ref) : NOBODY;
  const set = (ref: TeamThreadRef | null) =>
    void updateThread({
      environmentId: node.ref.environmentId,
      input: { threadId: node.ref.threadId, associatedParent: ref },
    });
  return (
    <label className="flex flex-col gap-1">
      <span className="flex items-center gap-1 text-muted-foreground">
        <Link2Icon aria-hidden className="size-3" />
        {gt`Assigned by (no record kept)`}
      </span>
      <Select
        value={current}
        onValueChange={(next) => {
          if (next === null) return;
          set(next === NOBODY ? null : (team.model.byKey.get(next)?.ref ?? null));
        }}
      >
        <SelectTrigger size="sm">
          <SelectValue>
            {current === NOBODY
              ? gt`Not linked`
              : (team.model.byKey.get(current)?.thread.title ?? gt`Not linked`)}
          </SelectValue>
        </SelectTrigger>
        <SelectPopup>
          <SelectItem value={NOBODY}>{gt`Not linked`}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.key} value={option.key}>
              {`${option.thread.title} · ${option.thread.team?.owner?.name ?? gt`no owner`} · ${option.machineLabel}`}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </label>
  );
}

/** Whether `candidate` sits under `node`, which would make linking it a loop. */
function isBelow(candidate: TeamNode, node: TeamNode): boolean {
  const stack = [...node.children];
  while (stack.length > 0) {
    const next = stack.pop()!;
    if (next.key === candidate.key) return true;
    stack.push(...next.children);
  }
  return false;
}

function UnlistedChat({ routeRef, team }: { routeRef: TeamThreadRef; team: TeamWorkspaceState }) {
  const gt = useGT();
  const shell = useThreadShell(routeRef);
  const updateThread = useAtomCommand(teamWorkspaceEnvironment.updateThread);
  const machine = team.machines.find((entry) => entry.environmentId === routeRef.environmentId);
  if (shell === null) return null;
  const canShare =
    machine !== undefined && machine.canManage && machine.state === "connected" && team.me !== null;
  return (
    <section
      aria-label={gt`This chat in the team`}
      className="mx-2 flex flex-col gap-1.5 rounded-lg border border-dashed p-2 text-xs"
    >
      <p className="text-muted-foreground">
        {machine === undefined
          ? gt`This chat is on a PC outside the team.`
          : gt`Your partner does not see this chat: it is not shared.`}
      </p>
      {canShare ? (
        <div className="flex flex-wrap gap-1">
          <Button
            size="xs"
            variant="outline"
            onClick={() =>
              void updateThread({
                environmentId: routeRef.environmentId,
                input: { threadId: routeRef.threadId, shared: true, owner: team.me },
              })
            }
          >
            {gt`Share as my chat`}
          </Button>
          <Button
            size="xs"
            variant="outline"
            onClick={() =>
              void updateThread({
                environmentId: routeRef.environmentId,
                input: { threadId: routeRef.threadId, master: true, owner: team.me },
              })
            }
          >
            <FlagIcon aria-hidden />
            {gt`Make it my master`}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
