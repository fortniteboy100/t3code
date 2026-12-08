import {
  teamAncestry,
  teamAssignedTo,
  teamThreadKey,
  type TeamNode,
  type TeamPersonSection,
} from "@t3tools/client-runtime/team-workspace";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import {
  ChevronRightIcon,
  InboxIcon,
  MonitorIcon,
  RefreshCwIcon,
  Settings2Icon,
  UsersIcon,
} from "lucide-react";
import { useState } from "react";

import { environmentCatalog } from "../../connection/catalog";
import { isElectron } from "../../env";
import { useThreadRouteRef } from "../../hooks/useThreadRouteTarget";
import { cn } from "../../lib/utils";
import {
  useTeamBoard,
  useTeamWorkspace,
  useWorkspaceView,
  type TeamMachine,
  type TeamWorkspaceState,
} from "../../state/teamWorkspace";
import { useAtomCommand } from "../../state/use-atom-command";
import { SidebarChromeFooter, SidebarChromeHeader } from "../sidebar/SidebarChrome";
import { Button } from "../ui/button";
import { SidebarContent, SidebarGroup } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { TeamBoardPanel } from "./TeamBoard";
import { TeamCurrentChat } from "./TeamCurrentChat";
import { TeamThreadTreeRow, type TeamTreeState } from "./TeamThreadTree";
import { useOpenTeamThread } from "./teamWorkspacePresentation";
import { openTeamSetup } from "./teamWorkspaceUi";

/** The switch between the two views, labelled in words in both. */
function WorkspaceViewSwitch({ className }: { className?: string }) {
  const gt = useGT();
  const [view, setView] = useWorkspaceView();
  return (
    <div
      role="radiogroup"
      aria-label={gt`Sidebar view`}
      className={cn("grid grid-cols-2 gap-0.5 rounded-lg border bg-muted/40 p-0.5", className)}
    >
      {(["team", "full"] as const).map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={view === option}
          className={cn(
            "inline-flex h-7 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            view === option
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground",
          )}
          onClick={() => setView(option)}
        >
          {option === "team" ? (
            <>
              <UsersIcon aria-hidden className="size-3.5" />
              {gt`Team`}
            </>
          ) : (
            gt`Full T3`
          )}
        </button>
      ))}
    </div>
  );
}

function machineStateText(gt: ReturnType<typeof useGT>, machine: TeamMachine): string {
  switch (machine.state) {
    case "connected":
      return machine.canOperate ? gt`Online` : gt`Online · read-only`;
    case "connecting":
      return gt`Connecting…`;
    case "signed-out":
      return gt`Needs you to connect again`;
    case "offline":
      return gt`Offline`;
  }
}

