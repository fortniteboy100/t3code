/**
 * Usage bar colours that follow how much is used: green, yellow, orange, red. Each provider has
 * its own ramp (Claude warmer, Codex cooler, Gemini lighter and teal) so bars stay tellable apart,
 * but every ramp stays clearly in the four bands. The percent is always printed beside the bar,
 * so colour is never the only signal.
 */
export type UsageSeverity = "low" | "medium" | "high" | "critical";

export function usageSeverity(percent: number): UsageSeverity {
  if (percent >= 90) return "critical";
  if (percent >= 75) return "high";
  if (percent >= 50) return "medium";
  return "low";
}

/** Lightness change from the theme's base (`--usage-lightness`), chroma and hue of an OKLCH colour. */
type Stop = readonly [lightness: number, chroma: number, hue: number];
type Ramp = readonly [green: Stop, yellow: Stop, orange: Stop, red: Stop];

const ramps: Record<string, Ramp> = {
  claudeAgent: [
    [0, 0.19, 140],
    [0.12, 0.18, 92],
    [0.03, 0.2, 52],
    [-0.02, 0.22, 25],
  ],
  codex: [
    [0, 0.16, 168],
    [0.12, 0.15, 102],
    [0.03, 0.17, 60],
    [-0.02, 0.19, 30],
  ],
  gemini: [
    [0.06, 0.13, 176],
    [0.16, 0.13, 100],
    [0.08, 0.14, 62],
    [0.04, 0.16, 32],
  ],
};
const fallbackRamp = ramps.codex!;

// Percent at which each colour is fully reached; between two, the colours blend. The blends
// straddle the band edges (50, 75, 90) so a bar is never ambiguous inside its own band.
const ANCHORS = [0, 45, 55, 70, 80, 85, 95] as const;
const ANCHOR_COLOR = [0, 0, 1, 1, 2, 2, 3] as const;

function blend(ramp: Ramp, percent: number): Stop {
  const p = Math.min(Math.max(Number.isFinite(percent) ? percent : 0, 0), 100);
  const next = ANCHORS.findIndex((anchor) => anchor >= p);
  if (next === -1) return ramp[3];
  if (next === 0) return ramp[0];
  const from = ramp[ANCHOR_COLOR[next - 1]!]!;
  const to = ramp[ANCHOR_COLOR[next]!]!;
  const t = (p - ANCHORS[next - 1]!) / (ANCHORS[next]! - ANCHORS[next - 1]!);
  return [0, 1, 2].map((i) => from[i]! + (to[i]! - from[i]!) * t) as unknown as Stop;
}

/**
 * The CSS colour of a bar filled to `percent` for a provider driver. Lightness is relative to
 * `--usage-lightness`, which index.css sets darker for light themes and lighter for dark ones, so
 * the bar keeps its contrast against the track in both.
 */
export function usageSeverityColor(percent: number, driver: string): string {
  const [lightness, chroma, hue] = blend(ramps[driver] ?? fallbackRamp, percent);
  return `oklch(calc(var(--usage-lightness, 0.7) + ${lightness.toFixed(3)}) ${chroma.toFixed(3)} ${hue.toFixed(1)})`;
}

/** The glow and shimmer colour: the bar's own severity colour, tinted toward the provider's. */
export function usageGlowColor(severityColor: string, providerColor: string) {
  return `color-mix(in oklab, ${severityColor} 70%, ${providerColor})`;
}
