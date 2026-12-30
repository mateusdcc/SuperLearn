import { passageEntries, parsePassageLink } from "@/plugins/passages/passageModel";
import { openPassage } from "@/plugins/passages/passageNavigation";
import type { PassageReference } from "@/types/passages";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  ArrowRight,
  Compass,
  ChartColumn,
  FileText,
  Folder,
  Globe,
  Highlighter,
  Image as ImageIcon,
  Layers,
  StickyNote,
  Target,
} from "lucide-react";
import { toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { navigateWorkspace } from "@/lib/workspaceNavigation";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type SwitcherCategory =
  | "all"
  | "canvas"
  | "pdf"
  | "note"
  | "source"
  | "archive"
  | "other";

interface SwitcherItem {
  id: string;
  category: Exclude<SwitcherCategory, "all">;
  kindLabel: string;
  title: string;
  snippet: string;
  searchBlob: string;
  caseId: string;
  caseTitle: string;
  archiveId: string | null;
  archiveTitle?: string;
  nodeId?: string;
  inspectorType?: "note" | "source" | "pdf" | "image" | "archive" | "folder" | "graph";
  pdfPage?: number;
  isHighlightMatch?: boolean;
  passage?: PassageReference;
}

const CATEGORY_TABS: { id: SwitcherCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "canvas", label: "Canvases" },
  { id: "pdf", label: "PDFs" },
  { id: "note", label: "Notes" },
  { id: "source", label: "Sources" },
  { id: "archive", label: "Archives" },
  { id: "other", label: "Other" },
];

function highlightMatch(text: string, query: string): React.ReactNode {
  const clean = query.trim();
  if (clean.length < 2 || !text) return text;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  if (parts.length <= 1) return text;
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <mark
        key={i}
        className="rounded-xs bg-amber-200/80 px-0.5 font-semibold text-zinc-950"
      >
        {part}
      </mark>
    ) : (
      <span key={i}>{part}</span>
    )
  );
}

function snippetAround(text: string, query: string, maxLen = 120): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const q = query.trim().toLowerCase();
  if (!q) return clean.slice(0, maxLen);
  const idx = clean.toLowerCase().indexOf(q);
  if (idx === -1) return clean.slice(0, maxLen);
  const start = Math.max(0, idx - 36);
  const end = Math.min(clean.length, idx + q.length + 76);
  return `${start > 0 ? "…" : ""}${clean.slice(start, end)}${end < clean.length ? "…" : ""}`;
}

export function QuickSwitcherModal() {
  const open = useInvestigationStore((s) => s.quickSwitcherOpen);
  if (!open) return null;
  return <QuickSwitcherBody />;
}

