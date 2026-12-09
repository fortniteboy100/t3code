import type { ReactNode } from "react";

export function UsageOrb({
  used,
  color,
  fill,
  children,
}: {
  readonly used: number;
  readonly color: string;
  /** The fill's colour when it differs from the ring's (a severity colour). */
  readonly fill?: string;
  readonly children?: ReactNode;
}) {
  return (
    <span
      aria-hidden
      className="relative grid size-5 place-items-center overflow-hidden rounded-full border border-current/55 bg-current/10"
      style={{ color }}
    >
      <span
        className={`absolute inset-x-0 bottom-0 border-t ${fill ? "" : "border-current/50 bg-current/75"}`}
        style={{
          height: `${used}%`,
          borderTopWidth: used === 0 ? 0 : undefined,
          ...(fill ? { backgroundColor: fill, borderColor: fill } : {}),
        }}
      />
      {children === undefined ? null : (
        <span className="relative text-2xs leading-none font-bold text-foreground [-webkit-text-stroke:2px_var(--background)] [paint-order:stroke_fill]">
          {children}
        </span>
      )}
    </span>
  );
}
