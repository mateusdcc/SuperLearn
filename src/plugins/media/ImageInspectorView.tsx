import React from "react";
import { ChevronsRight, Image as ImageIcon, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { CardColor } from "@/types/investigation";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { NodeHiddenMetadataRow } from "@/components/research/NodeHiddenMetadataRow";
import { getPlatform } from "@/kernel/platform";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

const IMAGE_COLORS: { color: CardColor; bg: string; label: string }[] = [
  { color: "white", bg: "bg-white border-zinc-300", label: "White" },
  { color: "sage", bg: "bg-[#d1edd8] border-emerald-400", label: "Sage" },
  { color: "lavender", bg: "bg-[#e3dcff] border-violet-400", label: "Lavender" },
  { color: "sky", bg: "bg-[#d6e9ff] border-blue-400", label: "Sky" },
  { color: "yellow", bg: "bg-[#fcf1b1] border-amber-400", label: "Yellow" },
  { color: "rose", bg: "bg-[#ffdce0] border-rose-400", label: "Rose" },
];

export function ImageInspectorView({ entityId }: { entityId: string }) {
  const image = useInvestigationStore((s) =>
    (s.getActiveSession().images || []).find((i) => i.id === entityId)
  );
  const selectedImageColor = useInvestigationStore(
    (s) => s.getActiveSession().cardLayouts?.[entityId]?.color || "white"
  );
  const setRightPanelOpen = useInvestigationStore((s) => s.setRightPanelOpen);
  const updateImageNode = useInvestigationStore((s) => s.updateImageNode);
  const deleteImageNode = useInvestigationStore((s) => s.deleteImageNode);
  const setCardColor = useInvestigationStore((s) => s.setCardColor);

  if (!image) return null;

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-2.5">
        <Button
          size="icon"
          variant="ghost"
          onClick={() => setRightPanelOpen(false)}
          title="Collapse panel"
        >
          <ChevronsRight className="h-4 w-4" />
        </Button>
        <div className="flex min-w-0 max-w-[210px] items-center gap-1.5 rounded-md bg-zinc-100/90 px-2.5 py-1 text-[11px] font-medium text-zinc-700">
          <ImageIcon className="h-3 w-3 shrink-0 text-zinc-500" />
          <span className="truncate">{image.title}</span>
        </div>
        <Button
          size="icon"
          variant="ghost"
          title="Delete image"
          onClick={() => {
            deleteImageNode(image.id);
            toast.info("Deleted image");
          }}
          className="text-zinc-400 hover:bg-red-50 hover:text-red-600"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>
      <ScrollArea className="flex-1">
        <div className="space-y-4 px-5 py-5">
          <input
            aria-label="Image title"
            value={image.title}
            onChange={(e) =>
              updateImageNode(image.id, { title: e.target.value })
            }
            className="w-full bg-transparent text-lg font-bold tracking-tight text-zinc-950 focus:outline-none"
          />
          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 p-2">
            <img
              src={getPlatform().assets.resolveVaultAssetUrl(image.src)}
              alt={image.title}
              className="mx-auto max-h-[360px] w-auto rounded-lg object-contain"
            />
          </div>
          <div>
            <label className="mb-1.5 block font-mono text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
              Caption
            </label>
            <textarea
              rows={3}
              value={image.caption || ""}
              onChange={(e) =>
                updateImageNode(image.id, { caption: e.target.value })
              }
              placeholder="Add a caption or context for this image..."
              className="w-full resize-none rounded-lg border border-zinc-200 bg-zinc-50/60 px-2.5 py-2 text-xs leading-relaxed text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none"
            />
          </div>
          <NodeHiddenMetadataRow nodeId={image.id} />
          <div className="flex items-center justify-between gap-3 border-t border-zinc-100 pt-3 text-xs">
            <span className="text-zinc-400">Card color</span>
            <div className="flex items-center gap-1.5">
              {IMAGE_COLORS.map((c) => (
                <button
                  key={c.color}
                  type="button"
                  title={c.label}
                  onClick={() => setCardColor(image.id, c.color)}
                  className={cn(
                    "h-5 w-5 rounded-full border transition-transform hover:scale-110",
                    c.bg,
                    selectedImageColor === c.color &&
                      "ring-2 ring-zinc-900 ring-offset-1"
                  )}
                />
              ))}
            </div>
          </div>
          {image.naturalWidth && image.naturalHeight && (
            <p className="font-mono text-[10.5px] text-zinc-400">
              {image.naturalWidth} × {image.naturalHeight}px
              {image.src.startsWith("assets/") ? ` · ${image.src}` : ""}
            </p>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