function QuickSwitcherBody() {
  const open = useInvestigationStore((s) => s.quickSwitcherOpen);
  const setOpen = useInvestigationStore((s) => s.setQuickSwitcherOpen);
  const cases = useInvestigationStore((s) => s.cases);
  const sessions = useInvestigationStore((s) => s.sessions);
  const activeCaseId = useInvestigationStore((s) => s.activeCaseId);
  const setSelectedItem = useInvestigationStore((s) => s.setSelectedItem);
  const setRightPanelOpen = useInvestigationStore((s) => s.setRightPanelOpen);
  const updatePdfNode = useInvestigationStore((s) => s.updatePdfNode);

  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<SwitcherCategory>("all");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setCategory("all");
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 25);
    }
  }, [open]);

  // Build universal index across ALL canvases & ALL items in the vault
  const allItems = useMemo<SwitcherItem[]>(() => {
    const list: SwitcherItem[] = [];

    for (const c of cases) {
      const sess = sessions[c.id];
      const metaDesc = sess?.folderMetadata?.description || c.subtitle || c.thesisQuestion || "";
      const metaTags = (sess?.folderMetadata?.tags || []).join(" ");

      // 1. Canvas / Vault Folder itself
      list.push({
        id: `canvas:${c.id}`,
        category: "canvas",
        kindLabel: "Canvas",
        title: c.title,
        snippet: metaDesc,
        searchBlob: `${c.title} ${c.subtitle || ""} ${c.discipline || ""} ${metaDesc} ${metaTags}`.toLowerCase(),
        caseId: c.id,
        caseTitle: c.title,
        archiveId: null,
        inspectorType: "folder",
      });

      if (!sess) continue;

      const archives = sess.archives || [];
      const ownerArchiveFor = (cardId: string) =>
        archives.find((a) => a.memberIds.includes(cardId)) || null;

      // 2. Archives / Summarization Folders
      for (const arch of archives) {
        const outputsText = (arch.outputs || []).map((o) => o.label).join(" ");
        list.push({
          id: `archive:${c.id}:${arch.id}`,
          category: "archive",
          kindLabel: "Archive",
          title: arch.title,
          snippet: arch.plainText || `${arch.memberIds.length} items`,
          searchBlob: `${arch.title} ${arch.plainText || ""} ${outputsText} ${c.title}`.toLowerCase(),
          caseId: c.id,
          caseTitle: c.title,
          archiveId: arch.id,
          nodeId: arch.id,
          inspectorType: "archive",
        });
      }

      // 3. PDFs (plus their highlights!)
      for (const pdf of sess.pdfs || []) {
        const owner = ownerArchiveFor(pdf.id);
        const hlBlob = (pdf.highlights || []).map((h) => h.text).join(" ");
        list.push({
          id: `pdf:${c.id}:${pdf.id}`,
          category: "pdf",
          kindLabel: `PDF · ${pdf.pageCount || 1}p`,
          title: pdf.title || pdf.fileName || "Untitled PDF",
          snippet: pdf.userNote || pdf.extractedText || pdf.fileName || "",
          searchBlob: `${pdf.title} ${pdf.fileName} ${pdf.userNote || ""} ${pdf.extractedText || ""} ${hlBlob} ${c.title}`.toLowerCase(),
          caseId: c.id,
          caseTitle: c.title,
          archiveId: owner ? owner.id : null,
          archiveTitle: owner?.title,
          nodeId: pdf.id,
          inspectorType: "pdf",
          pdfPage: pdf.currentPage || 1,
        });

      }

      // 4. Notes
      for (const note of sess.notes || []) {
        const owner = ownerArchiveFor(note.id);
        list.push({
          id: `note:${c.id}:${note.id}`,
          category: "note",
          kindLabel: "Note",
          title: note.title || "Untitled Note",
          snippet: note.plainText || "",
          searchBlob: `${note.title} ${note.plainText || ""} ${c.title}`.toLowerCase(),
          caseId: c.id,
          caseTitle: c.title,
          archiveId: owner ? owner.id : null,
          archiveTitle: owner?.title,
          nodeId: note.id,
          inspectorType: "note",
        });
      }

      // 5. Sources (Wikipedia / arXiv / Web / Stacked Web Notes)
      for (const src of sess.sources || []) {
        const owner = ownerArchiveFor(src.id);
        const stackText = (src.stackEntries || []).map((e) => e.sentence).join(" ");
        const hlText = (src.highlights || []).map((h) => h.text).join(" ");
        list.push({
          id: `source:${c.id}:${src.id}`,
          category: "source",
          kindLabel: src.sourceKind === "wikipedia" ? "Wikipedia" : src.sourceKind === "arxiv" ? "arXiv" : "Source",
          title: src.title,
          snippet: src.userNote || src.excerpt || src.domain || "",
          searchBlob: `${src.title} ${src.domain} ${src.excerpt || ""} ${src.userNote || ""} ${stackText} ${hlText} ${c.title}`.toLowerCase(),
          caseId: c.id,
          caseTitle: c.title,
          archiveId: owner ? owner.id : null,
          archiveTitle: owner?.title,
          nodeId: src.id,
          inspectorType: "source",
        });
      }

      for (const graph of sess.graphs || []) {
        const owner = ownerArchiveFor(graph.id);
        const content = graph.rows.filter((row) => row.label || row.value).map((row) => `${row.label}: ${row.value}`).join(" · ");
        list.push({
          id: `graph:${c.id}:${graph.id}`,
          category: "other",
          kindLabel: "Stats",
          title: graph.title,
          snippet: content,
          searchBlob: `${graph.title} ${content} ${graph.chartType} ${c.title}`.toLowerCase(),
          caseId: c.id, caseTitle: c.title,
          archiveId: owner?.id ?? null, archiveTitle: owner?.title,
          nodeId: graph.id,
          inspectorType: "graph",
        });
      }

      // 6. Goals, Flashcards, Images
      for (const g of sess.goals || []) {
        const owner = ownerArchiveFor(g.id);
        const itemsText = (g.items || []).map((it) => it.text).join(" · ");
        list.push({
          id: `goal:${c.id}:${g.id}`,
          category: "other",
          kindLabel: "Goal",
          title: g.title,
          snippet: itemsText,
          searchBlob: `${g.title} ${itemsText} ${c.title}`.toLowerCase(),
          caseId: c.id,
          caseTitle: c.title,
          archiveId: owner ? owner.id : null,
          archiveTitle: owner?.title,
          nodeId: g.id,
        });
      }

      for (const deck of sess.flashcards || []) {
        const owner = ownerArchiveFor(deck.id);
        const cardsText = (deck.cards || [])
          .map((fc) => `${fc.front} ${fc.back}`)
          .join(" ");
        list.push({
          id: `deck:${c.id}:${deck.id}`,
          category: "other",
          kindLabel: `Flashcards (${deck.cards.length})`,
          title: deck.title,
          snippet: deck.category || `${deck.cards.length} cards`,
          searchBlob: `${deck.title} ${deck.category || ""} ${cardsText} ${c.title}`.toLowerCase(),
          caseId: c.id,
          caseTitle: c.title,
          archiveId: owner ? owner.id : null,
          archiveTitle: owner?.title,
          nodeId: deck.id,
        });
      }

      for (const img of sess.images || []) {
        const owner = ownerArchiveFor(img.id);
        list.push({
          id: `image:${c.id}:${img.id}`,
          category: "other",
          kindLabel: "Image",
          title: img.title || "Image",
          snippet: img.caption || "",
          searchBlob: `${img.title} ${img.caption || ""} ${c.title}`.toLowerCase(),
          caseId: c.id,
          caseTitle: c.title,
          archiveId: owner ? owner.id : null,
          archiveTitle: owner?.title,
          nodeId: img.id,
          inspectorType: "image",
        });
      }
    }

    for (const entry of passageEntries(cases, sessions, true)) {
      const { ref } = entry;
      list.push({
        id: `passage:${ref.cardId}:${ref.anchorId}`,
        category: ref.kind,
        kindLabel: ref.type === "block" ? "Paragraph" : ref.kind === "pdf" ? `PDF Highlight · p.${ref.page}` : "Highlight",
        title: entry.title,
        snippet: entry.text,
        searchBlob: `${entry.text} ${entry.title} ${entry.caseTitle}`.toLowerCase(),
        caseId: entry.caseId, caseTitle: entry.caseTitle, archiveId: entry.archiveId,
        nodeId: ref.cardId, isHighlightMatch: true, passage: ref,
      });
    }
    return list;
  }, [cases, sessions]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const byCat =
      category === "all"
        ? allItems
        : allItems.filter((item) => item.category === category);

    if (!q) {
      // Show Canvases first, then active-canvas PDFs/Archives/Notes/Sources
      const scored = byCat
        .filter((it) => !it.isHighlightMatch)
        .map((item) => {
          let score = 0;
          if (item.category === "canvas") score += 100;
          if (item.caseId === activeCaseId) score += 40;
          if (item.category === "pdf") score += 20;
          if (item.category === "archive") score += 15;
          if (item.category === "note") score += 10;
          return { item, score };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, 30)
        .map((x) => x.item);
      return scored;
    }

    const terms = q.split(/\s+/).filter(Boolean);
    const scored: { item: SwitcherItem; score: number }[] = [];
    for (const item of byCat) {
      if (!terms.every((t) => item.searchBlob.includes(t))) continue;
      let score = 0;
      const tLower = item.title.toLowerCase();
      if (tLower === q) score += 200;
      else if (tLower.startsWith(q)) score += 120;
      else if (tLower.includes(q)) score += 80;
      else score += 30;
      if (item.category === "canvas") score += 25;
      if (item.caseId === activeCaseId) score += 15;
      if (item.isHighlightMatch) score += 36;
      scored.push({ item, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 40).map((x) => x.item);
  }, [allItems, category, query, activeCaseId]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, category]);

  const jumpToItem = (item: SwitcherItem) => {
    setOpen(false);
    if (item.passage) { openPassage(item.passage); return; }
    const targetArchiveId =
      item.category === "archive" ? item.archiveId : item.archiveId;

    navigateWorkspace(
      {
        caseId: item.caseId,
        archiveId: targetArchiveId,
        mode: "canvas",
      },
      () => {
        if (item.category === "canvas") {
          toast.success(`Switched to "${item.title}"`);
          return;
        }
        if (item.nodeId) {
          if (item.inspectorType === "pdf" && item.pdfPage) {
            updatePdfNode(item.nodeId, { currentPage: item.pdfPage });
          }
          if (item.inspectorType && item.inspectorType !== "folder") {
            setSelectedItem({ type: item.inspectorType, id: item.nodeId });
            setRightPanelOpen(true);
          }
          window.dispatchEvent(
            new CustomEvent("superlearn:focus-node", {
              detail: { nodeId: item.nodeId },
            })
          );
          toast.success(
            item.caseId !== activeCaseId
              ? `Jumped to "${item.title}" in ${item.caseTitle}`
              : `Jumped to "${item.title}"`
          );
        }
      }
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (filtered.length > 0) {
        setActiveIdx((i) => (i + 1) % filtered.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (filtered.length > 0) {
        setActiveIdx((i) => (i - 1 + filtered.length) % filtered.length);
      }
    } else if (e.key === "Tab") {
      e.preventDefault();
      const order = CATEGORY_TABS.map((t) => t.id);
      const next = order[(order.indexOf(category) + 1) % order.length];
      setCategory(next);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const link = parsePassageLink(query.trim().replace(/^!/, ""));
      if (link) { setOpen(false); openPassage(link); return; }
      if (filtered[activeIdx]) {
        jumpToItem(filtered[activeIdx]);
      }
    }
  };

  const renderIcon = (item: SwitcherItem) => {
    if (item.isHighlightMatch) {
      return <Highlighter className="h-3.5 w-3.5 shrink-0 text-amber-600" />;
    }
    switch (item.category) {
      case "canvas":
        return <Folder className="h-3.5 w-3.5 shrink-0 text-indigo-600" />;
      case "pdf":
        return <FileText className="h-3.5 w-3.5 shrink-0 text-rose-600" />;
      case "note":
        return <StickyNote className="h-3.5 w-3.5 shrink-0 text-emerald-600" />;
      case "source":
        return <Globe className="h-3.5 w-3.5 shrink-0 text-sky-600" />;
      case "archive":
        return <Archive className="h-3.5 w-3.5 shrink-0 text-amber-700" />;
      default:
        if (item.kindLabel.startsWith("Flashcards")) {
          return <Layers className="h-3.5 w-3.5 shrink-0 text-violet-600" />;
        }
        if (item.kindLabel === "Stats") return <ChartColumn className="h-3.5 w-3.5 shrink-0 text-indigo-600" />;
        if (item.kindLabel === "Image") {
          return <ImageIcon className="h-3.5 w-3.5 shrink-0 text-emerald-600" />;
        }
        return <Target className="h-3.5 w-3.5 shrink-0 text-zinc-500" />;
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        className="max-w-xl gap-0 overflow-hidden p-0"
        aria-describedby={undefined}
        data-testid="quick-switcher-dialog"
      >
        <DialogTitle className="sr-only">Universal Quick Switcher</DialogTitle>

        {/* Search Header */}
        <div className="flex items-center gap-2.5 border-b border-border px-3.5 py-2.5 pr-10">
          <Compass className="h-4 w-4 shrink-0 text-indigo-600" />
          <input
            ref={inputRef}
            aria-label="Universal search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Jump to any canvas, PDF, note, source, archive, or highlight…"
            className="h-7 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <kbd className="hidden rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500 sm:inline">
            ⌘O
          </kbd>
        </div>

        {/* Category Filter Pills */}
        <div className="flex items-center justify-between gap-2 border-b border-zinc-100 bg-zinc-50/70 px-3.5 py-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={cn(
                  "rounded px-2 py-0.5 text-[11px] font-medium transition-colors",
                  category === tab.id
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="hidden font-mono text-[10px] text-zinc-400 sm:inline">
            Tab filter · ↵ jump
          </span>
        </div>

        {/* Universal Results */}
        <div className="max-h-[400px] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <p className="py-10 text-center text-xs text-muted-foreground">
              Nothing matches &ldquo;{query}&rdquo; across your canvases.
            </p>
          ) : (
            <div className="space-y-0.5">
              {filtered.map((item, idx) => {
                const isActive = idx === activeIdx;
                const isCurrentCanvas =
                  item.category === "canvas" && item.caseId === activeCaseId;
                const displaySnippet = snippetAround(item.snippet, query);
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`quick-switcher-item-${idx}`}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => jumpToItem(item)}
                    className={cn(
                      "flex w-full items-start justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors",
                      isActive ? "bg-zinc-100" : "hover:bg-zinc-50"
                    )}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <span className="mt-0.5">{renderIcon(item)}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-zinc-900">
                            {highlightMatch(item.title, query)}
                          </span>
                          <span className="rounded bg-zinc-200/70 px-1.5 py-0.5 font-mono text-[9px] uppercase text-zinc-600">
                            {item.kindLabel}
                          </span>
                          {isCurrentCanvas && (
                            <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[9.5px] font-medium text-indigo-700">
                              Current
                            </span>
                          )}
                        </div>
                        {displaySnippet && (
                          <p className="mt-0.5 line-clamp-1 text-[11px] text-zinc-500">
                            {highlightMatch(displaySnippet, query)}
                          </p>
                        )}
                        {item.category !== "canvas" && (
                          <p className="mt-0.5 flex items-center gap-1 text-[10px] text-zinc-400">
                            <span className="truncate">{item.caseTitle}</span>
                            {item.archiveTitle && (
                              <>
                                <span>›</span>
                                <span className="truncate text-amber-700/80">
                                  {item.archiveTitle}
                                </span>
                              </>
                            )}
                          </p>
                        )}
                      </div>
                    </div>

                    <ArrowRight
                      className={cn(
                        "mt-1 h-3.5 w-3.5 shrink-0 transition-opacity",
                        isActive ? "text-zinc-700 opacity-100" : "text-zinc-300 opacity-0"
                      )}
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
