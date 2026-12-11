import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import {
  COMMAND_CENTRE_RECENT_MS,
  type CommandCentreActivityRow,
  type CommandCentreDismissals,
} from "./commandCentreActivity";

const DismissalsSchema = Schema.Record(Schema.String, Schema.Number);

/** Which finished rows this PC cleared. The chats themselves stay in the shared chats. */
export function useCommandCentreDismissals() {
  const [dismissed, setDismissed] = useLocalStorage(
    "t3code:command-centre-dismissed:v1",
    {} as CommandCentreDismissals,
    DismissalsSchema,
  );
  const dismiss = (rows: ReadonlyArray<Pick<CommandCentreActivityRow, "key" | "updatedAt">>) => {
    const cutoff = Date.now() - COMMAND_CENTRE_RECENT_MS * 2;
    setDismissed((previous) => ({
      ...Object.fromEntries(Object.entries(previous).filter(([, updated]) => updated > cutoff)),
      ...Object.fromEntries(
        rows.map((row) => [row.key, DateTime.toEpochMillis(row.updatedAt)] as const),
      ),
    }));
  };
  return { dismissed, dismiss };
}
