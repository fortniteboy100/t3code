import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import type { TeamThreadRef } from "@t3tools/contracts";
import { msg } from "gt-react";
import type { MouseEvent } from "react";

import { contextMenuSourceOf, openContextMenuFromKeyboard } from "../../contextMenuSource";
import type { useClearFailedStatus } from "../../hooks/useThreadActions";
import { m } from "../../i18n/messages";
import { readLocalApi } from "../../localApi";
import type { CommandCentreActivityRow } from "./commandCentreActivity";

type Failure = { readonly ref: TeamThreadRef; readonly failedAt: string | null };

interface MenuAction {
  readonly id: string;
  readonly label: string;
  readonly detail?: string;
  readonly run: (() => void) | null;
}

function actionContextMenuProps(actions: readonly MenuAction[]) {
  const onContextMenu = async (event: MouseEvent<HTMLElement>) => {
    const api = readLocalApi();
    if (!api) return;
    event.preventDefault();
    event.stopPropagation();
    const selected = await settlePromise(() =>
      api.contextMenu.show(
        actions.map(({ id, label, detail, run }) => ({
          id,
          label,
          ...(run === null ? { disabled: true } : {}),
          ...(detail === undefined ? {} : { detail }),
        })),
        { x: event.clientX, y: event.clientY },
        contextMenuSourceOf(event),
      ),
    );
    if (selected._tag !== "Success") return;
    actions.find((action) => action.id === selected.value)?.run?.();
  };
  return { onContextMenu, onKeyDown: openContextMenuFromKeyboard };
}

export function failureContextMenuProps(
  failure: Failure | null,
  clear: ReturnType<typeof useClearFailedStatus>,
) {
  if (failure === null) return undefined;
  const { ref, failedAt } = failure;
  return actionContextMenuProps([
    {
      id: "clearFailedStatus",
      label: m(msg("Clear failed status")),
      ...(failedAt === null ? { detail: m(msg("No chat available to clear.")) } : {}),
      run: failedAt === null ? null : () => clear(ref, failedAt),
    },
  ]);
}

/**
 * The menu of a Command centre row: a failure is cleared from its chat, and any other finished row
 * is cleared from the Command centre only. Live rows have nothing to clear.
 */
export function commandCentreRowMenuProps(
  row: CommandCentreActivityRow,
  clear: ReturnType<typeof useClearFailedStatus>,
  dismiss: (rows: readonly CommandCentreActivityRow[]) => void,
) {
  if (row.status === "failed" && (row.failedAt !== null || row.kind === "master")) {
    return failureContextMenuProps(row, clear);
  }
  if (row.kind === "master" || ["queued", "running", "waiting"].includes(row.status)) {
    return undefined;
  }
  return actionContextMenuProps([
    {
      id: "clearFromCommandCentre",
      label: m(msg("Clear from Command centre")),
      detail: m(
        row.status === "failed"
          ? msg("This task has no chat to clear. It is only hidden here.")
          : msg("The chat stays in the shared chats."),
      ),
      run: () => dismiss([row]),
    },
  ]);
}
