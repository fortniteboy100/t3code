import type { TeamNode } from "@t3tools/client-runtime/team-workspace";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";

import { useClearFailedStatus } from "../../hooks/useThreadActions";
import { useEnvironmentScope } from "../../state/session";
import { teamRowMenuProps } from "./failureContextMenu";
import { useTeamChatArchive } from "./teamChatArchive";
import { useTeamChatEdits } from "./teamChatEdits";
import { useTeamChatMarks } from "./teamChatMarks";
import { useTeamSplitView } from "./teamSplitView";
import { teamFailedAt, teamStatusTone } from "./teamWorkspacePresentation";

/** The right-click menu of a chat in the team workspace, and the flag and colour it carries. */
export function useTeamRowMenu(node: TeamNode, clearHere?: () => void) {
  const clear = useClearFailedStatus();
  const splitView = useTeamSplitView();
  const archive = useTeamChatArchive();
  const { rename, remove } = useTeamChatEdits();
  const canOperate = useEnvironmentScope(node.ref.environmentId, AuthOrchestrationOperateScope);
  const { marks, setMark } = useTeamChatMarks();
  const mark = marks[node.key];
  const failedAt = teamFailedAt(node.thread);
  const menuProps = teamRowMenuProps({
    failure:
      failedAt !== null && teamStatusTone(node.thread) === "problem"
        ? { ref: node.ref, failedAt }
        : null,
    clear,
    splitView: splitView({
      ref: node.ref,
      title: node.thread.title,
      machineLabel: node.machineLabel,
    }),
    archive: archive(node, canOperate),
    rename: rename(node, canOperate),
    remove: remove(node, canOperate),
    clearHere,
    mark,
    setMark: (patch) => setMark(node.key, patch),
  });
  return { menuProps, mark };
}
