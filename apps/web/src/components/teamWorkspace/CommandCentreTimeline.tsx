import type { TeamThreadRef } from "@t3tools/contracts";
import { msg, useGT, useMessages } from "gt-react";
import { usePrimarySettings } from "../../hooks/useSettings";
import { useClearFailedStatus } from "../../hooks/useThreadActions";
import { cn } from "../../lib/utils";
import { formatCompactDateTimeTimestamp, formatShortTimestamp } from "../../timestampFormat";
import { CommandCentrePager, useCommandCentrePagination } from "./CommandCentrePager";
import { modelColors } from "./commandCentreMapLogic";
import { HOUR, type buildTimeline } from "./commandCentreTimelineLogic";
import { failureContextMenuProps } from "./failureContextMenu";

export const COMMAND_CENTRE_TIMELINE_PAGE_SIZE = 12;

export function CommandCentreTimeline({
  lanes,
  now,
  onOpen,
  className,
}: {
  lanes: ReturnType<typeof buildTimeline>;
  now: number;
  onOpen: (ref: TeamThreadRef) => void;
  className?: string;
}) {
  const gt = useGT();
  const format = usePrimarySettings((settings) => settings.timestampFormat);
  const page = useCommandCentrePagination(lanes, COMMAND_CENTRE_TIMELINE_PAGE_SIZE);
  return (
    <section
      aria-label={gt`Agent timeline`}
      className={cn(
        "flex min-h-0 min-w-0 flex-col border-2 border-arcade-border bg-arcade-screen px-3 py-2 text-xs text-arcade-text",
        className,
      )}
    >
      <h2 className="mb-2 font-semibold text-arcade-cyan">{gt`Last 6 hours`}</h2>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="grid min-h-full auto-rows-[minmax(auto,1fr)] grid-cols-[minmax(5rem,1fr)_3fr] grid-rows-[auto] gap-x-3 @min-[62rem]:grid-cols-[minmax(10rem,16%)_minmax(0,1fr)]">
          <div className="sticky top-0 z-20 bg-arcade-screen" />
          <div className="sticky top-0 z-20 grid grid-cols-3 border-e-2 border-arcade-yellow bg-arcade-screen pe-1 text-arcade-grid-text">
            {[6, 4, 2].map((hours) => (
              <span key={hours}>
                {formatShortTimestamp(new Date(now - hours * HOUR).toISOString(), format)}
              </span>
            ))}
            <span className="absolute end-1 font-bold text-arcade-yellow">{gt`Now`}</span>
          </div>
          {page.items.map((lane) => {
            const title = lane.title ?? gt`Delegated task`;
            return (
              <TimelineLane key={lane.key} title={title} lane={lane} now={now} onOpen={onOpen} />
            );
          })}
          {lanes.length === 0 ? (
            <p className="col-span-2 grid min-h-20 place-items-center text-arcade-muted">
              {gt`No runs in this window.`}
            </p>
          ) : null}
        </div>
      </div>
      <CommandCentrePager pagination={page} />
    </section>
  );
}

function TimelineLane({
  lane,
  title,
  now,
  onOpen,
}: {
  lane: ReturnType<typeof buildTimeline>[number];
  title: string;
  now: number;
  onOpen: (ref: TeamThreadRef) => void;
}) {
  const gt = useGT();
  const format = usePrimarySettings((settings) => settings.timestampFormat);
  const m = useMessages();
  const clearFailedStatus = useClearFailedStatus();
  const failedBar = lane.bars.findLast(({ failure }) => failure !== undefined);
  const menu = failureContextMenuProps(
    failedBar?.failure ? { ref: failedBar.ref, failedAt: failedBar.failure.failedAt } : null,
    clearFailedStatus,
  );
  const failedLabel = m(msg("Failed"));
  return (
    <>
      <button
        type="button"
        className="truncate py-1 text-start hover:text-white hover:underline"
        aria-description={failedBar ? failedLabel : undefined}
        onClick={() => onOpen(lane.ref)}
        {...menu}
      >
        {title}
      </button>
      <div
        onContextMenu={
          menu &&
          ((event) => {
            if (event.target === event.currentTarget) void menu.onContextMenu(event);
          })
        }
        className="relative border-y border-dotted border-arcade-grid border-e-2 border-e-arcade-yellow"
        style={{
          minHeight: Math.max(24, lane.tracks * 8 + 4),
          backgroundImage:
            "repeating-linear-gradient(90deg, transparent 0 calc(16.666% - 1px), var(--color-arcade-grid) calc(16.666% - 1px) 16.666%)",
        }}
      >
        {lane.bars.map((bar) => {
          const model = bar.model ?? gt`Model unavailable`;
          const start = formatCompactDateTimeTimestamp(
            new Date(bar.start).toISOString(),
            format,
            now,
          );
          const end = formatCompactDateTimeTimestamp(new Date(bar.end).toISOString(), format, now);
          const label = gt`${{ title }} · ${{ model }} · ${{ start }} – ${{ end }}`;
          return (
            <button
              key={bar.key}
              type="button"
              aria-label={label}
              aria-description={bar.failure ? failedLabel : undefined}
              {...failureContextMenuProps(
                bar.failure ? { ref: bar.ref, failedAt: bar.failure.failedAt } : null,
                clearFailedStatus,
              )}
              onClick={() => onOpen(bar.ref)}
              className="absolute h-1.5 min-w-[3px] -translate-x-px hover:z-10 hover:outline-1 hover:outline-white focus-visible:z-10 focus-visible:outline-1 focus-visible:outline-white"
              style={{
                left: `${bar.left}%`,
                width: `${bar.width}%`,
                top: `calc(50% + ${bar.track * 8 - lane.tracks * 4 + 1}px)`,
                background: bar.failure ? "var(--color-arcade-failed)" : modelColors[bar.family],
              }}
            />
          );
        })}
      </div>
    </>
  );
}
