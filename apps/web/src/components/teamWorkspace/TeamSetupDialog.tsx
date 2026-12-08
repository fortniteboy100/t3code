import { useAtomValue } from "@effect/atom-react";
import { teamSlug } from "@t3tools/client-runtime/team-workspace";
import {
  AuthOrchestrationOperateScope,
  AuthSettingsWriteScope,
  type EnvironmentId,
  type ProjectId,
  type TeamCandidateThread,
  type TeamPerson,
  type TeamThreadPatch,
  type TeamWorkspaceProfile,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import * as Option from "effect/Option";
import { AsyncResult } from "effect/reactivity";
import { useGT } from "gt-react";
import { FlagIcon, MonitorIcon, PlugIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useProjects } from "../../state/entities";
import { useEnvironments, type EnvironmentPresentation } from "../../state/environments";
import { useEnvironmentsWithScope } from "../../state/session";
import {
  teamWorkspaceEnvironment,
  useTeamWorkspace,
  type TeamWorkspaceState,
} from "../../state/teamWorkspace";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { closeTeamSetup, useTeamWorkspaceUi } from "./teamWorkspaceUi";

export function TeamSetupDialog() {
  const open = useTeamWorkspaceUi((state) => state.setupOpen);
  return open ? <SetupBody /> : null;
}

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-t pt-3 first:border-t-0 first:pt-0">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <span
          aria-hidden
          className="flex size-5 items-center justify-center rounded-full border text-2xs"
        >
          {number}
        </span>
        {title}
      </h3>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className="font-medium">{label}</span>
      {children}
    </label>
  );
}

function useProfileOf(environmentId: EnvironmentId): {
  readonly loaded: boolean;
  readonly profile: TeamWorkspaceProfile | null;
} {
  const result = useAtomValue(teamWorkspaceEnvironment.profile({ environmentId, input: {} }));
  const value = Option.getOrNull(AsyncResult.value(result));
  return { loaded: result._tag !== "Initial", profile: value?.profile ?? null };
}

/**
 * One PC's team profile: who works there, what it is called, and which of its projects is the
 * shared one. Paths differ between PCs, so each picks its own copy of the project.
 */
function MachineProfileForm(props: {
  environment: EnvironmentPresentation;
  team: TeamWorkspaceState;
  isHome: boolean;
  defaults: { readonly teamName: string; readonly teamId: string | null };
}) {
  const gt = useGT();
  const { profile, loaded } = useProfileOf(props.environment.environmentId);
  if (!loaded) return <p className="text-xs text-muted-foreground">{gt`Reading…`}</p>;
  return <ProfileForm key={profile === null ? "new" : "set"} profile={profile} {...props} />;
}

