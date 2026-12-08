import { TeamComposerDialog } from "./TeamBoard";
import { TeamSetupDialog } from "./TeamSetupDialog";

/** Hosts the Team workspace dialogs outside the sidebar, which a phone folds into a sheet. */
export function TeamWorkspaceDialogs() {
  return (
    <>
      <TeamSetupDialog />
      <TeamComposerDialog />
    </>
  );
}
