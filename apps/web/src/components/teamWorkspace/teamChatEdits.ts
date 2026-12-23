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
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { requestTeamRename } from "./teamRenameStore";

export interface TeamEditAction {
  readonly label: string;
  /** Null when this chat cannot be changed from here. */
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

function blocked(node: TeamNode, canOperate: boolean): string | null {
  if (node.thread.providerNative) return m(msg("A provider's own subagent cannot be changed."));
  if (!canOperate) return m(msg("You can only read chats on this PC."));
  return null;
}

/** Renames and deletes a chat of the team list. Deleting asks first unless that is turned off. */
export function useTeamChatEdits() {
  const { deleteThread } = useThreadActions();
  const confirmThreadDelete = useClientSettings((settings) => settings.confirmThreadDelete);
  const updateThreadMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });

  const rename = (node: TeamNode, canOperate: boolean): TeamEditAction => {
    const label = m(msg("Rename chat"));
    const reason = blocked(node, canOperate);
    if (reason !== null) return { label, run: null, detail: reason };
    return {
      label,
      run: () => {
        void (async () => {
          const title = await requestTeamRename(node.thread.title);
          if (title === null || title === node.thread.title) return;
          const result = await updateThreadMetadata({
            environmentId: node.ref.environmentId,
            input: { threadId: node.ref.threadId, title },
          });
          if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
            failureToast(m(msg("Failed to rename thread")), squashAtomCommandFailure(result));
          }
        })();
      },
    };
  };

  const remove = (node: TeamNode, canOperate: boolean): TeamEditAction => {
    const label = m(msg("Delete chat"));
    const reason = blocked(node, canOperate);
    if (reason !== null) return { label, run: null, detail: reason };
    return {
      label,
      run: () => {
        void (async () => {
          if (confirmThreadDelete) {
            const api = readLocalApi();
            if (!api) return;
            const confirmed = await settlePromise(() =>
              api.dialogs.confirm(
                [
                  m(msg`Delete thread "${{ title: node.thread.title }}"?`),
                  m(msg("This permanently clears conversation history for this thread.")),
                ].join("\n"),
                { variant: "destructive" },
              ),
            );
            if (confirmed._tag === "Failure" || !confirmed.value) return;
          }
          const result = await deleteThread(node.ref);
          if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
            failureToast(m(msg("Failed to delete thread")), squashAtomCommandFailure(result));
          }
        })();
      },
    };
  };

  return { rename, remove };
}
