import type { TeamThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { usePrimarySettings } from "../../hooks/useSettings";
import { formatCompactDateTimeTimestamp, formatShortTimestamp } from "../../timestampFormat";
import { CommandCentrePager, useCommandCentrePagination } from "./CommandCentrePager";
import { modelColors } from "./commandCentreMapLogic";
import { HOUR, type buildTimeline } from "./commandCentreTimelineLogic";

export function CommandCentreTimeline({
  lanes,
  now,
  onOpen,
}: {
  lanes: ReturnType<typeof buildTimeline>;
  now: number;
  onOpen: (ref: TeamThreadRef) => void;
}) {
  const gt = useGT();
  const format = usePrimarySettings((settings) => settings.timestampFormat);
  const page = useCommandCentrePagination(lanes, 12);
  return (
    <section
      aria-label={gt`Agent timeline`}
      className="min-w-0 border-2 border-arcade-border bg-arcade-screen px-3 py-2 text-xs text-arcade-text"
    >
      <h2 className="mb-2 font-semibold text-arcade-cyan">{gt`Last 6 hours`}</h2>
      <div className="grid grid-cols-[minmax(5rem,1fr)_3fr] items-center gap-x-3">
        <div />
        <div className="flex justify-between border-e-2 border-arcade-yellow pe-1 text-arcade-grid-text">
          {[6, 4, 2].map((hours) => (
            <span key={hours}>
              {formatShortTimestamp(new Date(now - hours * HOUR).toISOString(), format)}
            </span>
          ))}
          <span className="font-bold text-arcade-yellow">{gt`Now`}</span>
        </div>
        {page.items.map((lane) => {
          const title = lane.title ?? gt`Delegated task`;
          return (
            <TimelineLane key={lane.key} title={title} lane={lane} now={now} onOpen={onOpen} />
          );
        })}
      </div>
      <CommandCentrePager pagination={page} />
      {lanes.length === 0 ? <p className="pt-2">{gt`No runs in this window.`}</p> : null}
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
  return (
    <>
      <button
        type="button"
        className="truncate py-1 text-start hover:text-white hover:underline"
        onClick={() => onOpen(lane.ref)}
      >
        {title}
      </button>
      <div
        className="relative border-y border-dotted border-arcade-grid border-e-2 border-e-arcade-yellow"
        style={{
          height: Math.max(20, lane.tracks * 8 + 4),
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
              onClick={() => onOpen(bar.ref)}
              className="absolute h-1.5 min-w-[3px] -translate-x-px hover:z-10 hover:outline-1 hover:outline-white focus-visible:z-10 focus-visible:outline-1 focus-visible:outline-white"
              style={{
                left: `${bar.left}%`,
                width: `${bar.width}%`,
                top: bar.track * 8 + 3,
                background: modelColors[bar.family],
              }}
            />
          );
        })}
      </div>
    </>
  );
}
