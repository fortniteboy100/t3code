import { buildTeamWorkspace } from "@t3tools/client-runtime/team-workspace";
import {
  EnvironmentId,
  NodeId,
  ProjectId,
  ThreadId,
  type TeamDelegatedTask,
  type TeamSharedThread,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { dismissContextMenu } from "../../contextMenuFallback";
import { useClearFailedStatus } from "../../hooks/useThreadActions";
import type { TeamMachine } from "../../state/teamWorkspace";
import { buildCommandCentreActivity } from "./commandCentreActivity";
import { SidebarProvider } from "../ui/sidebar";
import { CommandCentreMap } from "./CommandCentreMap";
import { CommandCentreTimeline } from "./CommandCentreTimeline";
import { buildTimeline } from "./commandCentreTimelineLogic";

vi.mock("../../hooks/useThreadActions", () => ({
  useClearFailedStatus: vi.fn(),
  useThreadActions: () => ({
    archiveThread: vi.fn(),
    unarchiveThread: vi.fn(),
    deleteThread: vi.fn(),
  }),
}));
vi.mock("../../state/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/session")>()),
  useEnvironmentScope: () => true,
}));

const now = Date.parse("2026-12-09T05:00:00Z");
const startedAt = DateTime.makeUnsafe(now - 120_000);
const completedAt = DateTime.makeUnsafe(now - 60_000);
const environmentId = EnvironmentId.make("test-pc");
const machine: TeamMachine = {
  environmentId,
  label: "Test PC",
  operator: null,
  state: "offline",
  canOperate: false,
  canManage: false,
  isHome: true,
  stale: true,
};
const modelSelection = { requested: "sonnet", executed: null };
const master = { environmentId, threadId: ThreadId.make("master") };
const childRef = (name: string) => ({ environmentId, threadId: ThreadId.make(name) });

function thread(title: string, patch: Partial<TeamSharedThread> = {}): TeamSharedThread {
  const { threadId } = childRef(title);
  return {
    threadId,
    projectId: ProjectId.make("test-project"),
    title,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
    createdAt: startedAt,
    updatedAt: completedAt,
    archived: false,
    status: "failed",
    awaitingInput: false,
    providerNative: false,
    visibility: "shared",
    team: null,
    ...patch,
  };
}

function task(title: string, hasChild = true): TeamDelegatedTask {
  return {
    id: NodeId.make(title),
    title,
    child: hasChild ? childRef(title) : null,
    remoteLabel: null,
    model: modelSelection,
    status: "failed",
    startedAt,
    completedAt,
    updatedAt: completedAt,
  };
}

it("clears a failed agent card by right-click or keyboard and distinguishes unavailable failures", async () => {
  const clear = vi.fn();
  const dismiss = vi.fn();
  vi.mocked(useClearFailedStatus).mockReturnValue(clear);
  using _menu = { [Symbol.dispose]: dismissContextMenu };
  const model = buildTeamWorkspace({
    me: null,
    listings: [
      {
        environmentId,
        machineLabel: machine.label,
        profile: null,
        threads: [
          thread("master", {
            activityRun: { status: "failed", model: modelSelection, startedAt, completedAt },
            team: {
              owner: null,
              assignee: null,
              shared: true,
              master: true,
              masterOrder: 0,
              associatedParent: null,
              updatedAt: completedAt,
            },
            tasks: [
              task("Error"),
              task("No chat", false),
              task("Limited"),
              task("Stopped"),
              task("Seen"),
            ],
          }),
          thread("Error"),
          thread("Limited", { lastErrorClass: "usage_limit" }),
          thread("Stopped", { latestRunStopRequested: true }),
          thread("Seen", { lastVisitedAt: DateTime.makeUnsafe(now) }),
        ],
      },
    ],
  });
  const machines = [machine];
  const { rows } = buildCommandCentreActivity(model, machines, now);
  await using screen = await render(
    <SidebarProvider>
      <CommandCentreMap
        model={model}
        machines={machines}
        rows={rows}
        count={0}
        now={now}
        onOpen={vi.fn()}
        onDismiss={dismiss}
      />
      <CommandCentreTimeline lanes={buildTimeline(model, rows, now)} now={now} onOpen={vi.fn()} />
    </SidebarProvider>,
  );
  const map = screen.getByRole("region", { name: "Agent map" });
  const timeline = screen.getByRole("region", { name: "Agent timeline" });
  const failedCard = map.getByRole("button", { name: /Failed.*Error/ });
  const item = page.getByRole("menuitem", { name: "Clear failed status", exact: true });
  await failedCard.click({ button: "right" });
  await item.click();
  expect(clear).toHaveBeenLastCalledWith(childRef("Error"), DateTime.formatIso(completedAt));

  await failedCard.click();
  await userEvent.keyboard("{Shift>}{F10}{/Shift}");
  await expect.element(item).toBeVisible();
  item.element().focus();
  await userEvent.keyboard("{Enter}");
  expect(clear).toHaveBeenCalledTimes(2);

  for (const button of [
    map.getByRole("button", { name: /master.*Failed/, exact: false }).first(),
    timeline.getByRole("button", { name: "master", exact: true }),
    timeline.getByRole("button", { name: /master.*sonnet/ }),
  ]) {
    await button.click({ button: "right" });
    await item.click();
    expect(clear).toHaveBeenLastCalledWith(master, DateTime.formatIso(completedAt));
  }

  // A failed task with no chat has nowhere to record a clear, so the menu hides it here instead.
  await map.getByRole("button", { name: /Failed.*No chat/ }).click({ button: "right" });
  await expect.element(item).not.toBeInTheDocument();
  await page.getByRole("menuitem", { name: /Clear from Command centre/ }).click();

  // Finished work is kept behind a toggle, so it does not sit in the list.
  expect(map.getByRole("button", { name: /Stopped.*Stopped/ }).elements()).toHaveLength(0);
  await map.getByRole("button", { name: /Show finished \(1\)/ }).click();
  for (const label of [/Paused.*Limited/, /Stopped.*Stopped/]) {
    await map.getByRole("button", { name: label }).click({ button: "right" });
    await expect.element(item).not.toBeInTheDocument();
    await page.getByRole("menuitem", { name: /Clear from Command centre/ }).click();
  }
  expect(dismiss.mock.calls.map(([cleared]) => cleared[0].title)).toEqual([
    "No chat",
    "Limited",
    "Stopped",
  ]);
  // A failure the person already cleared leaves the Command centre; its chat is still shared.
  expect(rows.some((row) => row.title === "Seen")).toBe(false);
  expect(map.getByRole("button", { name: /Seen/ }).elements()).toHaveLength(0);
  expect([...model.byKey.values()].some(({ thread }) => thread.title === "Seen")).toBe(true);
  // Every tile names its model's company and shows the whole title.
  await expect.element(map.getByTestId("model-company").first()).toHaveTextContent("Claude");
});

