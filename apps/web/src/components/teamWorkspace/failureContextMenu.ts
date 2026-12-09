import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import type { TeamThreadRef } from "@t3tools/contracts";
import { msg } from "gt-react";
import type { MouseEvent } from "react";

import { contextMenuSourceOf, openContextMenuFromKeyboard } from "../../contextMenuSource";
import type { useClearFailedStatus } from "../../hooks/useThreadActions";
import { m } from "../../i18n/messages";
import { readLocalApi } from "../../localApi";

type Failure = { readonly ref: TeamThreadRef; readonly failedAt: string | null };

export function failureContextMenuProps(
  failure: Failure | null,
  clear: ReturnType<typeof useClearFailedStatus>,
) {
  if (failure === null) return undefined;

  const onContextMenu = async (event: MouseEvent<HTMLElement>) => {
    const api = readLocalApi();
    if (!api) return;
    event.preventDefault();
    event.stopPropagation();
    const { ref, failedAt } = failure;
    const selected = await settlePromise(() =>
      api.contextMenu.show(
        [
          {
            id: "clearFailedStatus",
            label: m(msg("Clear failed status")),
            ...(failedAt === null
              ? { disabled: true, detail: m(msg("No chat available to clear.")) }
              : {}),
          },
        ],
        { x: event.clientX, y: event.clientY },
        contextMenuSourceOf(event),
      ),
    );
    if (
      selected._tag === "Success" &&
      selected.value === "clearFailedStatus" &&
      failedAt !== null
    ) {
      clear(ref, failedAt);
    }
  };

  return { onContextMenu, onKeyDown: openContextMenuFromKeyboard };
}
