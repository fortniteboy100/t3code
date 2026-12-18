import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { TeamNode } from "@t3tools/client-runtime/team-workspace";
import { msg } from "gt-react";

import { useClientSettings } from "../../hooks/useSettings";
import { useThreadActions } from "../../hooks/useThreadActions";
import { m } from "../../i18n/messages";
import { readLocalApi } from "../../localApi";
import { stackedThreadToast, toastManager } from "../ui/toast";

export interface TeamArchiveAction {
  readonly label: string;
  /** Null when this chat cannot be archived or restored from here. */
  readonly run: (() => void) | null;
  readonly detail?: string;
}

function failureToast(title: string, error: unknown) {
  toastManager.add(
    stackedThreadToast({
      type: "error",
      title,
      description: thrownErrorMessage(error, m) ?? m(msg("An error occurred.")),
    }),
  );
}

/** Archives or restores a chat of the team list, asking first when archiving asks everywhere. */
export function useTeamChatArchive() {
  const { archiveThread, unarchiveThread } = useThreadActions();
  const confirmThreadArchive = useClientSettings((settings) => settings.confirmThreadArchive);
  return (node: TeamNode, canOperate: boolean): TeamArchiveAction => {
    const archived = node.thread.archived;
    const label = archived ? m(msg("Restore chat")) : m(msg("Archive chat"));
    if (node.thread.providerNative) {
      return { label, run: null, detail: m(msg("A provider's own subagent cannot be archived.")) };
    }
    if (!canOperate) {
      return { label, run: null, detail: m(msg("You can only read chats on this PC.")) };
    }
    return {
      label,
      run: () => {
        void (async () => {
          if (archived) {
            const result = await unarchiveThread(node.ref);
            if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
              failureToast(m(msg("Failed to restore chat")), squashAtomCommandFailure(result));
            }
            return;
          }
          if (confirmThreadArchive) {
            const api = readLocalApi();
            if (!api) return;
            const confirmed = await settlePromise(() =>
              api.dialogs.confirm(m(msg`Archive thread "${{ title: node.thread.title }}"?`)),
            );
            if (confirmed._tag === "Failure" || !confirmed.value) return;
          }
          const result = await archiveThread(node.ref);
          if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
            failureToast(m(msg("Failed to archive thread")), squashAtomCommandFailure(result));
          }
        })();
      },
    };
  };
}
