import { createFileRoute } from "@tanstack/react-router";

import { CommandCentrePage } from "../components/teamWorkspace/CommandCentrePage";

export const Route = createFileRoute("/_chat/command-centre")({
  component: CommandCentrePage,
});
