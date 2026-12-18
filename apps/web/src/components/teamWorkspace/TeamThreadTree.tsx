import type { TeamNode } from "@t3tools/client-runtime/team-workspace";
import {
  ChevronRightIcon,
  CircleAlertIcon,
  CircleDotIcon,
  CircleIcon,
  CircleXIcon,
  FlagIcon,
  XIcon,
} from "lucide-react";
import { useGT, useMessages } from "gt-react";

import { useClearFailedStatus } from "../../hooks/useThreadActions";
import { cn } from "../../lib/utils";
import {
  colourBackgroundClass,
  colourLabels,
  priorityLabels,
  priorityTextClass,
  sortByPriority,
  useTeamChatMarks,
} from "./teamChatMarks";
import { useTeamRowMenu } from "./teamRowMenu";
import {
  teamFailedAt,
  teamStatusLabel,
  teamStatusTone,
  type TeamStatusTone,
} from "./teamWorkspacePresentation";

const toneIcon: Record<TeamStatusTone, typeof CircleIcon> = {
  active: CircleDotIcon,
  attention: CircleAlertIcon,
  problem: CircleXIcon,
  quiet: CircleIcon,
};

const toneClass: Record<TeamStatusTone, string> = {
  active: "text-success",
  attention: "text-warning",
  problem: "text-destructive",
  quiet: "text-muted-foreground/70",
};

export function TeamStatus({ node, className }: { node: TeamNode; className?: string }) {
  const gt = useGT();
  const tone = teamStatusTone(node.thread);
  const Icon = toneIcon[tone];
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 text-2xs", className)}>
      <Icon aria-hidden className={cn("size-3", toneClass[tone])} />
      <span className="text-muted-foreground">{teamStatusLabel(gt, node.thread)}</span>
    </span>
  );
}

export interface TeamTreeState {
  readonly activeKey: string | null;
  readonly isExpanded: (key: string) => boolean;
  readonly toggle: (key: string) => void;
  readonly open: (node: TeamNode) => void;
}

/** One chat and, when expanded, the work it delegated, nested as deep as the delegation went. */
export function TeamThreadTreeRow({
  node,
  depth,
  tree,
}: {
  node: TeamNode;
  depth: number;
  tree: TeamTreeState;
}) {
  const gt = useGT();
  const clearFailedStatus = useClearFailedStatus();
  const m = useMessages();
  const { menuProps, mark } = useTeamRowMenu(node);
  const { marks } = useTeamChatMarks();
  const failedAt = teamFailedAt(node.thread);
  const expanded = node.children.length > 0 && tree.isExpanded(node.key);
  const active = tree.activeKey === node.key;
  const assignee = node.thread.team?.assignee ?? null;
  const owner = node.thread.team?.owner ?? null;
  const details = [
    node.machineLabel,
    assignee ? gt`assigned to ${{ name: assignee.name }}` : null,
    node.thread.providerNative ? gt`provider subagent` : null,
    node.thread.archived ? gt`archived` : null,
  ].filter((part): part is string => part !== null);

  return (
    <li className="min-w-0" data-team-thread={node.key}>
      <div
        className={cn(
          "group/team-row flex min-w-0 items-start gap-0.5 rounded-md pr-1",
          active ? "bg-sidebar-row-active" : "hover:bg-sidebar-row-hover",
        )}
        {...menuProps}
        style={{ paddingLeft: `${depth * 0.75}rem` }}
      >
        {node.children.length > 0 ? (
          <button
            type="button"
            className="mt-1 flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            aria-expanded={expanded}
            aria-label={
              expanded
                ? gt`Hide work delegated by ${{ title: node.thread.title }}`
                : gt`Show ${{ count: node.children.length }} delegated by ${{ title: node.thread.title }}`
            }
            onClick={() => tree.toggle(node.key)}
          >
            <ChevronRightIcon
              aria-hidden
              className={cn("size-3.5 transition-transform", expanded && "rotate-90")}
            />
          </button>
        ) : (
          <span aria-hidden className="w-5 shrink-0" />
        )}
        <button
          type="button"
          className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-sm py-1 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          aria-current={active ? "page" : undefined}
          aria-label={`${
            owner
              ? gt`${{ title: node.thread.title }}, ${{ owner: owner.name }}'s chat on ${{ machine: node.machineLabel }}`
              : gt`${{ title: node.thread.title }} on ${{ machine: node.machineLabel }}`
          }${mark?.priority ? `, ${m(priorityLabels[mark.priority])}` : ""}${mark?.colour ? `, ${m(colourLabels[mark.colour])}` : ""}`}
          onClick={() => tree.open(node)}
        >
          <span className="flex min-w-0 items-center gap-2">
            {mark?.colour ? (
              <span
                aria-hidden
                data-testid="chat-colour"
                className={cn("size-2 shrink-0 rounded-full", colourBackgroundClass[mark.colour])}
              />
            ) : null}
            {mark?.priority ? (
              <FlagIcon
                aria-hidden
                data-testid="chat-flag"
                className={cn("size-3 shrink-0 fill-current", priorityTextClass[mark.priority])}
              />
            ) : null}
            <span className="min-w-0 flex-1 truncate text-sm">{node.thread.title}</span>
            <TeamStatus node={node} />
          </span>
          <span className="truncate text-2xs text-muted-foreground">
            {details.join(" · ")}
            {node.children.length > 0 && !expanded
              ? ` · ${gt`${{ count: node.children.length }} delegated`}`
              : ""}
          </span>
        </button>
        {failedAt === null ? null : (
          <button
            type="button"
            className="mt-1 flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            aria-label={gt`Clear failed status for ${{ title: node.thread.title }}`}
            onClick={() => clearFailedStatus(node.ref, failedAt)}
          >
            <XIcon aria-hidden className="size-3.5" />
          </button>
        )}
      </div>
      {expanded ? (
        <ul className="ml-[0.85rem] border-l border-border/70" aria-label={gt`Delegated work`}>
          {sortByPriority(node.children, marks).map((child) => (
            <TeamThreadTreeRow key={child.key} node={child} depth={depth + 1} tree={tree} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}
