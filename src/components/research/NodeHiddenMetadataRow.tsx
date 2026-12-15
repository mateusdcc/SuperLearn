import { Eye, EyeOff } from "lucide-react";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { SwitchToggle } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

interface NodeHiddenMetadataRowProps {
  nodeId: string;
  className?: string;
}

/**
 * Reusable metadata row displaying `Hidden: True | False` (boolean) for any canvas node.
 * Hidden nodes are invisible on the canvas unless the user holds Command (⌘).
 */
export function NodeHiddenMetadataRow({
  nodeId,
  className,
}: NodeHiddenMetadataRowProps) {
  const isHidden = useInvestigationStore(
    (s) => Boolean(s.getActiveSession().cardLayouts[nodeId]?.hidden)
  );
  const setNodesHidden = useInvestigationStore((s) => s.setNodesHidden);

  return (
    <div
      data-testid="node-hidden-metadata-row"
      className={cn(
        "flex items-center justify-between gap-3 rounded-lg border px-2.5 py-2 text-xs",
        isHidden
          ? "border-zinc-300 bg-zinc-100/80 text-zinc-900"
          : "border-zinc-200/80 bg-zinc-50/50 text-zinc-700",
        className
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        {isHidden ? (
          <EyeOff className="h-3.5 w-3.5 shrink-0 text-zinc-700" />
        ) : (
          <Eye className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-medium text-zinc-800">Hidden:</span>
            <span
              data-testid="node-hidden-boolean-value"
              className={cn(
                "rounded px-1.5 py-0 font-mono text-[10px] font-semibold",
                isHidden
                  ? "bg-zinc-900 text-white"
                  : "bg-zinc-200/80 text-zinc-600"
              )}
            >
              {isHidden ? "True" : "False"}
            </span>
          </div>
          <p className="mt-0.5 text-[10.5px] text-zinc-500">
            {isHidden
              ? "Hidden on canvas — hold ⌘ to view or unhide."
              : "Visible on canvas."}
          </p>
        </div>
      </div>
      <SwitchToggle
        checked={isHidden}
        aria-label="Hidden"
        onCheckedChange={(checked) => setNodesHidden([nodeId], checked)}
      />
    </div>
  );
}
