import { findTeamNode, teamAncestry } from "@t3tools/client-runtime/team-workspace";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { UserRoundIcon } from "lucide-react";

import { useTeamWorkspace, useWorkspaceView } from "../../state/teamWorkspace";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

/**
 * Whose chat this is, in the chat header, for when the sidebar is folded away on a small screen.
 * Only shown in the Team view and only for chats the team lists.
 */
export function TeamOwnerChip({ threadRef }: { threadRef: ScopedThreadRef }) {
  const [view] = useWorkspaceView();
  return view === "team" ? <OwnerChip threadRef={threadRef} /> : null;
}

function OwnerChip({ threadRef }: { threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const team = useTeamWorkspace();
  const node = findTeamNode(team.model, threadRef);
  if (node === null) return null;
  const ancestry = teamAncestry(team.model, node.key);
  const person = node.thread.team?.owner ?? ancestry?.originPerson ?? null;
  const label = person
    ? gt`${{ name: person.name }}'s work, running on ${{ machine: node.machineLabel }}`
    : gt`No owner set, running on ${{ machine: node.machineLabel }}`;
  return (
    <SharedTooltipTrigger
      render={
        <span
          className="inline-flex max-w-32 shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-2xs font-medium"
          aria-label={label}
          data-team-owner-chip=""
        />
      }
      label={label}
    >
      <UserRoundIcon aria-hidden className="size-3 shrink-0" />
      <span className="truncate">{person ? person.name : gt`No owner`}</span>
    </SharedTooltipTrigger>
  );
}
