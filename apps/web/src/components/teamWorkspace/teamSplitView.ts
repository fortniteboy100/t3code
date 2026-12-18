import type { EnvironmentId, ScopedThreadRef, TeamThreadRef } from "@t3tools/contracts";
import { msg } from "gt-react";

import { useThreadRouteRef } from "../../hooks/useThreadRouteTarget";
import { m } from "../../i18n/messages";
import { rightPanelHostRef, useRightPanelStore } from "../../rightPanelStore";
import { useSidebarMobile } from "../ui/sidebar";

export type SplitViewPlan =
  | { readonly kind: "no-chat-open" }
  | { readonly kind: "already-open" }
  | { readonly kind: "beside" }
  | { readonly kind: "linked"; readonly viaEnvironmentId: EnvironmentId };

/**
 * Where a chat goes when it is put beside the open one: a tab of the open chat's right panel. A
 * chat on the same PC is a full chat there; one on another PC is read through the open chat's PC.
 */
export function planSplitView(
  openChat: ScopedThreadRef | null,
  chat: TeamThreadRef,
): SplitViewPlan {
  if (openChat === null) return { kind: "no-chat-open" };
  const host = rightPanelHostRef(openChat);
  if (host.environmentId === chat.environmentId) {
    return host.threadId === chat.threadId ? { kind: "already-open" } : { kind: "beside" };
  }
  return { kind: "linked", viaEnvironmentId: host.environmentId };
}

export interface TeamSplitViewAction {
  /** Null when there is nothing to split beside. */
  readonly run: (() => void) | null;
  readonly detail?: string;
}

/** The "Open in split view" action of a chat in the team list, beside the chat now open. */
export function useTeamSplitView() {
  const openChat = useThreadRouteRef();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  return (chat: {
    readonly ref: TeamThreadRef;
    readonly title: string;
    readonly machineLabel: string;
  }): TeamSplitViewAction => {
    const plan = planSplitView(openChat, chat.ref);
    if (plan.kind === "no-chat-open") {
      return { run: null, detail: m(msg("Open a chat first, then split this one beside it.")) };
    }
    if (plan.kind === "already-open") {
      return { run: null, detail: m(msg("This chat is already open.")) };
    }
    return {
      run: () => {
        if (openChat === null) return;
        const panels = useRightPanelStore.getState();
        if (plan.kind === "beside") {
          panels.openThread(openChat, chat.ref.threadId);
        } else {
          panels.openLinkedThread(openChat, {
            viaEnvironmentId: plan.viaEnvironmentId,
            environmentId: chat.ref.environmentId,
            threadId: chat.ref.threadId,
            label: chat.machineLabel,
            title: chat.title,
          });
        }
        if (isMobile) setOpenMobile(false);
      },
    };
  };
}
