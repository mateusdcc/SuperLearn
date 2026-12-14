import { useSyncExternalStore } from "react";
import {
  readWorkspaceNavigation,
  subscribeWorkspaceNavigation,
} from "@/lib/workspaceNavigation";

export function WorkspaceLoading({ label }: { label: string }) {
  return (
    <div
      role="status"
      data-testid="workspace-loading"
      className="absolute inset-0 z-30 grid place-items-center bg-white text-sm text-zinc-600"
    >
      <span className="flex max-w-[85%] items-center gap-2.5">
        <span
          aria-hidden="true"
          className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-zinc-200 border-t-zinc-700"
        />
        <span className="truncate">{label}</span>
      </span>
    </div>
  );
}

export function WorkspaceNavigationOverlay() {
  const pending = useSyncExternalStore(subscribeWorkspaceNavigation, readWorkspaceNavigation);
  return pending ? <WorkspaceLoading label={pending.label} /> : null;
}