function TeamMachines({ machines }: { machines: ReadonlyArray<TeamMachine> }) {
  const gt = useGT();
  const navigate = useNavigate();
  const retryNow = useAtomCommand(environmentCatalog.retryNow);
  return (
    <section aria-label={gt`PCs`} className="flex flex-col gap-1 px-2">
      {machines.map((machine) => {
        const down = machine.state === "offline" || machine.state === "signed-out";
        return (
          <div
            key={machine.environmentId}
            className={cn(
              "flex min-w-0 items-center gap-2 rounded-md border px-2 py-1.5 text-xs",
              down ? "border-warning/50 bg-warning-surface" : "border-border/60",
            )}
            data-team-machine={machine.environmentId}
          >
            <MonitorIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">
                {machine.label}
                {machine.operator ? (
                  <span className="font-normal text-muted-foreground">
                    {" · "}
                    {machine.isHome
                      ? gt`${{ name: machine.operator.name }} (you)`
                      : machine.operator.name}
                  </span>
                ) : null}
              </div>
              <div className="text-2xs text-pretty text-muted-foreground">
                {machineStateText(gt, machine)}
                {machine.stale ? ` · ${gt`showing chats from before it dropped`}` : ""}
                {machine.operator === null ? ` · ${gt`not set up for the team yet`}` : ""}
              </div>
            </div>
            {machine.state === "offline" ? (
              <Button
                size="xs"
                variant="outline"
                onClick={() => void retryNow(machine.environmentId)}
                aria-label={gt`Reconnect to ${{ machine: machine.label }}`}
              >
                <RefreshCwIcon aria-hidden />
                {gt`Reconnect`}
              </Button>
            ) : machine.state === "signed-out" ? (
              <Button
                size="xs"
                variant="outline"
                onClick={() => void navigate({ to: "/settings/connections" })}
              >
                {gt`Connect`}
              </Button>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}

function SectionHeading({
  children,
  count,
  expanded,
  onToggle,
}: {
  children: React.ReactNode;
  count?: number;
  expanded?: boolean;
  onToggle?: () => void;
}) {
  const content = (
    <>
      {onToggle ? (
        <ChevronRightIcon
          aria-hidden
          className={cn("size-3 transition-transform", expanded && "rotate-90")}
        />
      ) : null}
      <span className="truncate">{children}</span>
      {count !== undefined ? <span className="tabular-nums">{count}</span> : null}
    </>
  );
  return onToggle ? (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={onToggle}
      className="flex w-full min-w-0 items-center gap-1 rounded-sm px-2 pt-2 pb-1 text-left text-2xs font-medium tracking-wide text-muted-foreground uppercase hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      {content}
    </button>
  ) : (
    <h4 className="flex min-w-0 items-center gap-1 px-2 pt-2 pb-1 text-2xs font-medium tracking-wide text-muted-foreground uppercase">
      {content}
    </h4>
  );
}

function PersonSection({
  section,
  tree,
  collapsed,
  onToggle,
}: {
  section: TeamPersonSection;
  tree: TeamTreeState;
  collapsed: boolean;
  onToggle: () => void;
}) {
  const gt = useGT();
  const name = section.person.name;
  const total = section.masters.length + section.otherChats.length;
  return (
    <section
      aria-label={section.isMe ? gt`Your chats` : gt`${{ name }}'s chats`}
      className="border-t border-border/70 pb-2 first:border-t-0"
      data-team-person={section.person.id}
    >
      {/* Sticky, so whose chats these are stays on screen while scrolling a long list. */}
      <h3 className="sticky top-0 z-[1] bg-sidebar/95 backdrop-blur-sm">
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={onToggle}
          className="flex w-full min-w-0 items-center gap-1.5 px-2 py-2 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <ChevronRightIcon
            aria-hidden
            className={cn("size-3.5 shrink-0 transition-transform", !collapsed && "rotate-90")}
          />
          <span className="truncate text-sm font-semibold">{name}</span>
          {section.isMe ? (
            <span className="shrink-0 text-xs text-muted-foreground">{gt`(you)`}</span>
          ) : null}
          <span className="ml-auto shrink-0 text-2xs text-muted-foreground tabular-nums">
            {gt`${{ count: total }} shared`}
          </span>
        </button>
      </h3>
      {collapsed ? null : (
        <div className="pl-1">
          <SectionHeading count={section.masters.length}>
            {section.isMe ? gt`Your masters` : gt`${{ name }}'s masters`}
          </SectionHeading>
          {section.masters.length === 0 ? (
            <p className="px-2 pb-1 text-xs text-muted-foreground">
              {section.isMe
                ? gt`No master chats yet. Designate one in setup.`
                : gt`${{ name }} has not designated a master chat yet.`}
            </p>
          ) : (
            <ul>
              {section.masters.map((node) => (
                <TeamThreadTreeRow key={node.key} node={node} depth={0} tree={tree} />
              ))}
            </ul>
          )}
          {section.otherChats.length > 0 ? (
            <>
              <SectionHeading count={section.otherChats.length}>
                {gt`Other shared chats`}
              </SectionHeading>
              <ul>
                {section.otherChats.map((node) => (
                  <TeamThreadTreeRow key={node.key} node={node} depth={0} tree={tree} />
                ))}
              </ul>
            </>
          ) : null}
        </div>
      )}
    </section>
  );
}

function TeamNotSetUp({ team }: { team: TeamWorkspaceState }) {
  return (
    <div className="flex flex-col gap-3 px-3 py-4 text-sm">
      <p className="font-medium">
        <T>Set up the Team workspace</T>
      </p>
      <p className="text-xs text-muted-foreground">
        <T>
          Name yourself and this PC, pick the project you share, and choose which chats your partner
          sees. Nothing is shared until you choose it.
        </T>
      </p>
      <Button size="sm" onClick={openTeamSetup} disabled={team.homeEnvironmentId === null}>
        <T>Start setup</T>
      </Button>
    </div>
  );
}

function useTreeState(team: TeamWorkspaceState): TeamTreeState {
  const routeRef = useThreadRouteRef();
  const activeKey = routeRef ? teamThreadKey(routeRef) : null;
  const openThread = useOpenTeamThread();
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  // The open chat's ancestors start expanded so it is visible where it belongs.
  const ancestry = activeKey ? teamAncestry(team.model, activeKey) : null;
  const ancestors = new Set(ancestry?.path.slice(0, -1).map((node) => node.key) ?? []);
  return {
    activeKey,
    isExpanded: (key) => toggled.get(key) ?? ancestors.has(key),
    toggle: (key) =>
      setToggled((current) => {
        const next = new Map(current);
        next.set(key, !(current.get(key) ?? ancestors.has(key)));
        return next;
      }),
    open: (node: TeamNode) => openThread(node.ref),
  };
}

export default function TeamWorkspaceSidebar() {
  const gt = useGT();
  const team = useTeamWorkspace();
  const board = useTeamBoard(team.machines);
  const tree = useTreeState(team);
  const [collapsedPeople, setCollapsedPeople] = useState<ReadonlySet<string>>(() => new Set());
  const [assignedOpen, setAssignedOpen] = useState(true);
  const assigned = team.me ? teamAssignedTo(team.model, team.me) : [];
  const machineLabel = (environmentId: string) =>
    team.machines.find((machine) => machine.environmentId === environmentId)?.label ?? null;

  return (
    <>
      <SidebarChromeHeader isElectron={isElectron} />
      <SidebarContent
        className="min-h-full"
        fixedHeader={
          <SidebarGroup className="z-[1]">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5">
                <WorkspaceViewSwitch className="flex-1" />
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={gt`Team setup`}
                  onClick={openTeamSetup}
                >
                  <Settings2Icon aria-hidden />
                </Button>
              </div>
              {team.home ? (
                <p className="truncate px-1 text-2xs text-muted-foreground">
                  <T>
                    Team <Var>{team.home.teamName}</Var>
                  </T>
                </p>
              ) : null}
            </div>
          </SidebarGroup>
        }
      >
        {!team.homeLoaded ? (
          <div className="flex items-center gap-2 px-3 py-4 text-xs text-muted-foreground">
            <Spinner className="size-3.5" />
            <T>Reading team chats…</T>
          </div>
        ) : team.home === null ? (
          <TeamNotSetUp team={team} />
        ) : (
          <div className="flex flex-col gap-3 pb-4">
            <TeamMachines machines={team.machines} />
            <TeamCurrentChat team={team} />
            <TeamBoardPanel team={team} board={board} />
            {team.me ? (
              <section aria-label={gt`Assigned to me`} className="px-1">
                <SectionHeading
                  count={assigned.length}
                  expanded={assignedOpen}
                  onToggle={() => setAssignedOpen((open) => !open)}
                >
                  <span className="inline-flex items-center gap-1">
                    <InboxIcon aria-hidden className="size-3" />
                    {gt`Assigned to me`}
                  </span>
                </SectionHeading>
                {assignedOpen ? (
                  assigned.length === 0 ? (
                    <p className="px-2 text-xs text-muted-foreground">
                      {gt`Nothing is assigned to you.`}
                    </p>
                  ) : (
                    <ul>
                      {assigned.map((node) => (
                        <AssignedRow key={node.key} node={node} team={team} tree={tree} />
                      ))}
                    </ul>
                  )
                ) : null}
              </section>
            ) : null}
            <div className="flex flex-col">
              {team.model.people.map((section) => (
                <PersonSection
                  key={section.person.id}
                  section={section}
                  tree={tree}
                  collapsed={collapsedPeople.has(section.person.id)}
                  onToggle={() =>
                    setCollapsedPeople((current) => {
                      const next = new Set(current);
                      if (next.has(section.person.id)) next.delete(section.person.id);
                      else next.add(section.person.id);
                      return next;
                    })
                  }
                />
              ))}
            </div>
            {team.model.unowned.length > 0 ? (
              <section aria-label={gt`Shared chats with no owner set`} className="px-1">
                <SectionHeading count={team.model.unowned.length}>
                  {gt`No owner set`}
                </SectionHeading>
                <p className="px-2 pb-1 text-2xs text-muted-foreground">
                  {gt`Shared without an owner. Set one in setup; it is never guessed.`}
                </p>
                <ul>
                  {team.model.unowned.map((node) => (
                    <TeamThreadTreeRow key={node.key} node={node} depth={0} tree={tree} />
                  ))}
                </ul>
              </section>
            ) : null}
            {team.model.detached.map((group) => {
              const machine = machineLabel(group.parent.environmentId);
              return (
                <section
                  key={teamThreadKey(group.parent)}
                  aria-label={gt`Work delegated from a chat that is not listed`}
                  className="px-1"
                >
                  <SectionHeading count={group.nodes.length}>
                    {group.recordedTitle
                      ? gt`From “${{ title: group.recordedTitle }}”`
                      : gt`From a chat that is not listed`}
                  </SectionHeading>
                  <p className="px-2 pb-1 text-2xs text-muted-foreground">
                    {machine
                      ? gt`Its parent chat on ${{ machine }} is not shared.`
                      : gt`Its parent chat is on a PC that is not connected, or is not shared.`}
                  </p>
                  <ul>
                    {group.nodes.map((node) => (
                      <TeamThreadTreeRow key={node.key} node={node} depth={0} tree={tree} />
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </SidebarContent>
      <SidebarChromeFooter />
    </>
  );
}

/** A chat assigned to me, opening the same chat the tree shows, with where it sits there. */
function AssignedRow({
  node,
  team,
  tree,
}: {
  node: TeamNode;
  team: TeamWorkspaceState;
  tree: TeamTreeState;
}) {
  const gt = useGT();
  const ancestry = teamAncestry(team.model, node.key);
  const master = ancestry?.master ?? null;
  const origin = ancestry?.originPerson ?? null;
  const context =
    master && master.key !== node.key
      ? origin
        ? gt`under ${{ name: origin.name }}'s “${{ title: master.thread.title }}”`
        : gt`under “${{ title: master.thread.title }}”`
      : null;
  return (
    <li>
      <button
        type="button"
        aria-current={tree.activeKey === node.key ? "page" : undefined}
        onClick={() => tree.open(node)}
        className={cn(
          "flex w-full min-w-0 flex-col gap-0.5 rounded-md px-2 py-1 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          tree.activeKey === node.key ? "bg-sidebar-row-active" : "hover:bg-sidebar-row-hover",
        )}
      >
        <span className="truncate text-sm">{node.thread.title}</span>
        <span className="truncate text-2xs text-muted-foreground">
          {[context, node.machineLabel].filter(Boolean).join(" · ")}
        </span>
      </button>
    </li>
  );
}
