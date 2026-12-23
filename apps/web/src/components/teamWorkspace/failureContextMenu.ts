import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import type { ContextMenuItem, TeamThreadRef } from "@t3tools/contracts";
import { msg } from "gt-react";
import type { MouseEvent } from "react";

import { contextMenuSourceOf, openContextMenuFromKeyboard } from "../../contextMenuSource";
import type { useClearFailedStatus } from "../../hooks/useThreadActions";
import { m } from "../../i18n/messages";
import { readLocalApi } from "../../localApi";
import type { CommandCentreActivityRow } from "./commandCentreActivity";
import {
  colourDots,
  colourLabels,
  priorityDots,
  priorityLabels,
  TEAM_COLOURS,
  TEAM_PRIORITIES,
  type TeamChatMark,
  type TeamColour,
  type TeamPriority,
} from "./teamChatMarks";
import type { TeamEditAction } from "./teamChatEdits";
import type { TeamSplitViewAction } from "./teamSplitView";

type Failure = { readonly ref: TeamThreadRef; readonly failedAt: string | null };

interface MenuAction {
  readonly id: string;
  readonly label: string;
  readonly detail?: string;
  /** Null disables a leaf; an action with `children` opens a submenu and has nothing to run. */
  readonly run: (() => void) | null;
  readonly checked?: boolean;
  readonly destructive?: boolean;
  readonly separatorBefore?: boolean;
  readonly children?: readonly MenuAction[];
}

function menuItem(action: MenuAction): ContextMenuItem {
  const { id, label, detail, run, checked, destructive, separatorBefore, children } = action;
  return {
    id,
    label,
    ...(run === null && children === undefined ? { disabled: true } : {}),
    ...(detail === undefined ? {} : { detail }),
    ...(checked === undefined ? {} : { checked }),
    ...(destructive === true ? { destructive } : {}),
    ...(separatorBefore === true ? { separatorBefore } : {}),
    ...(children === undefined ? {} : { children: children.map(menuItem) }),
  };
}

function findAction(actions: readonly MenuAction[], id: string): MenuAction | undefined {
  for (const action of actions) {
    if (action.id === id) return action;
    const nested = action.children === undefined ? undefined : findAction(action.children, id);
    if (nested !== undefined) return nested;
  }
  return undefined;
}

function actionContextMenuProps(actions: readonly MenuAction[]) {
  const onContextMenu = async (event: MouseEvent<HTMLElement>) => {
    const api = readLocalApi();
    if (!api) return;
    event.preventDefault();
    event.stopPropagation();
    const selected = await settlePromise(() =>
      api.contextMenu.show(
        actions.map(menuItem),
        { x: event.clientX, y: event.clientY },
        contextMenuSourceOf(event),
      ),
    );
    if (selected._tag !== "Success") return;
    findAction(actions, selected.value as string)?.run?.();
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

/** The menu of a chat in the team list: split view, rename, flags, colours, archive, delete and clearing a failure. */
export function teamRowMenuProps(input: {
  readonly failure: Failure | null;
  readonly clear: ReturnType<typeof useClearFailedStatus>;
  readonly splitView: TeamSplitViewAction;
  readonly archive: {
    readonly label: string;
    readonly run: (() => void) | null;
    readonly detail?: string;
  };
  readonly rename: TeamEditAction;
  readonly remove: TeamEditAction;
  /** Hides a finished row from the Command centre only; set on Command centre rows. */
  readonly clearHere?: (() => void) | undefined;
  readonly mark: TeamChatMark | undefined;
  readonly setMark: (patch: {
    readonly priority?: TeamPriority | null;
    readonly colour?: TeamColour | null;
  }) => void;
}) {
  const { failure, clear, splitView, archive, rename, remove, clearHere, mark, setMark } = input;
  const priorities: MenuAction[] = [
    ...TEAM_PRIORITIES.map((priority) => ({
      id: `priority:${priority}`,
      label: `${priorityDots[priority]} ${m(priorityLabels[priority])}`,
      checked: mark?.priority === priority,
      run: () => setMark({ priority }),
    })),
    {
      id: "priority:none",
      label: m(msg("No priority")),
      checked: mark?.priority === undefined,
      separatorBefore: true,
      run: () => setMark({ priority: null }),
    },
  ];
  const colours: MenuAction[] = [
    ...TEAM_COLOURS.map((colour) => ({
      id: `colour:${colour}`,
      label: `${colourDots[colour]} ${m(colourLabels[colour])}`,
      checked: mark?.colour === colour,
      run: () => setMark({ colour }),
    })),
    {
      id: "colour:none",
      label: m(msg("No colour")),
      checked: mark?.colour === undefined,
      separatorBefore: true,
      run: () => setMark({ colour: null }),
    },
  ];
  return actionContextMenuProps([
    {
      id: "openInSplitView",
      label: m(msg("Open in split view")),
      ...(splitView.detail === undefined ? {} : { detail: splitView.detail }),
      run: splitView.run,
    },
    {
      id: "rename",
      label: rename.label,
      ...(rename.detail === undefined ? {} : { detail: rename.detail }),
      run: rename.run,
    },
    {
      id: "priority",
      label: m(msg("Priority flag")),
      detail: m(msg("Higher flags move a chat up the list")),
      separatorBefore: true,
      run: null,
      children: priorities,
    },
    {
      id: "colour",
      label: m(msg("Colour")),
      run: null,
      children: colours,
    },
    {
      id: "archive",
      label: archive.label,
      ...(archive.detail === undefined ? {} : { detail: archive.detail }),
      separatorBefore: true,
      run: archive.run,
    },
    {
      id: "delete",
      label: remove.label,
      ...(remove.detail === undefined ? {} : { detail: remove.detail }),
      destructive: true,
      run: remove.run,
    },
    ...(failure === null
      ? []
      : [
          {
            id: "clearFailedStatus",
            label: m(msg("Clear failed status")),
            ...(failure.failedAt === null ? { detail: m(msg("No chat available to clear.")) } : {}),
            run: failure.failedAt === null ? null : () => clear(failure.ref, failure.failedAt),
          },
        ]),
    ...(clearHere === undefined
      ? []
      : [
          {
            id: "clearFromCommandCentre",
            label: m(msg("Clear from Command centre")),
            detail: m(msg("The chat stays in the shared chats.")),
            run: clearHere,
          },
        ]),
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
