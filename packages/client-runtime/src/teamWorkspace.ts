import type {
  EnvironmentId,
  TeamBoardPost,
  TeamPerson,
  TeamSharedThread,
  TeamThreadRef,
  TeamWorkspaceProfile,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

/**
 * Team workspace's view of what each connected environment shares. People, machines and agents
 * stay separate: a thread's person is only ever the owner someone set, or the owner of the master
 * its delegation chain leads back to. The machine it runs on says nothing about either.
 */

export interface TeamListing {
  readonly environmentId: EnvironmentId;
  /** The machine's name: its team profile's, else the connection's label. */
  readonly machineLabel: string;
  readonly profile: TeamWorkspaceProfile | null;
  readonly threads: ReadonlyArray<TeamSharedThread>;
}

export const teamThreadKey = (ref: TeamThreadRef): string =>
  `${ref.environmentId}\u0000${ref.threadId}`;

export type TeamParentSource = "subagent" | "delegation" | "association";

export interface TeamParentLink {
  readonly ref: TeamThreadRef;
  readonly source: TeamParentSource;
  /** The title the child recorded for its parent, for when the parent cannot be read. */
  readonly recordedTitle: string | null;
}

/**
 * The chat that directly assigned this one, from upstream delegation records first: a local
 * subagent's parent, then the linked environment's thread that delegated it. Only an old thread
 * without either uses the association someone set by hand. Forks are not delegation.
 */
function teamParentOf(
  environmentId: EnvironmentId,
  thread: Pick<TeamSharedThread, "lineage" | "delegatedFrom" | "team">,
): TeamParentLink | null {
  if (thread.lineage.relationshipToParent === "subagent" && thread.lineage.parentThreadId) {
    return {
      ref: { environmentId, threadId: thread.lineage.parentThreadId },
      source: "subagent",
      recordedTitle: null,
    };
  }
  if (thread.delegatedFrom != null) {
    return {
      ref: {
        environmentId: thread.delegatedFrom.environmentId,
        threadId: thread.delegatedFrom.threadId,
      },
      source: "delegation",
      recordedTitle: thread.delegatedFrom.title,
    };
  }
  if (thread.team?.associatedParent != null) {
    return { ref: thread.team.associatedParent, source: "association", recordedTitle: null };
  }
  return null;
}

export interface TeamNode {
  readonly key: string;
  readonly ref: TeamThreadRef;
  readonly thread: TeamSharedThread;
  readonly machineLabel: string;
  readonly parent: TeamParentLink | null;
  readonly children: ReadonlyArray<TeamNode>;
}

export interface TeamPersonSection {
  readonly person: TeamPerson;
  readonly isMe: boolean;
  readonly masters: ReadonlyArray<TeamNode>;
  readonly otherChats: ReadonlyArray<TeamNode>;
}

/** Delegated work whose parent chat is not listed: not shared, or on a machine that is offline. */
export interface TeamDetachedGroup {
  readonly parent: TeamThreadRef;
  readonly recordedTitle: string | null;
  readonly nodes: ReadonlyArray<TeamNode>;
}

export interface TeamWorkspaceModel {
  readonly people: ReadonlyArray<TeamPersonSection>;
  /** Shared chats nobody set an owner for: shown apart, never guessed into a section. */
  readonly unowned: ReadonlyArray<TeamNode>;
  readonly detached: ReadonlyArray<TeamDetachedGroup>;
  readonly byKey: ReadonlyMap<string, TeamNode>;
}

const byStableOrder = (a: TeamNode, b: TeamNode) =>
  DateTime.toEpochMillis(a.thread.createdAt) - DateTime.toEpochMillis(b.thread.createdAt) ||
  (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

const byMasterOrder = (a: TeamNode, b: TeamNode) =>
  (a.thread.team?.masterOrder ?? Number.MAX_SAFE_INTEGER) -
    (b.thread.team?.masterOrder ?? Number.MAX_SAFE_INTEGER) || byStableOrder(a, b);

/**
 * Builds the sections. Ordering uses only what someone set or what never changes (designation
 * order, creation time), so opening, reading or replying to a chat never moves it.
 */
export function buildTeamWorkspace(input: {
  readonly listings: ReadonlyArray<TeamListing>;
  readonly me: TeamPerson | null;
}): TeamWorkspaceModel {
  type Draft = Omit<TeamNode, "children" | "thread"> & {
    children: Draft[];
    thread: TeamSharedThread;
  };
  const drafts = new Map<string, Draft>();
  for (const listing of input.listings) {
    for (const thread of listing.threads) {
      const ref = { environmentId: listing.environmentId, threadId: thread.threadId };
      const key = teamThreadKey(ref);
      drafts.set(key, {
        key,
        ref,
        thread,
        machineLabel: listing.machineLabel,
        parent: teamParentOf(listing.environmentId, thread),
        children: [],
      });
    }
  }
  const roots: Draft[] = [];
  const detached = new Map<string, { parent: TeamParentLink; nodes: Draft[] }>();
  for (const draft of drafts.values()) {
    const parentKey = draft.parent ? teamThreadKey(draft.parent.ref) : null;
    const parent = parentKey === null ? undefined : drafts.get(parentKey);
    if (parent !== undefined && parent !== draft && !leadsBackTo(parent, draft, drafts)) {
      parent.children.push(draft);
    } else if (draft.parent !== null && parent === undefined) {
      const group = detached.get(parentKey!) ?? { parent: draft.parent, nodes: [] };
      group.nodes.push(draft);
      detached.set(parentKey!, group);
    } else {
      roots.push(draft);
    }
  }
  for (const node of drafts.values()) {
    if (node.thread.archived || node.thread.providerNative) continue;
    const work =
      node.thread.awaitingInput || node.thread.delegatedWork === "needs-input"
        ? "needs-input"
        : node.thread.delegatedWork === "working" ||
            ["preparing", "queued", "starting", "running", "waiting"].includes(node.thread.status)
          ? "working"
          : undefined;
    if (work === undefined) continue;
    const seen = new Set([node.key]);
    let current = node;
    while (current.parent && current.parent.source !== "association") {
      const parent = drafts.get(teamThreadKey(current.parent.ref));
      if (!parent || parent.thread.archived || seen.has(parent.key)) break;
      seen.add(parent.key);
      if (parent.thread.delegatedWork !== "needs-input") {
        parent.thread = { ...parent.thread, delegatedWork: work };
      }
      current = parent;
    }
  }

  const sortTree = (nodes: Draft[]) => {
    nodes.sort(byStableOrder);
    for (const node of nodes) sortTree(node.children);
  };
  sortTree(roots);
  for (const group of detached.values()) sortTree(group.nodes);

  const people = new Map<string, TeamPerson>();
  if (input.me) people.set(input.me.id, input.me);
  for (const listing of input.listings) {
    if (listing.profile) people.set(listing.profile.operator.id, listing.profile.operator);
  }
  for (const draft of drafts.values()) {
    const owner = draft.thread.team?.owner;
    if (owner && !people.has(owner.id)) people.set(owner.id, owner);
  }

  const sections: TeamPersonSection[] = [...people.values()]
    .map((person) => {
      const owned = roots.filter((node) => node.thread.team?.owner?.id === person.id);
      return {
        person,
        isMe: input.me?.id === person.id,
        masters: owned.filter((node) => node.thread.team?.master === true).sort(byMasterOrder),
        otherChats: owned.filter(
          (node) => node.thread.team?.master !== true && node.thread.team?.shared === true,
        ),
      };
    })
    .sort((a, b) => Number(b.isMe) - Number(a.isMe) || a.person.name.localeCompare(b.person.name));

  return {
    people: sections,
    unowned: roots.filter((node) => node.thread.team?.owner == null),
    detached: [...detached.values()].map((group) => ({
      parent: group.parent.ref,
      recordedTitle: group.parent.recordedTitle,
      nodes: group.nodes,
    })),
    byKey: drafts,
  };
}

/** Whether `candidate`'s own ancestry reaches `node`, which would make a cycle. */
function leadsBackTo(
  candidate: Omit<TeamNode, "children">,
  node: Omit<TeamNode, "children">,
  all: ReadonlyMap<string, Omit<TeamNode, "children">>,
): boolean {
  const seen = new Set<string>();
  let current: Omit<TeamNode, "children"> | undefined = candidate;
  while (current !== undefined && !seen.has(current.key)) {
    if (current.key === node.key) return true;
    seen.add(current.key);
    current = current.parent ? all.get(teamThreadKey(current.parent.ref)) : undefined;
  }
  return false;
}

export interface TeamAncestry {
  /** From the top-most listed ancestor down to the chat itself. */
  readonly path: ReadonlyArray<TeamNode>;
  /** The parent above the top of `path` that is not listed, with the title it was recorded with. */
  readonly unreachableParent: TeamParentLink | null;
  /** The chat's origin when the top of the path is a master. */
  readonly master: TeamNode | null;
  /** The master's owner: who the work is for. Null when the chain does not reach an owned master. */
  readonly originPerson: TeamPerson | null;
}

export function teamAncestry(
  model: Pick<TeamWorkspaceModel, "byKey">,
  key: string,
): TeamAncestry | null {
  const start = model.byKey.get(key);
  if (start === undefined) return null;
  const path: TeamNode[] = [];
  const seen = new Set<string>();
  let current: TeamNode | undefined = start;
  let unreachableParent: TeamParentLink | null = null;
  while (current !== undefined && !seen.has(current.key)) {
    seen.add(current.key);
    path.unshift(current);
    if (current.parent === null) break;
    const next = model.byKey.get(teamThreadKey(current.parent.ref));
    if (next === undefined) unreachableParent = current.parent;
    current = next;
  }
  const top = path[0]!;
  const master = unreachableParent === null && top.thread.team?.master === true ? top : null;
  return {
    path,
    unreachableParent,
    master,
    originPerson: master?.thread.team?.owner ?? null,
  };
}

/** Every chat someone assigned to `person`, as the same canonical nodes the tree holds. */
export function teamAssignedTo(
  model: Pick<TeamWorkspaceModel, "byKey">,
  person: TeamPerson,
): ReadonlyArray<TeamNode> {
  return [...model.byKey.values()]
    .filter((node) => node.thread.team?.assignee?.id === person.id)
    .sort(byStableOrder);
}

/** Matches threads by id only. Titles repeat across people and machines and are never a key. */
export function findTeamNode(
  model: Pick<TeamWorkspaceModel, "byKey">,
  ref: TeamThreadRef,
): TeamNode | null {
  return model.byKey.get(teamThreadKey(ref)) ?? null;
}

export interface MergedBoard {
  /** Newest first; open posts before resolved ones. */
  readonly posts: ReadonlyArray<TeamBoardPost>;
  /** Posts each environment lacks or holds an older state of, to copy there. */
  readonly behind: ReadonlyMap<EnvironmentId, ReadonlyArray<TeamBoardPost>>;
}

/**
 * Joins the boards the environments hold. A post is the same post wherever it is copied, so it
 * appears once; its resolved state is the one most recently changed.
 */
export function mergeTeamBoards(
  boards: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly posts: ReadonlyArray<TeamBoardPost>;
  }>,
): MergedBoard {
  const latest = new Map<string, TeamBoardPost>();
  for (const board of boards) {
    for (const post of board.posts) {
      const known = latest.get(post.id);
      if (known === undefined || DateTime.isGreaterThan(post.stateAt, known.stateAt)) {
        latest.set(
          post.id,
          known === undefined ? post : { ...known, resolved: post.resolved, stateAt: post.stateAt },
        );
      }
    }
  }
  const behind = new Map<EnvironmentId, TeamBoardPost[]>();
  for (const board of boards) {
    const held = new Map(board.posts.map((post) => [post.id, post]));
    const missing = [...latest.values()].filter((post) => {
      const mine = held.get(post.id);
      return mine === undefined || DateTime.isGreaterThan(post.stateAt, mine.stateAt);
    });
    if (missing.length > 0) behind.set(board.environmentId, missing);
  }
  const posts = [...latest.values()].sort(
    (a, b) =>
      Number(a.resolved !== null) - Number(b.resolved !== null) ||
      DateTime.toEpochMillis(b.createdAt) - DateTime.toEpochMillis(a.createdAt) ||
      (a.id < b.id ? 1 : -1),
  );
  return { posts, behind };
}

/** A person id from a name, for setup: lowercase letters, digits and dashes. */
export function teamSlug(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug.length > 0 ? slug : "person";
}

export type TeamThreadAccess =
  | { readonly kind: "reply" }
  | { readonly kind: "watch" }
  | { readonly kind: "provider-subagent"; readonly parent: TeamParentLink | null }
  | { readonly kind: "archived" }
  | { readonly kind: "connect"; readonly phase: "offline" | "connecting" | "signed-out" };

/**
 * What the person can do with a chat right now, from the real connection and grant: reply needs a
 * live connection holding `orchestration:operate`; a provider's own subagent never takes messages.
 */
export function teamThreadAccess(input: {
  readonly thread: Pick<TeamSharedThread, "providerNative" | "archived">;
  readonly parent: TeamParentLink | null;
  readonly connection: "connected" | "connecting" | "offline" | "signed-out";
  readonly canOperate: boolean;
}): TeamThreadAccess {
  if (input.connection !== "connected") return { kind: "connect", phase: input.connection };
  if (input.thread.archived) return { kind: "archived" };
  if (input.thread.providerNative) return { kind: "provider-subagent", parent: input.parent };
  return input.canOperate ? { kind: "reply" } : { kind: "watch" };
}
