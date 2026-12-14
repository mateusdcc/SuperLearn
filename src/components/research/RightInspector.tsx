import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronsRight,
  CopyPlus,
  ExternalLink,
  FilePlus2,
  FileText,
  Globe,
  Highlighter,
  Image as ImageIcon,
  Layers,
  MoreHorizontal,
  Plus,
  Quote,
  StickyNote,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { FieldNoteEditor } from "@/components/editor/FieldNoteEditor";
import { ArchiveNoteEditor } from "@/components/editor/ArchiveNoteEditor";
import { FolderMetadataInspector } from "@/components/research/FolderMetadataInspector";
import { PdfDocumentViewer } from "@/components/pdf/PdfDocumentViewer";
import { RichMarkdown } from "@/components/markdown/RichMarkdown";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  ScrollArea,
} from "@/components/ui/primitives";
import { fetchUrlArticle, resolveVaultAssetUrl } from "@/services/tauriBridge";
import { CardColor } from "@/types/investigation";
import { cn, escapeHtml } from "@/lib/utils";

export function RightInspector() {
  const selectedItem = useInvestigationStore((s) => s.selectedItem);
  const selectedNote = useInvestigationStore((s) =>
    s.selectedItem?.type === "note"
      ? s.getActiveSession().notes.find((n) => n.id === s.selectedItem?.id)
      : undefined
  );
  const activeSource = useInvestigationStore((s) =>
    s.selectedItem?.type === "source"
      ? s.getActiveSession().sources.find((x) => x.id === s.selectedItem?.id)
      : undefined
  );
  const selectedArchive = useInvestigationStore((s) =>
    s.selectedItem?.type === "archive"
      ? s.getActiveSession().archives.find(
          (a) => a.id === s.selectedItem?.id
        )
      : undefined
  );
  const selectedImage = useInvestigationStore((s) =>
    s.selectedItem?.type === "image"
      ? (s.getActiveSession().images || []).find(
          (img) => img.id === s.selectedItem?.id
        )
      : undefined
  );
  const selectedPdf = useInvestigationStore((s) =>
    s.selectedItem?.type === "pdf"
      ? (s.getActiveSession().pdfs || []).find(
          (p) => p.id === s.selectedItem?.id
        )
      : undefined
  );
  const activeVaultPath = useInvestigationStore((s) => s.activeVault?.path ?? null);
  const updatePdfNode = useInvestigationStore((s) => s.updatePdfNode);
  const deletePdfNode = useInvestigationStore((s) => s.deletePdfNode);
  const addPdfHighlight = useInvestigationStore((s) => s.addPdfHighlight);
  const removePdfHighlight = useInvestigationStore((s) => s.removePdfHighlight);
  const extractPdfQuoteToNote = useInvestigationStore((s) => s.extractPdfQuoteToNote);
  const spawnImageFromPdf = useInvestigationStore((s) => s.spawnImageFromPdf);
  const selectedImageColor = useInvestigationStore((s) =>
    s.selectedItem?.type === "image"
      ? s.getActiveSession().cardLayouts[s.selectedItem.id]?.color || "white"
      : "white"
  );
  const updateImageNode = useInvestigationStore((s) => s.updateImageNode);
  const deleteImageNode = useInvestigationStore((s) => s.deleteImageNode);
  const setCardColor = useInvestigationStore((s) => s.setCardColor);
  const activeCaseId = useInvestigationStore((s) => s.activeCaseId);
  const createFieldNote = useInvestigationStore((s) => s.createFieldNote);
  const updateFieldNote = useInvestigationStore((s) => s.updateFieldNote);
  const setRightPanelOpen = useInvestigationStore((s) => s.setRightPanelOpen);
  const spawnBrowserCardFromArticle = useInvestigationStore(
    (s) => s.spawnBrowserCardFromArticle
  );
  const extractQuoteToNote = useInvestigationStore((s) => s.extractQuoteToNote);
  const updateSourceNote = useInvestigationStore((s) => s.updateSourceNote);
  const addSourceHighlight = useInvestigationStore((s) => s.addSourceHighlight);
  const removeSourceHighlight = useInvestigationStore(
    (s) => s.removeSourceHighlight
  );
  const cycleStackedWebNote = useInvestigationStore(
    (s) => s.cycleStackedWebNote
  );
  const setOmnibarOpen = useInvestigationStore((s) => s.setOmnibarOpen);

  const activeSourceId = activeSource?.id ?? null;

  const [sourceNoteDraft, setSourceNoteDraft] = useState(
    activeSource?.userNote || ""
  );
  const pendingSourceNoteRef = useRef<{ sourceId: string; val: string } | null>(
    null
  );
  const sourceNoteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCommittedRef = useRef<{ sourceId: string | null; val: string }>({
    sourceId: activeSourceId,
    val: activeSource?.userNote || "",
  });

  const flushInspectorSourceNote = useCallback(() => {
    if (sourceNoteTimerRef.current) {
      clearTimeout(sourceNoteTimerRef.current);
      sourceNoteTimerRef.current = null;
    }
    const pending = pendingSourceNoteRef.current;
    if (!pending) return;
    pendingSourceNoteRef.current = null;
    lastCommittedRef.current = {
      sourceId: pending.sourceId,
      val: pending.val,
    };
    updateSourceNote(pending.sourceId, pending.val);
  }, [updateSourceNote]);

  // Flush pending note whenever switching sources or unmounting
  useEffect(() => {
    if (lastCommittedRef.current.sourceId !== activeSourceId) {
      flushInspectorSourceNote();
      const fresh = activeSource?.userNote || "";
      setSourceNoteDraft(fresh);
      lastCommittedRef.current = { sourceId: activeSourceId, val: fresh };
    } else if (
      activeSource &&
      (activeSource.userNote || "") !== lastCommittedRef.current.val &&
      !pendingSourceNoteRef.current
    ) {
      const fresh = activeSource.userNote || "";
      setSourceNoteDraft(fresh);
      lastCommittedRef.current = { sourceId: activeSourceId, val: fresh };
    }
  }, [activeSourceId, activeSource, flushInspectorSourceNote]);

  useEffect(() => {
    return () => flushInspectorSourceNote();
  }, [flushInspectorSourceNote]);

  const handleInspectorSourceNoteChange = (sourceId: string, val: string) => {
    setSourceNoteDraft(val);
    pendingSourceNoteRef.current = { sourceId, val };
    if (sourceNoteTimerRef.current) clearTimeout(sourceNoteTimerRef.current);
    sourceNoteTimerRef.current = setTimeout(flushInspectorSourceNote, 280);
  };

  if (selectedItem?.type === "folder") {
    return (
      <FolderMetadataInspector
        key={activeCaseId}
        onCollapse={() => setRightPanelOpen(false)}
      />
    );
  }

  if (selectedItem?.type === "archive" && selectedArchive) {
    return (
      <ArchiveNoteEditor
        key={selectedArchive.id}
        archive={selectedArchive}
        onCollapse={() => setRightPanelOpen(false)}
      />
    );
  }

  if (selectedItem?.type === "note" && selectedNote) {
    return (
      <FieldNoteEditor
        key={selectedNote.id}
        note={selectedNote}
        onCollapse={() => setRightPanelOpen(false)}
      />
    );
  }

  if (selectedItem?.type === "image" && selectedImage) {
    const IMAGE_COLORS: { color: CardColor; bg: string; label: string }[] = [
      { color: "white", bg: "bg-white border-zinc-300", label: "White" },
      { color: "sage", bg: "bg-[#d1edd8] border-emerald-400", label: "Sage" },
      { color: "lavender", bg: "bg-[#e3dcff] border-violet-400", label: "Lavender" },
      { color: "sky", bg: "bg-[#d6e9ff] border-blue-400", label: "Sky" },
      { color: "yellow", bg: "bg-[#fcf1b1] border-amber-400", label: "Yellow" },
      { color: "rose", bg: "bg-[#ffdce0] border-rose-400", label: "Rose" },
    ];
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
            <span className="truncate">{selectedImage.title}</span>
          </div>
          <Button
            size="icon"
            variant="ghost"
            title="Delete image"
            onClick={() => {
              deleteImageNode(selectedImage.id);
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
              value={selectedImage.title}
              onChange={(e) =>
                updateImageNode(selectedImage.id, { title: e.target.value })
              }
              className="w-full bg-transparent text-lg font-bold tracking-tight text-zinc-950 focus:outline-none"
            />
            <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50 p-2">
              <img
                src={resolveVaultAssetUrl(selectedImage.src)}
                alt={selectedImage.title}
                className="mx-auto max-h-[360px] w-auto rounded-lg object-contain"
              />
            </div>
            <div>
              <label className="mb-1.5 block font-mono text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                Caption
              </label>
              <textarea
                rows={3}
                value={selectedImage.caption || ""}
                onChange={(e) =>
                  updateImageNode(selectedImage.id, { caption: e.target.value })
                }
                placeholder="Add a caption or context for this image..."
                className="w-full resize-none rounded-lg border border-zinc-200 bg-zinc-50/60 px-2.5 py-2 text-xs leading-relaxed text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-400 focus:bg-white focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-zinc-100 pt-3 text-xs">
              <span className="text-zinc-400">Card color</span>
              <div className="flex items-center gap-1.5">
                {IMAGE_COLORS.map((c) => (
                  <button
                    key={c.color}
                    type="button"
                    title={c.label}
                    onClick={() => setCardColor(selectedImage.id, c.color)}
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
            {selectedImage.naturalWidth && selectedImage.naturalHeight && (
              <p className="font-mono text-[10.5px] text-zinc-400">
                {selectedImage.naturalWidth} × {selectedImage.naturalHeight}px
                {selectedImage.src.startsWith("assets/")
                  ? ` · ${selectedImage.src}`
                  : ""}
              </p>
            )}
          </div>
        </ScrollArea>
      </div>
    );
  }

  if (selectedItem?.type === "pdf" && selectedPdf) {
    const hlColorBadge: Record<string, string> = {
      yellow: "bg-amber-200/80 text-amber-950",
      green: "bg-emerald-200/80 text-emerald-950",
      blue: "bg-sky-200/80 text-sky-950",
      rose: "bg-rose-200/80 text-rose-950",
    };
    return (
      <div className="flex h-full flex-col bg-white" data-testid="pdf-right-inspector">
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-2.5">
          <Button
            size="icon"
            variant="ghost"
            onClick={() => setRightPanelOpen(false)}
            title="Collapse panel"
          >
            <ChevronsRight className="h-4 w-4" />
          </Button>
          <div className="flex min-w-0 max-w-[230px] items-center gap-1.5 rounded-md bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-800">
            <FileText className="h-3 w-3 shrink-0 text-rose-600" />
            <span className="truncate">{selectedPdf.title}</span>
          </div>
          <Button
            size="icon"
            variant="ghost"
            title="Delete PDF"
            onClick={() => {
              deletePdfNode(selectedPdf.id);
              toast.info("Deleted PDF");
            }}
            className="text-zinc-400 hover:bg-red-50 hover:text-red-600"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>

        {/* Title & Metadata strip */}
        <div className="shrink-0 border-b border-zinc-100 px-4 py-2.5">
          <input
            aria-label="PDF title"
            value={selectedPdf.title}
            onChange={(e) =>
              updatePdfNode(selectedPdf.id, { title: e.target.value })
            }
            className="w-full bg-transparent text-sm font-bold tracking-tight text-zinc-950 focus:outline-none"
          />
          <p className="mt-0.5 font-mono text-[10px] text-zinc-400">
            {selectedPdf.fileName || "Awaiting PDF upload"}
            {selectedPdf.pageCount > 0 ? ` · ${selectedPdf.pageCount} pages` : ""}
            {` · ${(selectedPdf.highlights || []).length} highlights`}
          </p>
        </div>

        {/* Full Interactive PDF Viewer */}
        <div className="flex min-h-[320px] flex-1 flex-col overflow-hidden">
          <PdfDocumentViewer
            pdf={selectedPdf}
            vaultPath={activeVaultPath}
            onUpdatePdf={updatePdfNode}
            onAddHighlight={addPdfHighlight}
            onRemoveHighlight={removePdfHighlight}
            onExtractQuote={(pid, page, text) => {
              const created = extractPdfQuoteToNote(pid, page, text);
              if (created) toast.success(`Extracted quote from p.${page} to note`);
            }}
            onExtractImage={(pid, page, title, src, dims) => {
              spawnImageFromPdf(pid, page, title, src, dims);
            }}
          />
        </div>

        {/* Highlights & Personal Notes Drawer */}
        <div className="max-h-[210px] shrink-0 overflow-y-auto border-t border-zinc-200 bg-zinc-50/60 px-4 py-3 space-y-3">
          {(selectedPdf.highlights || []).length > 0 && (
            <div className="space-y-1.5">
              <p className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                <Highlighter className="h-3 w-3 text-amber-600" />
                Highlights ({selectedPdf.highlights.length})
              </p>
              <div className="space-y-1">
                {selectedPdf.highlights.map((hl) => (
                  <div
                    key={hl.id}
                    className="group flex items-start justify-between gap-2 rounded-lg border border-zinc-200/80 bg-white px-2.5 py-1.5 text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        updatePdfNode(selectedPdf.id, { currentPage: hl.page })
                      }
                      className="min-w-0 flex-1 text-left"
                    >
                      <span
                        className={cn(
                          "mr-1.5 inline-block rounded px-1 py-0.5 font-mono text-[9px] font-semibold",
                          hlColorBadge[hl.color] || hlColorBadge.yellow
                        )}
                      >
                        p.{hl.page}
                      </span>
                      <span className="text-zinc-700">{hl.text}</span>
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        title="Extract highlight to linked Note"
                        onClick={() => {
                          const created = extractPdfQuoteToNote(
                            selectedPdf.id,
                            hl.page,
                            hl.text
                          );
                          if (created) {
                            toast.success(`Extracted highlight p.${hl.page} to note`);
                          }
                        }}
                        className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-emerald-700"
                      >
                        <Quote className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Remove highlight"
                        onClick={() => removePdfHighlight(selectedPdf.id, hl.id)}
                        className="rounded p-1 text-zinc-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block font-mono text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
              Notes on this PDF
            </label>
            <textarea
              rows={2}
              value={selectedPdf.userNote || ""}
              onChange={(e) =>
                updatePdfNode(selectedPdf.id, { userNote: e.target.value })
              }
              placeholder="Write your synthesis or questions about this PDF..."
              className="w-full resize-none rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs leading-relaxed text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none"
            />
          </div>
        </div>
      </div>
    );
  }

  if (selectedItem?.type === "source" && activeSource) {
    const source = activeSource;
    const distillIntoNote = () => {
      const n = createFieldNote(source.title.slice(0, 42));
      updateFieldNote(n.id, {
        citedSourceIds: [source.id],
        html: `<blockquote><p>${escapeHtml(source.excerpt)}</p></blockquote><p>My synthesis: </p>`,
      });
      toast.success("Created note from source");
    };

    return (
        <div className="flex h-full flex-col bg-white">
          {/* Clean Heptabase-style header */}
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
              <Globe className="h-3 w-3 shrink-0 text-zinc-500" />
              <span className="truncate">{source.domain}</span>
            </div>

            <div className="flex items-center gap-0.5">
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-[11px]"
                onClick={distillIntoNote}
                title="Create a linked note from this source"
              >
                <CopyPlus className="h-3.5 w-3.5" />
                Distill
              </Button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="icon" variant="ghost">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem asChild>
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-2"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-zinc-500" />
                      Open original URL
                    </a>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          <ContextMenu>
            <ContextMenuTrigger asChild>
              <ScrollArea className="flex-1">
                <div className="px-6 py-5" data-source-node-id={source.id}>
                  <p className="mb-1 text-[11px] text-zinc-400">
                    Web clip · {source.domain}
                  </p>
                  <h2 className="mb-3 text-xl font-bold tracking-tight text-zinc-950">
                    {source.title}
                  </h2>

                  {/* Always-handy Personal Summary Box */}
                  <div className="mb-5 rounded-xl border border-emerald-200/80 bg-[#eef7f0]/75 p-3">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-900">
                        <StickyNote className="h-3 w-3 text-emerald-700" />
                        My summary & take
                      </span>
                      <span className="font-mono text-[10px] text-emerald-700/80">
                        Saved in vault
                      </span>
                    </div>
                    <textarea
                      rows={3}
                      value={sourceNoteDraft}
                      onChange={(e) =>
                        handleInspectorSourceNoteChange(
                          source.id,
                          e.target.value
                        )
                      }
                      onBlur={flushInspectorSourceNote}
                      placeholder="Summarize this source in your own words..."
                      className="w-full resize-none bg-transparent text-xs leading-relaxed text-zinc-800 placeholder:text-emerald-800/45 focus:outline-none"
                    />
                  </div>

                  {source.stackEntries && source.stackEntries.length > 0 ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-800">
                          <Layers className="h-3.5 w-3.5 text-sky-600" />
                          Stacked sentences ({source.stackEntries.length})
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 gap-1 px-2 text-[11px]"
                          onClick={() =>
                            setOmnibarOpen(
                              true,
                              source.stackQuery || "",
                              null,
                              "sentences",
                              source.id
                            )
                          }
                        >
                          <Plus className="h-3 w-3" />
                          Search more
                        </Button>
                      </div>

                      {source.stackEntries.map((entry, idx) => {
                        const isTop = idx === (source.activeStackIndex ?? 0);
                        return (
                          <div
                            key={entry.id}
                            onClick={() =>
                              cycleStackedWebNote(source.id, idx, true)
                            }
                            className={`cursor-pointer rounded-xl border p-3.5 transition-colors ${
                              isTop
                                ? "border-sky-300 bg-sky-50/50"
                                : "border-zinc-200 bg-white hover:border-zinc-300"
                            }`}
                          >
                            <p className="text-[13px] leading-relaxed text-zinc-800">
                              &ldquo;{entry.sentence}&rdquo;
                            </p>
                            <div className="mt-2 flex items-center justify-between gap-2 text-[10.5px] text-zinc-500">
                              <span className="truncate">
                                {entry.author ? `${entry.author} · ` : ""}
                                {entry.title}
                              </span>
                              <a
                                href={entry.url}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[10px] text-zinc-400 hover:text-zinc-800"
                              >
                                {entry.domain}
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                  <RichMarkdown
                    content={source.markdown}
                    highlights={source.highlights}
                    onHighlightClick={(hl) => {
                      removeSourceHighlight(source.id, hl.id);
                      toast.info("Removed highlight");
                    }}
                    onLinkClick={async (url, label) => {
                      const id = toast.loading(
                        `Loading "${label}" onto canvas...`
                      );
                      try {
                        const article = await fetchUrlArticle(url);
                        const spawned = spawnBrowserCardFromArticle(
                          article,
                          source.id
                        );
                        toast.success(`Appended "${spawned.title}" to canvas`, {
                          id,
                        });
                      } catch (e) {
                        toast.error(
                          (e as Error).message || "Could not load link",
                          { id }
                        );
                      }
                    }}
                  />
                  )}
                </div>
              </ScrollArea>
            </ContextMenuTrigger>
            <ContextMenuContent>
              <ContextMenuItem
                onSelect={() => {
                  const sel = window.getSelection()?.toString().trim() || "";
                  if (sel.length < 3) {
                    toast.info("Select text to highlight");
                    return;
                  }
                  addSourceHighlight(source.id, sel, "yellow");
                  window.getSelection()?.removeAllRanges();
                  toast.success("Highlighted passage");
                }}
              >
                <Highlighter className="h-3.5 w-3.5 text-amber-500" />
                Highlight selected text
              </ContextMenuItem>
              <ContextMenuItem
                onSelect={() => {
                  const sel = window.getSelection()?.toString().trim() || "";
                  const created = extractQuoteToNote(
                    source.id,
                    sel.length >= 4 ? sel : source.excerpt
                  );
                  toast.success(`Extracted note "${created.title}"`);
                }}
              >
                <CopyPlus className="h-3.5 w-3.5 text-emerald-600" />
                Extract selection / excerpt to note
              </ContextMenuItem>
              <ContextMenuItem onSelect={distillIntoNote}>
                <FilePlus2 className="h-3.5 w-3.5 text-zinc-500" />
                Distill full source into note
              </ContextMenuItem>
              <ContextMenuItem
                onSelect={() =>
                  window.open(source.url, "_blank", "noopener,noreferrer")
                }
              >
                <ExternalLink className="h-3.5 w-3.5 text-zinc-500" />
                Open original URL
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        </div>
      );
  }

  return (
    <FolderMetadataInspector
      key={activeCaseId}
      onCollapse={() => setRightPanelOpen(false)}
    />
  );
}
