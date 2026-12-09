import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";

import { usePrimaryEnvironmentId } from "../../state/environments";
import { teamWorkspaceEnvironment, useTeamWorkspace } from "../../state/teamWorkspace";
import { buildCommandCentreActivity } from "./commandCentreActivity";
import { useOpenTeamThread } from "./teamWorkspacePresentation";
import { useCommandCentreAttention } from "./useCommandCentreAttention";

export function CommandCentreAttentionCoordinator() {
  const environmentId = usePrimaryEnvironmentId();
  return environmentId ? <CheckTeam environmentId={environmentId} /> : null;
}

function CheckTeam({ environmentId }: { environmentId: EnvironmentId }) {
  const result = useAtomValue(teamWorkspaceEnvironment.profile({ environmentId, input: {} }));
  const profile = Option.getOrNull(AsyncResult.value(result))?.profile;
  return profile?.projectId ? <TeamAttention key={profile.teamId} /> : null;
}

function TeamAttention() {
  const team = useTeamWorkspace(true);
  const openThread = useOpenTeamThread();
  const now = Math.max(
    0,
    ...team.machines.map((machine) =>
      machine.observedAt ? DateTime.toEpochMillis(machine.observedAt) : 0,
    ),
  );
  const { rows } = buildCommandCentreActivity(team.model, team.machines, now);
  useCommandCentreAttention(rows, team.machines, openThread);
  return null;
}
