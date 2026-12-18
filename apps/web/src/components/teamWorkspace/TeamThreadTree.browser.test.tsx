import { buildTeamWorkspace, findTeamNode } from "@t3tools/client-runtime/team-workspace";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId, type TeamSharedThread } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { dismissContextMenu } from "../../contextMenuFallback";
import { useRightPanelStore } from "../../rightPanelStore";
import { SidebarProvider } from "../ui/sidebar";
import { TeamThreadTreeRow } from "./TeamThreadTree";

const here = EnvironmentId.make("env-here");
const there = EnvironmentId.make("env-there");
const openChat = scopeThreadRef(here, ThreadId.make("open"));
let routeRef: typeof openChat | null = openChat;

vi.mock("../../hooks/useThreadRouteTarget", () => ({ useThreadRouteRef: () => routeRef }));
vi.mock("../../hooks/useThreadActions", () => ({ useClearFailedStatus: () => vi.fn() }));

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