function ProfileForm({
  environment,
  team,
  isHome,
  defaults,
  profile,
}: {
  environment: EnvironmentPresentation;
  team: TeamWorkspaceState;
  isHome: boolean;
  defaults: { readonly teamName: string; readonly teamId: string | null };
  profile: TeamWorkspaceProfile | null;
}) {
  const gt = useGT();
  const projects = useProjects().filter(
    (project) => project.environmentId === environment.environmentId && !project.isScratch,
  );
  const setProfile = useAtomCommand(teamWorkspaceEnvironment.setProfile);
  const [personName, setPersonName] = useState(profile?.operator.name ?? "");
  const [teamName, setTeamName] = useState(profile?.teamName ?? defaults.teamName);
  const [machineLabel, setMachineLabel] = useState(profile?.machineLabel ?? environment.label);
  const [projectId, setProjectId] = useState<ProjectId | null>(profile?.projectId ?? null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  // A person keeps the id they were first given, so renaming never splits their chats.
  const personId = profile?.operator.id ?? teamSlug(personName);
  const teamId = isHome ? (profile?.teamId ?? teamSlug(teamName)) : (defaults.teamId ?? "");
  const takenByOther = team.machines.some(
    (machine) =>
      machine.environmentId !== environment.environmentId &&
      machine.operator !== null &&
      machine.operator.id === personId &&
      machine.operator.name.trim().toLowerCase() !== personName.trim().toLowerCase(),
  );
  const valid =
    personName.trim() !== "" &&
    machineLabel.trim() !== "" &&
    (isHome ? teamName.trim() !== "" : teamId !== "") &&
    !takenByOther;

  const save = async () => {
    if (!valid) return;
    setSaving(true);
    const operator: TeamPerson = { id: personId, name: personName.trim() };
    const result = await setProfile({
      environmentId: environment.environmentId,
      input: {
        teamId,
        teamName: isHome ? teamName.trim() : defaults.teamName,
        operator,
        machineLabel: machineLabel.trim(),
        projectId,
      },
    });
    setSaving(false);
    setSaved(result._tag === "Success");
  };

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label={isHome ? gt`Your name` : gt`Name of the person on this PC`}>
          <Input
            value={personName}
            onChange={(event) => {
              setPersonName(event.target.value);
              setSaved(false);
            }}
            placeholder={isHome ? gt`e.g. Matthew` : gt`e.g. Geoge`}
          />
        </Field>
        <Field label={gt`PC name`}>
          <Input
            value={machineLabel}
            onChange={(event) => {
              setMachineLabel(event.target.value);
              setSaved(false);
            }}
          />
        </Field>
        {isHome ? (
          <Field label={gt`Team name`}>
            <Input
              value={teamName}
              disabled={profile !== null}
              onChange={(event) => {
                setTeamName(event.target.value);
                setSaved(false);
              }}
              placeholder={gt`e.g. Aero Open`}
            />
          </Field>
        ) : null}
        <Field label={gt`Shared project on this PC`}>
          <Select
            value={projectId ?? ""}
            onValueChange={(next) => {
              setProjectId(next ? (next as ProjectId) : null);
              setSaved(false);
            }}
          >
            <SelectTrigger>
              <SelectValue>
                {projects.find((project) => project.id === projectId)?.title ?? (
                  <span className="text-muted-foreground">{gt`Choose a project`}</span>
                )}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {projects.map((project) => (
                <SelectItem key={project.id} value={project.id}>
                  <span className="flex flex-col">
                    <span>{project.title}</span>
                    <span className="font-mono text-2xs text-muted-foreground">
                      {project.workspaceRoot}
                    </span>
                  </span>
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </Field>
      </div>
      {takenByOther ? (
        <p className="text-xs text-destructive">
          {gt`Another PC already uses that name for a different person. Pick a distinct name.`}
        </p>
      ) : null}
      {isHome && profile === null ? (
        <p className="text-2xs text-muted-foreground">
          {gt`Your partner joins by typing the same team name on their PC.`}
        </p>
      ) : null}
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={!valid || saving}>
          {saving ? gt`Saving…` : gt`Save`}
        </Button>
        {saved ? <span className="text-xs text-muted-foreground">{gt`Saved.`}</span> : null}
      </div>
    </form>
  );
}

function OtherMachine({
  environment,
  team,
  canManage,
  canOperate,
}: {
  environment: EnvironmentPresentation;
  team: TeamWorkspaceState;
  canManage: boolean;
  canOperate: boolean;
}) {
  const gt = useGT();
  const { profile, loaded } = useProfileOf(environment.environmentId);
  const home = team.home;
  const connected = environment.connection.phase === "connected";
  const inTeam = profile !== null && home !== null && profile.teamId === home.teamId;
  const otherTeam = profile !== null && home !== null && profile.teamId !== home.teamId;
  const [editing, setEditing] = useState(false);
  return (
    <div className="flex flex-col gap-2 rounded-md border p-2">
      <div className="flex min-w-0 items-center gap-2 text-sm">
        <MonitorIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate font-medium">{profile?.machineLabel ?? environment.label}</span>
        <span className="ml-auto shrink-0 text-xs text-muted-foreground">
          {connected ? gt`Connected` : gt`Not connected`}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        {!connected
          ? gt`Connect to this PC to see or change its team settings.`
          : !loaded
            ? gt`Reading…`
            : inTeam
              ? gt`${{ name: profile.operator.name }} works here, in your team.`
              : otherTeam
                ? gt`Set up for a different team (${{ team: profile.teamName }}).`
                : gt`Not set up for the team yet.`}
      </p>
      <p className="text-xs">
        {canOperate
          ? gt`From here you can open, watch and reply to its chats.`
          : gt`From here you can only watch its chats.`}{" "}
        {canManage
          ? gt`You can also change its team settings.`
          : gt`Its own user changes its team settings.`}
      </p>
      {connected && loaded && canManage && home !== null ? (
        editing || !inTeam ? (
          <MachineProfileForm
            environment={environment}
            team={team}
            isHome={false}
            defaults={{ teamName: home.teamName, teamId: home.teamId }}
          />
        ) : (
          <Button
            size="xs"
            variant="outline"
            className="self-start"
            onClick={() => setEditing(true)}
          >
            {gt`Change`}
          </Button>
        )
      ) : connected && !inTeam && home !== null ? (
        <p className="text-xs">
          {gt`Ask the person on that PC to open Team setup and type the team name “${{ team: home.teamName }}”.`}
        </p>
      ) : null}
    </div>
  );
}

function ShareChats({
  environmentId,
  team,
}: {
  environmentId: EnvironmentId;
  team: TeamWorkspaceState;
}) {
  const gt = useGT();
  const result = useAtomValue(teamWorkspaceEnvironment.candidates({ environmentId, input: {} }));
  const updateThread = useAtomCommand(teamWorkspaceEnvironment.updateThread);
  const [filter, setFilter] = useState("");
  const value = Option.getOrNull(AsyncResult.value(result));
  const people = team.model.people.map((section) => section.person);
  const query = filter.trim().toLowerCase();
  const threads = (value?.threads ?? []).filter(
    (thread) => query === "" || thread.title.toLowerCase().includes(query),
  );
  const machine = team.machines.find((entry) => entry.environmentId === environmentId);
  const patch = (thread: TeamCandidateThread, input: Omit<TeamThreadPatch, "threadId">) =>
    void updateThread({ environmentId, input: { threadId: thread.threadId, ...input } });

  return (
    <div className="flex flex-col gap-2 rounded-md border p-2">
      <div className="flex items-center gap-2 text-sm">
        <MonitorIcon aria-hidden className="size-4 text-muted-foreground" />
        <span className="font-medium">{machine?.label ?? gt`This PC`}</span>
      </div>
      {result._tag === "Initial" ? (
        <p className="text-xs text-muted-foreground">{gt`Reading chats…`}</p>
      ) : value === null ? (
        <p className="text-xs text-muted-foreground">
          {gt`Choose this PC's shared project above first.`}
        </p>
      ) : (
        <>
          <Input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder={gt`Find a chat by title`}
            aria-label={gt`Find a chat by title`}
          />
          <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
            {threads.length === 0 ? (
              <li className="text-xs text-muted-foreground">{gt`No chats in the shared project.`}</li>
            ) : null}
            {threads.map((thread) => (
              <li
                key={thread.threadId}
                className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-1 py-1 text-xs hover:bg-muted/50"
              >
                <span className="min-w-0 flex-1 truncate">
                  {thread.title}
                  {thread.delegated ? (
                    <span className="text-muted-foreground"> · {gt`delegated`}</span>
                  ) : null}
                </span>
                <label className="flex items-center gap-1">
                  <Switch
                    size="sm"
                    checked={thread.team?.shared === true}
                    onCheckedChange={(checked) => patch(thread, { shared: checked })}
                  />
                  {gt`Shared`}
                </label>
                <label className="flex items-center gap-1">
                  <Switch
                    size="sm"
                    checked={thread.team?.master === true}
                    // The owner is chosen beside it, never taken from the PC the chat runs on.
                    onCheckedChange={(checked) => patch(thread, { master: checked })}
                  />
                  <FlagIcon aria-hidden className="size-3" />
                  {gt`Master`}
                </label>
                <Select
                  value={thread.team?.owner?.id ?? ""}
                  onValueChange={(next) =>
                    patch(thread, {
                      owner: people.find((person) => person.id === next) ?? null,
                    })
                  }
                >
                  <SelectTrigger size="sm" className="w-32" aria-label={gt`Owner`}>
                    <SelectValue>
                      {thread.team?.owner?.name ?? (
                        <span className="text-muted-foreground">{gt`No owner`}</span>
                      )}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    <SelectItem value="">{gt`No owner`}</SelectItem>
                    {people.map((person) => (
                      <SelectItem key={person.id} value={person.id}>
                        {person.name}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
                {thread.team?.master === true && thread.team.owner === null ? (
                  <span className="basis-full text-right text-2xs text-muted-foreground">
                    {gt`Choose whose master this is.`}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function SetupBody() {
  const gt = useGT();
  const navigate = useNavigate();
  const team = useTeamWorkspace();
  const { environments } = useEnvironments();
  const operable = useEnvironmentsWithScope(environments, AuthOrchestrationOperateScope);
  const manageable = useEnvironmentsWithScope(environments, AuthSettingsWriteScope);
  const home = environments.find(
    (environment) => environment.environmentId === team.homeEnvironmentId,
  );
  const others = environments.filter(
    (environment) => environment.environmentId !== team.homeEnvironmentId,
  );
  const shareTargets = team.machines.filter(
    (machine) => machine.canManage && machine.state === "connected" && machine.operator !== null,
  );

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeTeamSetup();
      }}
    >
      <DialogPopup className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{gt`Team workspace setup`}</DialogTitle>
          <DialogDescription>
            {gt`Two people, each on their own PC, sharing one project. Every step can be changed later.`}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-4">
            <Step number={1} title={gt`You and this PC`}>
              {home ? (
                <MachineProfileForm
                  environment={home}
                  team={team}
                  isHome
                  defaults={{ teamName: "", teamId: null }}
                />
              ) : (
                <p className="text-xs text-muted-foreground">{gt`This app is not connected to its own PC yet.`}</p>
              )}
            </Step>

            <Step number={2} title={gt`Your partner's PC`}>
              {others.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {gt`No other PC is connected. On your partner's PC, open Settings → Connections and create a pairing link; open it here to connect.`}
                </p>
              ) : (
                others.map((environment) => (
                  <OtherMachine
                    key={environment.environmentId}
                    environment={environment}
                    team={team}
                    canManage={manageable.has(environment.environmentId)}
                    canOperate={operable.has(environment.environmentId)}
                  />
                ))
              )}
              <Button
                size="xs"
                variant="outline"
                className="self-start"
                onClick={() => {
                  closeTeamSetup();
                  void navigate({ to: "/settings/connections" });
                }}
              >
                <PlugIcon aria-hidden />
                {gt`Connect a PC`}
              </Button>
            </Step>

            <Step number={3} title={gt`What your partner can see and do`}>
              <ul className="flex list-disc flex-col gap-1 pl-5 text-xs">
                <li>
                  {gt`Team workspace lists only the chats you share from the shared project, plus the work those chats delegate. Your PC builds that list itself, so the Team view never receives your unshared chats.`}
                </li>
                <li>
                  {gt`Sharing does not narrow their connection. With the usual pairing link, your partner can still open any chat on your PC through Full T3, reply, and use its terminal.`}
                </li>
                <li>
                  {gt`A pairing link with only “View environment” ticked lets them read but not send, start or change anything. It still shows every chat on your PC in Full T3: T3 has no per-chat permission, so keep private work on a PC they are not connected to.`}
                </li>
                <li>
                  {gt`Noticeboard posts are copied to both PCs, so either PC can read the board while the other is off.`}
                </li>
              </ul>
            </Step>

            <Step number={4} title={gt`Choose what to share and your masters`}>
              {team.home === null ? (
                <p className="text-xs text-muted-foreground">{gt`Save step 1 first.`}</p>
              ) : shareTargets.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {gt`Pick a shared project in step 1 first.`}
                </p>
              ) : (
                shareTargets.map((machine) => (
                  <ShareChats
                    key={machine.environmentId}
                    environmentId={machine.environmentId}
                    team={team}
                  />
                ))
              )}
              <p className="text-2xs text-muted-foreground">
                {gt`A master is a chat you lead the work from. Masters show first under their owner's name, in the order you designate them.`}
              </p>
            </Step>
          </div>
        </DialogPanel>
        <DialogFooter>
          <Button onClick={closeTeamSetup}>{gt`Done`}</Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
