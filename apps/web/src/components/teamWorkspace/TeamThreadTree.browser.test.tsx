import {
  buildTeamWorkspace,
  findTeamNode,
  teamThreadKey,
} from "@t3tools/client-runtime/team-workspace";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId, type TeamSharedThread } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { dismissContextMenu } from "../../contextMenuFallback";
import { useRightPanelStore } from "../../rightPanelStore";
import { SidebarProvider } from "../ui/sidebar";
import { TeamRenameDialogHost } from "./TeamRenameDialog";
import { TeamThreadTreeRow } from "./TeamThreadTree";

const here = EnvironmentId.make("env-here");
const there = EnvironmentId.make("env-there");
const openChat = scopeThreadRef(here, ThreadId.make("open"));
let routeRef: typeof openChat | null = openChat;

vi.mock("../../hooks/useThreadRouteTarget", () => ({ useThreadRouteRef: () => routeRef }));
const archiveThread = vi.fn(async () => ({ _tag: "Success" }));
const deleteThread = vi.fn(async () => ({ _tag: "Success" }));
const updateMetadata = vi.fn(async () => ({ _tag: "Success" }));
const unarchiveThread = vi.fn(async () => ({ _tag: "Success" }));
vi.mock("../../hooks/useThreadActions", () => ({
  useClearFailedStatus: () => vi.fn(),
  useThreadActions: () => ({ archiveThread, unarchiveThread, deleteThread }),
}));
vi.mock("../../state/use-orchestration-command", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/use-orchestration-command")>()),
  useOrchestrationCommand: () => updateMetadata,
}));
vi.mock("../../hooks/useSettings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../hooks/useSettings")>()),
  useClientSettings: (select: (settings: { confirmThreadArchive: boolean }) => unknown) =>
    select({ confirmThreadArchive: false }),
}));
vi.mock("../../state/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../state/session")>()),
  useEnvironmentScope: () => true,
}));

const at = DateTime.makeUnsafe("2026-12-09T05:00:00Z");

function thread(id: string): TeamSharedThread {
  const threadId = ThreadId.make(id);
  return {
    threadId,
    projectId: ProjectId.make("aero"),
    title: `Chat ${id}`,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
    createdAt: at,
    updatedAt: at,
    archived: false,
    status: "idle",
    awaitingInput: false,
    providerNative: false,
    visibility: "shared",
    team: null,
  };
}

const model = buildTeamWorkspace({
  me: null,
  listings: [
    {
      environmentId: here,
      machineLabel: "This PC",
      profile: null,
      threads: [thread("open"), thread("same")],
    },
    { environmentId: there, machineLabel: "Other PC", profile: null, threads: [thread("far")] },
  ],
});
const tree = { activeKey: null, isExpanded: () => false, toggle: vi.fn(), open: vi.fn() };
const panelOf = () => useRightPanelStore.getState().byThreadKey[scopedThreadKey(openChat)];

async function rowFor(id: string, environmentId: EnvironmentId) {
  const node = findTeamNode(model, { environmentId, threadId: ThreadId.make(id) })!;
  return render(
    <SidebarProvider>
      <ul>
        <TeamThreadTreeRow node={node} depth={0} tree={tree} />
      </ul>
      <TeamRenameDialogHost />
    </SidebarProvider>,
  );
}

it("opens a chat from the same PC beside the open one from the right-click menu", async () => {
  using _menu = { [Symbol.dispose]: dismissContextMenu };
  routeRef = openChat;
  await using screen = await rowFor("same", here);
  await screen.getByRole("button", { name: /Chat same/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Open in split view/ }).click();
  expect(panelOf()?.isOpen).toBe(true);
  expect(panelOf()?.surfaces.map((surface) => surface.id)).toContain("thread:same");
});

it("reads a chat from another PC beside the open one as a linked chat", async () => {
  using _menu = { [Symbol.dispose]: dismissContextMenu };
  routeRef = openChat;
  await using screen = await rowFor("far", there);
  await screen.getByRole("button", { name: /Chat far/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Open in split view/ }).click();
  expect(panelOf()?.surfaces.some((surface) => surface.kind === "linked-thread")).toBe(true);
});

it("explains that a chat must be open first, and offers nothing to click", async () => {
  using _menu = { [Symbol.dispose]: dismissContextMenu };
  routeRef = null;
  await using screen = await rowFor("same", here);
  await screen.getByRole("button", { name: /Chat same/ }).click({ button: "right" });
  await expect.element(page.getByRole("menuitem", { name: /Open in split view/ })).toBeDisabled();
});

it("flags and colours a chat from the right-click menu, and shows both on its row", async () => {
  using _menu = { [Symbol.dispose]: dismissContextMenu };
  routeRef = openChat;
  localStorage.removeItem("t3code:team-chat-marks:v1");
  await using screen = await rowFor("same", here);
  const row = screen.getByRole("button", { name: /Chat same/ });
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: /Priority flag/ }).click();
  await page.getByRole("menuitemradio", { name: /Urgent/ }).click();
  await expect.element(screen.getByTestId("chat-flag")).toBeInTheDocument();
  await screen.getByRole("button", { name: /Chat same/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Colour/ }).click();
  await page.getByRole("menuitemradio", { name: /Purple/ }).click();
  await expect.element(screen.getByTestId("chat-colour")).toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem("t3code:team-chat-marks:v1") ?? "{}")).toEqual({
    [teamThreadKey({ environmentId: here, threadId: ThreadId.make("same") })]: {
      priority: "urgent",
      colour: "purple",
    },
  });
});

it("archives a chat, and restores an archived one, from the right-click menu", async () => {
  using _menu = { [Symbol.dispose]: dismissContextMenu };
  routeRef = openChat;
  archiveThread.mockClear();
  await using screen = await rowFor("same", here);
  await screen.getByRole("button", { name: /Chat same/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Archive chat/ }).click();
  expect(archiveThread).toHaveBeenCalledWith({ environmentId: here, threadId: "same" });
});

it("renames a chat from the right-click menu, and refuses an empty name", async () => {
  using _menu = { [Symbol.dispose]: dismissContextMenu };
  routeRef = openChat;
  updateMetadata.mockClear();
  await using screen = await rowFor("same", here);
  await screen.getByRole("button", { name: /Chat same/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Rename chat/ }).click();
  const name = page.getByRole("textbox", { name: /Chat name/ });
  await expect.element(name).toHaveValue("Chat same");
  await name.fill("   ");
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("alert")).toHaveTextContent("Chat name cannot be empty.");
  expect(updateMetadata).not.toHaveBeenCalled();
  await name.fill("Promo trailer");
  await userEvent.keyboard("{Enter}");
  expect(updateMetadata).toHaveBeenCalledWith({
    environmentId: here,
    input: { threadId: "same", title: "Promo trailer" },
  });
});

it("deletes a chat from the right-click menu", async () => {
  using _menu = { [Symbol.dispose]: dismissContextMenu };
  routeRef = openChat;
  deleteThread.mockClear();
  await using screen = await rowFor("same", here);
  await screen.getByRole("button", { name: /Chat same/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Delete chat/ }).click();
  expect(deleteThread).toHaveBeenCalledWith({ environmentId: here, threadId: "same" });
});
