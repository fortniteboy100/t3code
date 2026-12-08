import { createFileRoute } from "@tanstack/react-router";

import { UsagePage } from "../components/usage/UsagePage";

export const Route = createFileRoute("/_chat/usage")({
  validateSearch: (raw: Record<string, unknown>): { readonly metric?: "limits" } =>
    raw.metric === "limits" ? { metric: "limits" } : {},
  component: UsagePage,
});
