import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { findTeamNode } from "@t3tools/client-runtime/team-workspace";
import {
  TEAM_POST_BODY_MAX_LENGTH,
  type MessageId,
  type ScopedThreadRef,
  type TeamBoardPost,
  type TeamPostPin,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { useGT } from "gt-react";
import { CheckIcon, ChevronRightIcon, PinIcon, PlusIcon, RotateCcwIcon } from "lucide-react";
import { useState } from "react";

import { useThreadShell } from "../../state/entities";
import {
  teamWorkspaceEnvironment,
  useTeamWorkspace,
  useWorkspaceView,
  type TeamBoardState,
  type TeamWorkspaceState,
} from "../../state/teamWorkspace";
import { useAtomCommand } from "../../state/use-atom-command";
import { cn, randomUUID } from "../../lib/utils";
import { openThreadFindOnQuery } from "../chat/threadFindStore";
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
import { Textarea } from "../ui/textarea";
import { EXCERPT_LENGTH, findQueryFor, plainExcerpt } from "./TeamBoard.logic";
import { formatTeamTimestamp, useOpenTeamThread } from "./teamWorkspacePresentation";
import {
  closeTeamComposer,
  openTeamComposer,
  setTeamBoardOpen,
  useTeamWorkspaceUi,
  type TeamPinRequest,
} from "./teamWorkspaceUi";

/** Opens the pinned chat at the pinned message, as a search result does. */
function useOpenPin() {
  const openThread = useOpenTeamThread();
  return (pin: TeamPostPin) => {
    const ref: ScopedThreadRef = pin.thread;
    openThread(ref);
    const query = pin.messageId === null ? null : findQueryFor(pin.excerpt);
    if (pin.messageId !== null && query !== null) {
      openThreadFindOnQuery(scopedThreadKey(ref), {
        query,
        start: { entryId: pin.messageId, occurrence: 0 },
      });
    }
  };
}

function PinnedMessage({ pin, team }: { pin: TeamPostPin; team: TeamWorkspaceState }) {
  const gt = useGT();
  const openPin = useOpenPin();
  const openThread = useOpenTeamThread();
  const shell = useThreadShell(pin.thread);
  const machine = team.machines.find((entry) => entry.environmentId === pin.thread.environmentId);
  const connected = machine?.state === "connected";
  const available = shell !== null;
  const reason = available
    ? null
    : machine === undefined
      ? gt`The chat is on a PC that is not connected here. The excerpt is a copy kept with the post.`
      : !connected
        ? gt`${{ machine: machine.label }} is offline. The excerpt is a copy kept with the post.`
        : gt`The chat was deleted or archived. The excerpt is a copy kept with the post.`;
  return (
    <div className="flex flex-col gap-1 rounded-md border-l-2 border-border bg-muted/40 px-2 py-1">
      <span className="truncate text-2xs text-muted-foreground">
        {pin.parent
          ? gt`Pinned from “${{ title: pin.threadTitle }}” in “${{ parent: pin.parent.title }}”`
          : gt`Pinned from “${{ title: pin.threadTitle }}”`}
      </span>
      {pin.excerpt ? (
        <blockquote className="line-clamp-4 text-xs whitespace-pre-wrap">{pin.excerpt}</blockquote>
      ) : null}
      {reason ? <p className="text-2xs text-muted-foreground italic">{reason}</p> : null}
      <div className="flex flex-wrap gap-1">
        <Button size="xs" variant="ghost" disabled={!available} onClick={() => openPin(pin)}>
          {pin.messageId ? gt`Open message` : gt`Open chat`}
        </Button>
        {pin.parent ? (
          <Button
            size="xs"
            variant="ghost"
            disabled={!available}
            onClick={() => pin.parent && openThread(pin.parent.thread)}
          >
            {gt`Open parent chat`}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function BoardPost({
  post,
  team,
  onResolve,
  busy,
}: {
  post: TeamBoardPost;
  team: TeamWorkspaceState;
  onResolve: (post: TeamBoardPost, resolved: boolean) => void;
  busy: boolean;
}) {
  const gt = useGT();
  return (
    <article
      className={cn(
        "flex flex-col gap-1.5 rounded-md border p-2 text-xs",
        post.resolved && "opacity-70",
      )}
      data-team-post={post.id}
    >
      <header className="flex min-w-0 items-baseline gap-1.5">
        <span className="truncate font-semibold">{post.author.name}</span>
        <time
          className="shrink-0 text-2xs text-muted-foreground"
          dateTime={DateTime.formatIso(post.createdAt)}
        >
          {formatTeamTimestamp(post.createdAt)}
        </time>
      </header>
      {post.body ? <p className="whitespace-pre-wrap">{post.body}</p> : null}
      {post.pin ? <PinnedMessage pin={post.pin} team={team} /> : null}
      <footer className="flex min-w-0 items-center gap-2">
        {post.resolved ? (
          <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">
            {gt`Resolved by ${{ name: post.resolved.by.name }}, ${{ time: formatTeamTimestamp(post.resolved.at) }}`}
          </span>
        ) : (
          <span className="flex-1" />
        )}
        <Button
          size="xs"
          variant="outline"
          disabled={busy}
          onClick={() => onResolve(post, post.resolved === null)}
        >
          {post.resolved ? <RotateCcwIcon aria-hidden /> : <CheckIcon aria-hidden />}
          {post.resolved ? gt`Reopen` : gt`Resolve`}
        </Button>
      </footer>
    </article>
  );
}

/** The noticeboard, folded by default and silent: no toasts, no badges beyond a count. */
export function TeamBoardPanel({
  team,
  board,
}: {
  team: TeamWorkspaceState;
  board: TeamBoardState;
}) {
  const gt = useGT();
  const open = useTeamWorkspaceUi((state) => state.boardOpen);
  const [showResolved, setShowResolved] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const mergePosts = useAtomCommand(teamWorkspaceEnvironment.mergePosts);
  const setPostResolved = useAtomCommand(teamWorkspaceEnvironment.setPostResolved);
  const home = team.machines.find((machine) => machine.isHome) ?? null;
  const canWrite = home !== null && home.state === "connected" && home.canOperate;
  const openPosts = board.posts.filter((post) => post.resolved === null);
  const resolvedPosts = board.posts.filter((post) => post.resolved !== null);

  const resolve = async (post: TeamBoardPost, resolved: boolean) => {
    if (home === null) return;
    setBusyId(post.id);
    try {
      // The post may have arrived from the other PC moments ago; this copy makes it present here.
      await mergePosts({ environmentId: home.environmentId, input: { posts: [post] } });
      await setPostResolved({
        environmentId: home.environmentId,
        input: { id: post.id, resolved },
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section aria-label={gt`Noticeboard`} className="mx-2 rounded-lg border">
      <div className="flex items-center gap-1 pr-1">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setTeamBoardOpen(!open)}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs font-medium focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <ChevronRightIcon
            aria-hidden
            className={cn("size-3.5 transition-transform", open && "rotate-90")}
          />
          <PinIcon aria-hidden className="size-3.5 text-muted-foreground" />
          <span className="truncate">{gt`Noticeboard`}</span>
          <span className="ml-auto shrink-0 text-2xs font-normal text-muted-foreground tabular-nums">
            {gt`${{ count: openPosts.length }} open`}
          </span>
        </button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={gt`New post`}
          disabled={!canWrite}
          onClick={() => openTeamComposer(null)}
        >
          <PlusIcon aria-hidden />
        </Button>
      </div>
      {open ? (
        <div className="flex flex-col gap-2 px-2 pb-2">
          {board.unreadable.length > 0 ? (
            <p className="text-2xs text-muted-foreground">
              {gt`Some PCs could not be read just now; the board shows the copies held elsewhere.`}
            </p>
          ) : null}
          {openPosts.length === 0 ? (
            <p className="text-xs text-muted-foreground">{gt`No open posts.`}</p>
          ) : (
            openPosts.map((post) => (
              <BoardPost
                key={post.id}
                post={post}
                team={team}
                busy={busyId === post.id || !canWrite}
                onResolve={(target, resolved) => void resolve(target, resolved)}
              />
            ))
          )}
          {resolvedPosts.length > 0 ? (
            <button
              type="button"
              aria-expanded={showResolved}
              onClick={() => setShowResolved((value) => !value)}
              className="self-start text-2xs text-muted-foreground hover:text-foreground"
            >
              {showResolved
                ? gt`Hide ${{ count: resolvedPosts.length }} resolved`
                : gt`Show ${{ count: resolvedPosts.length }} resolved`}
            </button>
          ) : null}
          {showResolved
            ? resolvedPosts.map((post) => (
                <BoardPost
                  key={post.id}
                  post={post}
                  team={team}
                  busy={busyId === post.id || !canWrite}
                  onResolve={(target, resolved) => void resolve(target, resolved)}
                />
              ))
            : null}
        </div>
      ) : null}
    </section>
  );
}

/** Writes a post to this PC's board; the other PC copies it the next time either reads both. */
export function TeamComposerDialog() {
  const composer = useTeamWorkspaceUi((state) => state.composer);
  if (composer === null) return null;
  return <ComposerDialogBody pin={composer.pin} />;
}

function ComposerDialogBody({ pin }: { pin: TeamPinRequest | null }) {
  const gt = useGT();
  const team = useTeamWorkspace();
  const shell = useThreadShell(pin?.thread ?? null);
  const createPost = useAtomCommand(teamWorkspaceEnvironment.createPost);
  // One id for the whole dialog: posting again after a dropped reply cannot make a second post.
  const [postId] = useState(randomUUID);
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const home = team.machines.find((machine) => machine.isHome) ?? null;
  const node = pin ? findTeamNode(team.model, pin.thread) : null;
  const parentNode = node?.parent ? findTeamNode(team.model, node.parent.ref) : null;
  const fullPin: TeamPostPin | null = pin
    ? {
        thread: pin.thread,
        threadTitle: node?.thread.title ?? shell?.title ?? gt`Untitled chat`,
        messageId: pin.messageId,
        excerpt: pin.excerpt.slice(0, EXCERPT_LENGTH),
        parent: node?.parent
          ? {
              thread: node.parent.ref,
              title: parentNode?.thread.title ?? node.parent.recordedTitle ?? gt`Parent chat`,
            }
          : null,
      }
    : null;
  const canPost =
    team.home !== null &&
    home !== null &&
    home.state === "connected" &&
    home.canOperate &&
    (body.trim() !== "" || fullPin !== null) &&
    !submitting;

  const submit = async () => {
    if (!canPost || home === null) return;
    setSubmitting(true);
    const result = await createPost({
      environmentId: home.environmentId,
      input: { id: postId, body: body.trim(), pin: fullPin },
    });
    setSubmitting(false);
    if (result._tag === "Success") closeTeamComposer();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeTeamComposer();
      }}
    >
      <DialogPopup className="sm:max-w-lg">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{pin ? gt`Pin to noticeboard` : gt`New post`}</DialogTitle>
            <DialogDescription>
              {team.home === null
                ? gt`Set up the Team workspace first.`
                : gt`Everyone in ${{ team: team.home.teamName }} sees this, with your name and the time.`}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-3">
              {fullPin ? (
                <div className="rounded-md border-l-2 bg-muted/40 px-2 py-1 text-xs">
                  <span className="block text-2xs text-muted-foreground">
                    {gt`From “${{ title: fullPin.threadTitle }}”`}
                  </span>
                  <span className="line-clamp-4 whitespace-pre-wrap">{fullPin.excerpt}</span>
                </div>
              ) : null}
              <Textarea
                aria-label={gt`Post`}
                placeholder={pin ? gt`Add a note (optional)` : gt`Write a note for the team`}
                value={body}
                maxLength={TEAM_POST_BODY_MAX_LENGTH}
                onChange={(event) => setBody(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                    event.preventDefault();
                    void submit();
                  }
                }}
                autoFocus
              />
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeTeamComposer}>
              {gt`Cancel`}
            </Button>
            <Button type="submit" disabled={!canPost}>
              {submitting ? gt`Posting…` : gt`Post`}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

/** "Pin to noticeboard" beside a message's copy button, shown only in the Team view. */
export function PinToBoardButton({
  threadRef,
  messageId,
  text,
}: {
  threadRef: ScopedThreadRef | null;
  messageId: MessageId;
  text: string;
}) {
  const gt = useGT();
  const [view] = useWorkspaceView();
  if (view !== "team" || threadRef === null) return null;
  return (
    <Button
      size="icon-xs"
      variant="ghost"
      aria-label={gt`Pin to noticeboard`}
      title={gt`Pin to noticeboard`}
      onClick={() =>
        openTeamComposer({
          thread: { environmentId: threadRef.environmentId, threadId: threadRef.threadId },
          messageId,
          excerpt: plainExcerpt(text),
        })
      }
    >
      <PinIcon aria-hidden />
    </Button>
  );
}
