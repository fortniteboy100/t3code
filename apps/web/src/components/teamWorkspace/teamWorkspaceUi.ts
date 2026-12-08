import type { MessageId, TeamThreadRef } from "@t3tools/contracts";
import { create } from "zustand";

/** A message someone chose to pin; the composer adds the chat's title and parent. */
export interface TeamPinRequest {
  readonly thread: TeamThreadRef;
  readonly messageId: MessageId | null;
  readonly excerpt: string;
}

/** Dialogs the Team workspace opens from anywhere: the sidebar, a chat message, the palette. */
interface TeamWorkspaceUiState {
  readonly setupOpen: boolean;
  /** A post being written; `pin` holds the message it points at, if any. */
  readonly composer: { readonly pin: TeamPinRequest | null } | null;
  /** The board starts folded so it stays out of the way until someone looks. */
  readonly boardOpen: boolean;
}

export const useTeamWorkspaceUi = create<TeamWorkspaceUiState>(() => ({
  setupOpen: false,
  composer: null,
  boardOpen: false,
}));

export const openTeamSetup = () => useTeamWorkspaceUi.setState({ setupOpen: true });
export const closeTeamSetup = () => useTeamWorkspaceUi.setState({ setupOpen: false });
export const openTeamComposer = (pin: TeamPinRequest | null) =>
  useTeamWorkspaceUi.setState({ composer: { pin }, boardOpen: true });
export const closeTeamComposer = () => useTeamWorkspaceUi.setState({ composer: null });
export const setTeamBoardOpen = (boardOpen: boolean) => useTeamWorkspaceUi.setState({ boardOpen });
