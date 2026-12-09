import type { TeamParentSource, TeamThreadAccess } from "@t3tools/client-runtime/team-workspace";
import type { TeamSharedThread, TeamThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import type { useGT } from "gt-react";

import { buildThreadRouteParams } from "../../threadRoutes";
import { formatFullTimestamp } from "../../timestampFormat";
import { useSidebarMobile } from "../ui/sidebar";

type Gt = ReturnType<typeof useGT>;

/** A word for the chat's state, so status never rests on colour alone. */
export function teamStatusLabel(gt: Gt, thread: TeamSharedThread): string {
  if (thread.archived) return gt`Archived`;
  if (thread.awaitingInput || thread.delegatedWork === "needs-input") return gt`Needs you`;
  if (thread.delegatedWork === "working") return gt`Working`;
  switch (thread.status) {
    case "idle":
      return gt`Idle`;
    case "preparing":
    case "queued":
    case "starting":
      return gt`Starting`;
    case "running":
      return gt`Working`;
    case "waiting":
      return gt`Waiting`;
    case "completed":
      return gt`Done`;
    case "interrupted":
    case "cancelled":
      return gt`Stopped`;
    case "failed":
      return gt`Failed`;
    case "rolled_back":
      return gt`Rolled back`;
  }
}

export type TeamStatusTone = "active" | "attention" | "quiet" | "problem";

export function teamStatusTone(thread: TeamSharedThread): TeamStatusTone {
  if (thread.awaitingInput || thread.delegatedWork === "needs-input") return "attention";
  if (thread.delegatedWork === "working") return "active";
  switch (thread.status) {
    case "preparing":
    case "queued":
    case "starting":
    case "running":
      return "active";
    case "waiting":
      return "attention";
    case "failed":
      return "problem";
    default:
      return "quiet";
  }
}

export function teamParentSourceLabel(gt: Gt, source: TeamParentSource): string {
  switch (source) {
    case "subagent":
      return gt`delegated on the same PC`;
    case "delegation":
      return gt`delegated from another PC`;
    case "association":
      return gt`linked by hand`;
  }
}

export function teamAccessLabel(gt: Gt, access: TeamThreadAccess, machine: string): string {
  switch (access.kind) {
    case "reply":
      return gt`Live · you can reply`;
    case "watch":
      return gt`Watching · read-only`;
    case "provider-subagent":
      return gt`Provider subagent · read-only`;
    case "archived":
      return gt`Archived · read-only`;
    case "connect":
      return access.phase === "connecting"
        ? gt`Connecting to ${{ machine }}…`
        : access.phase === "signed-out"
          ? gt`${{ machine }} needs you to connect again`
          : gt`${{ machine }} is offline`;
  }
}

export function formatTeamTimestamp(value: DateTime.Utc): string {
  return formatFullTimestamp(DateTime.formatIso(value), "locale");
}

/** Opens a chat in the main view, closing the sidebar sheet on a phone. */
export function useOpenTeamThread(): (ref: TeamThreadRef) => void {
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  return (ref) => {
    if (isMobile) setOpenMobile(false);
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
  };
}
