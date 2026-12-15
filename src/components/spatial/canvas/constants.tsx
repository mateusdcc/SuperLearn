import React from "react";
import { Node, Position } from "@xyflow/react";
import type {
  ArchiveNodeModel,
  CanvasImageModel,
  EvidenceEdgeKind,
  FlashcardDeckNodeModel,
  GoalNodeModel,
  PdfNodeModel,
  ResearchSubgoal,
  SymlinkNodeModel,
} from "@/types/investigation";
import { SemanticEdge } from "../SemanticEdge";

export const edgeTypes = {
  semantic: SemanticEdge,
};

export const PRO_OPTIONS = { hideAttribution: true };
export const LARGE_CANVAS_SIZE = 100;
export const READER_DETAIL_ZOOM = 0.55;
export const FIT_BOARD_OPTIONS = { padding: 0.14, includeHiddenNodes: true };
export const SELECT_MODE_PAN_BUTTONS = [1];
export const MULTI_SELECTION_KEYS = ["Shift", "Meta", "Control"];

export const EMPTY_ARCHIVES: ArchiveNodeModel[] = [];
export const EMPTY_GOALS: GoalNodeModel[] = [];
export const EMPTY_FLASHCARDS: FlashcardDeckNodeModel[] = [];
export const EMPTY_IMAGES: CanvasImageModel[] = [];
export const EMPTY_PDFS: PdfNodeModel[] = [];
export const EMPTY_SYMLINKS: SymlinkNodeModel[] = [];
export const EMPTY_SUBGOALS: ResearchSubgoal[] = [];

export const EDGE_COLORS: Record<EvidenceEdgeKind, string> = {
  PROVES: "#18181b",
  SUPPORTS: "#16a34a",
  CONTRADICTS: "#dc2626",
  DERIVES: "#6366f1",
  CITES: "#2563eb",
};

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  if (target.closest(".ProseMirror")) return true;
  return false;
}

/**
 * Cards with fixed side handles can enter React Flow's viewport culling before
 * their first DOM measurement. Goal and archive ports still need measuring.
 */
export function seedCardBounds(node: Node): Node {
  if (
    node.type !== "browserCard" &&
    node.type !== "noteCard" &&
    node.type !== "flashcardCard" &&
    node.type !== "imageCard" &&
    node.type !== "pdfCard" &&
    node.type !== "symlinkCard"
  ) {
    return node;
  }
  const width = Number(node.style?.width);
  const height = Number(node.style?.height);
  if (!(width > 0 && height > 0)) return node;
  return {
    ...node,
    initialWidth: width,
    initialHeight: height,
    handles: [
      { id: "left", type: "source", position: Position.Left, x: 0, y: height / 2 - 0.5 },
      { id: "right", type: "source", position: Position.Right, x: width - 1, y: height / 2 - 0.5 },
      { id: "top", type: "source", position: Position.Top, x: width / 2 - 0.5, y: 0 },
      { id: "bottom", type: "source", position: Position.Bottom, x: width / 2 - 0.5, y: height - 1 },
    ],
  };
}

export function KeyHint({
  k,
  label,
  onClick,
}: {
  k: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 transition-colors hover:text-zinc-950"
    >
      <kbd className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-700">
        {k}
      </kbd>
      <span>{label}</span>
    </button>
  );
}

export function ShortcutRow({ k, desc }: { k: string; desc: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-zinc-500">{desc}</span>
      <kbd className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-700">
        {k}
      </kbd>
    </div>
  );
}
