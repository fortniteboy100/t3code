import { useLocation, useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { cn } from "../../lib/utils";
import { useWorkspaceView } from "../../state/teamWorkspace";
import { useNavigateToMainApp } from "../sidebar/mainAppLocation";
import { useSidebarMobile } from "../ui/sidebar";

export function WorkspaceViewSwitch() {
  const gt = useGT();
  const [sidebar, setSidebar] = useWorkspaceView();
  const inCommandCentre = useLocation({
    select: (location) => location.pathname === "/command-centre",
  });
  const navigate = useNavigate();
  const returnToChat = useNavigateToMainApp();
  const { setOpenMobile } = useSidebarMobile();
  const view = inCommandCentre ? "command-centre" : sidebar;
  const labels = {
    team: gt`Team workspace`,
    full: gt`Full T3`,
    "command-centre": gt`Command centre`,
  };
  return (
    <div
      role="group"
      aria-label={gt`Workspace view`}
      className="grid grid-cols-[1fr_auto_1fr] gap-0.5 rounded-lg border bg-muted/40 p-0.5"
    >
      {(["team", "full", "command-centre"] as const).map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={view === option}
          className={cn(
            "min-h-8 min-w-0 rounded-md px-1.5 py-1 text-2xs leading-tight font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            view === option
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground",
          )}
          onClick={() => {
            if (option === "command-centre") {
              setOpenMobile(false);
              void navigate({ to: "/command-centre" });
              return;
            }
            setSidebar(option);
            if (inCommandCentre) void returnToChat();
          }}
        >
          {labels[option]}
        </button>
      ))}
    </div>
  );
}
