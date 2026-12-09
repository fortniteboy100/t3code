import { useRef, type KeyboardEvent, type PointerEvent } from "react";

import { cn } from "../../lib/utils";

const KEY_STEP = 16;
const KEY_STEP_LARGE = 64;

/**
 * A drag handle in a gap between two Command centre panels. Unlocked, it is a focusable separator:
 * drag it, press the arrow keys (Shift for bigger steps), or double-click to reset. Locked, it is
 * a plain gap with no cursor, hover or focus.
 */
export function CommandCentreDivider({
  label,
  orientation,
  locked,
  grows,
  getSize,
  getLimits,
  onPreview,
  onCommit,
  onCancel,
  onReset,
  className,
}: {
  readonly label: string;
  /** `vertical` is a vertical bar between side-by-side panels, dragged left and right. */
  readonly orientation: "vertical" | "horizontal";
  readonly locked: boolean;
  /** Whether dragging toward the end (right or down) makes the sized panel bigger. */
  readonly grows: boolean;
  readonly getSize: () => number;
  readonly getLimits: () => { readonly min: number; readonly max: number };
  /** Called with each size while dragging; nothing is saved. */
  readonly onPreview: (size: number) => void;
  readonly onCommit: (size: number) => void;
  /** The drag ended without a change: put the saved layout back. */
  readonly onCancel: () => void;
  readonly onReset: () => void;
  readonly className?: string;
}) {
  const drag = useRef<{ start: number; size: number; last: number } | null>(null);
  const vertical = orientation === "vertical";
  const hidden = "hidden @min-[62rem]:flex";
  if (locked) return <div aria-hidden className={cn(hidden, className)} />;

  const clamp = (size: number) => {
    const { min, max } = getLimits();
    return Math.round(Math.min(max, Math.max(min, size)));
  };
  const position = (event: PointerEvent) => (vertical ? event.clientX : event.clientY);
  const direction = grows ? 1 : -1;
  // The panels are measured, not rendered from state, so the separator's value is written to the
  // element when it mounts, is focused or hovered, and after each change.
  const syncValue = (element: HTMLElement) => {
    const limits = getLimits();
    element.setAttribute("aria-valuemin", String(limits.min));
    element.setAttribute("aria-valuemax", String(limits.max));
    element.setAttribute("aria-valuenow", String(Math.round(getSize())));
  };

  const finish = (event: PointerEvent<HTMLDivElement>, commit: boolean) => {
    const active = drag.current;
    if (!active) return;
    drag.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {}
    document.body.style.removeProperty("cursor");
    document.body.style.removeProperty("user-select");
    if (commit && active.last !== active.size) onCommit(active.last);
    else onCancel();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = vertical ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
    const index = keys.indexOf(event.key);
    if (index === -1) return;
    event.preventDefault();
    const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    const element = event.currentTarget;
    onCommit(clamp(getSize() + (index === 1 ? 1 : -1) * direction * step));
    requestAnimationFrame(() => syncValue(element));
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={vertical ? "vertical" : "horizontal"}
      ref={(element) => {
        if (element) syncValue(element);
      }}
      onFocus={(event) => syncValue(event.currentTarget)}
      onPointerEnter={(event) => syncValue(event.currentTarget)}
      data-command-centre-divider=""
      className={cn(
        hidden,
        "group touch-none items-center justify-center outline-none",
        vertical ? "cursor-col-resize" : "cursor-row-resize",
        className,
      )}
      onPointerDown={(event) => {
        if (event.button !== 0 || drag.current) return;
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {}
        event.preventDefault();
        const current = getSize();
        drag.current = { start: position(event), size: current, last: current };
        document.body.style.cursor = vertical ? "col-resize" : "row-resize";
        document.body.style.userSelect = "none";
      }}
      onPointerMove={(event) => {
        const active = drag.current;
        if (!active) return;
        active.last = clamp(active.size + direction * (position(event) - active.start));
        onPreview(active.last);
      }}
      onPointerUp={(event) => finish(event, true)}
      onPointerCancel={(event) => finish(event, false)}
      onLostPointerCapture={(event) => finish(event, false)}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    >
      <span
        aria-hidden
        className={cn(
          "rounded-full bg-arcade-cyan/35 transition-colors group-hover:bg-arcade-cyan group-focus-visible:bg-arcade-cyan group-active:bg-arcade-cyan",
          vertical ? "h-10 w-1" : "h-1 w-10",
        )}
      />
    </div>
  );
}
