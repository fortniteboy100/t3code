import { create } from "zustand";

type Request = { readonly title: string; readonly resolve: (title: string | null) => void };

export const useTeamRenameRequest = create<{ request: Request | null }>(() => ({
  request: null,
}));

/** Asks for a new chat title. Resolves null when cancelled. */
export function requestTeamRename(title: string): Promise<string | null> {
  useTeamRenameRequest.getState().request?.resolve(null);
  return new Promise((resolve) => useTeamRenameRequest.setState({ request: { title, resolve } }));
}

export function finishTeamRename(title: string | null) {
  const request = useTeamRenameRequest.getState().request;
  useTeamRenameRequest.setState({ request: null });
  request?.resolve(title);
}
