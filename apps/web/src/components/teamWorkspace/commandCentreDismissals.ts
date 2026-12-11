import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import {
  type CommandCentreActivityRow,
  type CommandCentreDismissals,
} from "./commandCentreActivity";

const KEEP_DISMISSED_MS = 14 * 24 * 60 * 60_000;
const DismissalsSchema = Schema.Record(Schema.String, Schema.Number);

/** Which finished rows this PC cleared. The chats themselves stay in the shared chats. */
export function useCommandCentreDismissals() {
  const [dismissed, setDismissed] = useLocalStorage(
    "t3code:command-centre-dismissed:v1",
    {} as CommandCentreDismissals,
    DismissalsSchema,
  );
  const dismiss = (rows: ReadonlyArray<Pick<CommandCentreActivityRow, "key" | "updatedAt">>) => {
    const now = Date.now();
    const cutoff = now - KEEP_DISMISSED_MS;
    setDismissed((previous) => ({
      ...Object.fromEntries(Object.entries(previous).filter(([, at]) => at > cutoff)),
      ...Object.fromEntries(
        rows.map((row) => [row.key, Math.max(now, DateTime.toEpochMillis(row.updatedAt))] as const),
      ),
    }));
  };
  return { dismissed, dismiss };
}
