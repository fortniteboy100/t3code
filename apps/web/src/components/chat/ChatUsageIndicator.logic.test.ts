import type { ServerProviderUsageWindow } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { mostConstrainedUsagePercent } from "./ChatUsageIndicator.logic";

const session = { id: "five_hour", kind: "session", label: "Session", usedPercent: 82 } as const;
const weekly = { id: "seven_day", kind: "weekly", label: "Weekly", usedPercent: 34 } as const;
const monthly = { id: "monthly", kind: "monthly", label: "Monthly", usedPercent: 86 } as const;

it.each<{
  session?: ServerProviderUsageWindow;
  weekly?: ServerProviderUsageWindow;
  fallback?: ServerProviderUsageWindow;
  used: number;
}>([
  { session, weekly, used: 82 },
  { session, weekly: { ...weekly, usedPercent: 97 }, used: 97 },
  { weekly, fallback: monthly, used: 34 },
  { fallback: monthly, used: 86 },
])("fills to $used% used for the most constrained reported window", ({ used, ...windows }) => {
  expect(mostConstrainedUsagePercent(windows)).toBe(used);
});
