import { useEffect, useId, useState } from "react";
import { T, useGT } from "gt-react";

import { Button } from "../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { finishTeamRename, useTeamRenameRequest } from "./teamRenameStore";

function TeamRenameForm({ initial }: { readonly initial: string }) {
  const gt = useGT();
  const id = useId();
  const [title, setTitle] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) finishTeamRename(null);
      }}
    >
      <DialogPopup className="sm:max-w-md">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            const trimmed = title.trim();
            if (trimmed.length === 0) {
              setError(gt`Chat name cannot be empty.`);
              return;
            }
            finishTeamRename(trimmed);
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <T>Rename chat</T>
            </DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <Label className="flex flex-col items-stretch" htmlFor={`${id}-title`}>
              <T>Chat name</T>
              <Input
                nativeInput
                autoFocus
                id={`${id}-title`}
                value={title}
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => {
                  setTitle(event.target.value);
                  setError(null);
                }}
              />
            </Label>
            {error && (
              <p role="alert" className="mt-2 text-destructive">
                {error}
              </p>
            )}
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => finishTeamRename(null)}>
              <T>Cancel</T>
            </Button>
            <Button type="submit">
              <T>Rename</T>
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

/** Hosted once at the root, so a rename can be asked for from any chat row. */
export function TeamRenameDialogHost() {
  const request = useTeamRenameRequest((state) => state.request);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- resolves a pending rename request with null when the host unmounts
  useEffect(() => () => finishTeamRename(null), []);
  if (!request) return null;
  return <TeamRenameForm key={request.title} initial={request.title} />;
}