function masterWith(tasks: readonly TeamDelegatedTask[]) {
  return thread("master", {
    status: "idle",
    team: {
      owner: null,
      assignee: null,
      shared: true,
      master: true,
      masterOrder: 0,
      associatedParent: null,
      updatedAt: completedAt,
    },
    tasks,
  });
}

it("lists only live work per master, keeps finished work behind a toggle, and opens each chat", async () => {
  const onOpen = vi.fn();
  vi.mocked(useClearFailedStatus).mockReturnValue(vi.fn());
  const doing = { ...task("Doing the work"), status: "running" as const, completedAt: null };
  const model = buildTeamWorkspace({
    me: null,
    listings: [
      {
        environmentId,
        machineLabel: machine.label,
        profile: null,
        threads: [
          masterWith([doing, { ...task("Old job"), status: "completed" as const }]),
          thread("Doing the work", { status: "running" }),
          thread("Old job", { status: "idle" }),
        ],
      },
    ],
  });
  const { rows } = buildCommandCentreActivity(model, [machine], now);
  await using screen = await render(
    <SidebarProvider>
      <CommandCentreMap
        model={model}
        machines={[machine]}
        rows={rows}
        count={1}
        now={now}
        onOpen={onOpen}
        onDismiss={vi.fn()}
      />
    </SidebarProvider>,
  );
  const map = screen.getByRole("region", { name: "Agent map" });
  // The master opens by itself because something is running under it.
  await expect.element(map.getByRole("button", { name: /Working.*Doing the work/ })).toBeVisible();
  expect(map.getByText("Old job").elements()).toHaveLength(0);
  await map.getByRole("button", { name: /Show finished \(1\)/ }).click();
  await expect.element(map.getByText("Old job")).toBeVisible();
  await map.getByRole("button", { name: /Hide finished/ }).click();
  expect(map.getByText("Old job").elements()).toHaveLength(0);

  await map.getByRole("button", { name: /Working.*Doing the work/ }).click();
  expect(onOpen).toHaveBeenLastCalledWith(childRef("Doing the work"));
  await map.getByRole("button", { name: "Open master" }).click();
  expect(onOpen).toHaveBeenLastCalledWith(master);

  // The master can be folded away, and opened again.
  const toggle = map.getByRole("button", { name: /master.*working/ });
  await toggle.click();
  expect(map.getByText("Doing the work").elements()).toHaveLength(0);
  await toggle.click();
  await expect.element(map.getByText("Doing the work")).toBeVisible();
  // Each PC's list scrolls on its own.
  await expect.element(map.getByTestId("machine-scroll")).toHaveClass("overflow-y-auto");
});

it("leaves a master with nothing running closed", async () => {
  vi.mocked(useClearFailedStatus).mockReturnValue(vi.fn());
  const model = buildTeamWorkspace({
    me: null,
    listings: [
      {
        environmentId,
        machineLabel: machine.label,
        profile: null,
        threads: [
          masterWith([{ ...task("Old job"), status: "completed" as const }]),
          thread("Old job", { status: "idle" }),
        ],
      },
    ],
  });
  const { rows } = buildCommandCentreActivity(model, [machine], now);
  await using screen = await render(
    <SidebarProvider>
      <CommandCentreMap
        model={model}
        machines={[machine]}
        rows={rows}
        count={0}
        now={now}
        onOpen={vi.fn()}
        onDismiss={vi.fn()}
      />
    </SidebarProvider>,
  );
  const map = screen.getByRole("region", { name: "Agent map" });
  const header = map.getByRole("button", { name: /master/ }).first();
  await expect.element(header).toHaveAttribute("aria-expanded", "false");
  expect(map.getByText("Old job").elements()).toHaveLength(0);
  await header.click();
  await expect.element(map.getByText("Nothing is running or needs you.")).toBeVisible();
});
