import { PROVIDER_DISPLAY_NAMES, type ProviderDriverKind } from "@t3tools/contracts";
import { useGT } from "gt-react";
import type { CSSProperties } from "react";

import { cn } from "../../lib/utils";
import { barColor } from "../usage/usageProviders";
import { usageGlowColor, usageSeverityColor } from "./usageSeverity";

export function providerName(driver: ProviderDriverKind) {
  // oxlint-disable-next-line t3code/no-untranslated-copy -- Product name.
  return driver === "gemini" ? "Gemini" : (PROVIDER_DISPLAY_NAMES[driver] ?? driver);
}

export function providerColor(driver: ProviderDriverKind) {
  return driver === "gemini" ? "var(--color-blue-500)" : barColor(driver);
}

/**
 * A usage bar, filled green to red as `used` grows (usageSeverityColor, in the provider's ramp).
 * While `live` tasks or chats spend the account it glows, tinted toward the provider's colour, and
 * a highlight slides along the filled part, faster and brighter with more of them (index.css,
 * `.usage-bar`). The motion is CSS only; reduced motion keeps the brighter, glowing bar.
 */
export function UsageBar({
  used,
  driver,
  stale = false,
  live = 0,
  className,
}: {
  readonly used: number;
  readonly driver: ProviderDriverKind;
  readonly stale?: boolean;
  readonly live?: number;
  readonly className?: string;
}) {
  const load = Math.min(Math.max(live, 0), 4);
  const fill = usageSeverityColor(used, driver);
  const style = {
    "--usage-fill": fill,
    "--usage-color": usageGlowColor(fill, providerColor(driver)),
    "--usage-glow": `${3 + 2 * load}px`,
    "--usage-shimmer": `${3 - load * 0.5}s`,
  } as CSSProperties;
  return (
    <div
      aria-hidden
      data-live={load > 0 ? "" : undefined}
      className={cn("usage-bar h-1 rounded-full bg-muted", className)}
      style={style}
    >
      <div
        className={cn("usage-bar-fill h-full rounded-full", stale && "opacity-45")}
        style={{
          width: `${Math.min(Math.max(used, 0), 100)}%`,
          backgroundColor: "var(--usage-fill)",
        }}
      />
    </div>
  );
}

/** A dot in the provider's colour that pulses while its account is in use. */
export function InUseDot({ color }: { readonly color: string }) {
  return (
    <span aria-hidden className="relative inline-flex size-2 shrink-0">
      <span
        className="absolute inset-0 rounded-full opacity-60 motion-safe:animate-ping"
        style={{ backgroundColor: color }}
      />
      <span className="relative size-2 rounded-full" style={{ backgroundColor: color }} />
    </span>
  );
}

export function InUseBadge({
  count,
  color,
  className,
}: {
  readonly count: number;
  readonly color: string;
  readonly className?: string;
}) {
  const gt = useGT();
  if (count <= 0) return null;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 text-2xs font-medium text-muted-foreground",
        className,
      )}
    >
      <InUseDot color={color} />
      {gt`${{ count }} running`}
    </span>
  );
}
