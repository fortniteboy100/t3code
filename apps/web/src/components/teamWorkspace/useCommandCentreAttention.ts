import type { TeamThreadRef } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { msg } from "gt-react";
import { useEffect, useRef } from "react";

import { useClearFailedStatus } from "../../hooks/useThreadActions";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { m } from "../../i18n/messages";
import type { TeamMachine } from "../../state/teamWorkspace";
import { toastManager } from "../ui/toast";
import type { CommandCentreActivityRow } from "./commandCentreActivity";
import { collectAttention } from "./commandCentreAttention";
import { failureContextMenuProps } from "./failureContextMenu";

const muteKey = "t3code:command-centre:muted";

function playBlip(audio: AudioContext) {
  const time = audio.currentTime;
  const tone = audio.createOscillator();
  const gain = audio.createGain();
  tone.type = "square";
  tone.frequency.setValueAtTime(523.25, time);
  tone.frequency.setValueAtTime(698.46, time + 0.075);
  tone.frequency.setValueAtTime(587.33, time + 0.135);
  gain.gain.setValueAtTime(0.028, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.21);
  tone.connect(gain).connect(audio.destination);
  tone.start(time);
  tone.stop(time + 0.22);
}

export function useCommandCentreMute() {
  return useLocalStorage(muteKey, false, Schema.Boolean);
}

export function useCommandCentreAttention(
  rows: readonly CommandCentreActivityRow[],
  machines: readonly TeamMachine[],
  openThread: (ref: TeamThreadRef) => void,
) {
  const [muted] = useCommandCentreMute();
  const clearFailedStatus = useClearFailedStatus();
  const attention = useRef({ observed: new Set<string>(), seen: new Set<string>() } as ReturnType<
    typeof collectAttention
  >);
  const audio = useRef<AudioContext | null>(null);
  const online = machines
    .filter((machine) => machine.state === "connected" && !machine.stale)
    .map((machine) => machine.environmentId);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- browsers require a trusted interaction to enable WebAudio.
  useEffect(() => {
    if (muted) return;
    const enable = () => {
      if (typeof AudioContext === "undefined") return;
      if (audio.current === null) audio.current = new AudioContext();
      if (audio.current.state === "suspended") void audio.current.resume().catch(() => undefined);
    };
    window.addEventListener("pointerdown", enable);
    window.addEventListener("keydown", enable);
    return () => {
      window.removeEventListener("pointerdown", enable);
      window.removeEventListener("keydown", enable);
      if (audio.current) void audio.current.close().catch(() => undefined);
      audio.current = null;
    };
  }, [muted]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes newly observed transitions to the app toast manager and WebAudio.
  useEffect(() => {
    const next = collectAttention(attention.current, online, rows);
    attention.current = next;
    for (const row of next.alerts) {
      const failed = row.status === "failed";
      const id: ReturnType<typeof toastManager.add> = toastManager.add({
        type: failed ? "error" : "warning",
        title: m(failed ? msg("Task failed") : msg("Task needs you")),
        description: row.title ?? m(msg("Delegated task")),
        data: {
          contextMenu: failureContextMenuProps(failed ? row : null, (ref, failedAt) => {
            clearFailedStatus(ref, failedAt);
            toastManager.close(id);
          }),
        },
        actionProps: {
          children: m(msg("Open thread")),
          onClick: () => {
            toastManager.close(id);
            openThread(row.ref);
          },
        },
      });
    }
    if (next.alerts.length && !muted && audio.current?.state === "running") playBlip(audio.current);
  }, [online, rows, muted, openThread, clearFailedStatus]);
}
