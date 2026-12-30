import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  CopyPlus,
  ExternalLink,
  FilePlus2,
  Globe,
  Highlighter,
  Layers,
  MoreHorizontal,
  Pencil,
  Plus,
  Settings,
  Sparkles,
  StickyNote,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { RichMarkdown } from "@/components/markdown/RichMarkdown";
import { NodeHiddenMetadataRow } from "./NodeHiddenMetadataRow";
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
import {
  SourceHighlightBars,
  useSourceSideNote,
  useSourceTextSelection,
} from "@/plugins/browser/sourceCardShared";
import {
  getActiveChatResultIndex,
  getChatReferences,
  getChatResults,
  parseChatAnswer,
  readChatModifiers,
} from "@/lib/chatContext";
import { dispatchResearchCanvasAction, runCommandAction } from "@/lib/commandActions";
import { readSourceView } from "@/lib/sourceViews";
import { escapeHtml } from "@/lib/utils";
import { clearChatProgress, readChatProgress, subscribeToChat } from "@/services/chatGeneration";
import { fetchUrlArticle } from "@/services/tauriBridge";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import type { EvidenceSource, HighlightColor } from "@/types/investigation";

interface SourceInspectorViewProps {
  activeSource: EvidenceSource;
  onCollapse: () => void;
}

export function SourceInspectorView({ activeSource, onCollapse }: SourceInspectorViewProps) {
  const session = useInvestigationStore((s) => s.getActiveSession());
  const sessions = useInvestigationStore((state) => state.sessions);
  const fullArticle = useInvestigationStore((state) =>
    activeSource.sectionView?.showFull
      ? state
          .getActiveSession()
          .sources.find(({ id }) => id === activeSource.sectionView?.originalId)
      : undefined
  );
  const createFieldNote = useInvestigationStore((s) => s.createFieldNote);
  const updateFieldNote = useInvestigationStore((s) => s.updateFieldNote);
  const spawnBrowserCardFromArticle = useInvestigationStore(
    (s) => s.spawnBrowserCardFromArticle
  );
  const extractQuoteToNote = useInvestigationStore((s) => s.extractQuoteToNote);
  const updateSourceNote = useInvestigationStore((s) => s.updateSourceNote);
  const addSourceHighlight = useInvestigationStore((s) => s.addSourceHighlight);
  const removeSourceHighlight = useInvestigationStore((s) => s.removeSourceHighlight);
  const cycleStackedWebNote = useInvestigationStore((s) => s.cycleStackedWebNote);
  const cycleChatResult = useInvestigationStore((s) => s.cycleChatResult);
  const deleteChatResult = useInvestigationStore((s) => s.deleteChatResult);
  const setOmnibarOpen = useInvestigationStore((s) => s.setOmnibarOpen);

  const source = readSourceView(activeSource, fullArticle);
  const isChat = Boolean(source.chat);

  const progress = useSyncExternalStore(
    (listener) => (isChat ? subscribeToChat(source.id, listener) : () => {}),
    () => (isChat ? readChatProgress(source.id) : undefined)
  );

  const chatResults = useMemo(() => (isChat ? getChatResults(source) : []), [isChat, source]);
  const chatResultCount = chatResults.length;
  const activeResultIdx = useMemo(
    () => (isChat ? getActiveChatResultIndex(source) : 0),
    [isChat, source]
  );
  const activeResult = chatResultCount > 0 ? chatResults[activeResultIdx] : null;
  const hasChatResults = chatResultCount > 0;

  const [editingPrompt, setEditingPrompt] = useState(isChat && !hasChatResults);
  const [promptDraft, setPromptDraft] = useState(
    progress?.prompt || activeResult?.prompt || source.chat?.prompt || ""
  );
  const promptInputRef = useRef<HTMLTextAreaElement>(null);
  const prevResultCountRef = useRef(chatResultCount);

  useEffect(() => {
    if (!isChat) return;
    if (chatResultCount > prevResultCountRef.current) {
      setEditingPrompt(false);
    } else if (chatResultCount === 0 && !progress?.pending) {
      setEditingPrompt(true);
    }
    prevResultCountRef.current = chatResultCount;
  }, [isChat, chatResultCount, progress?.pending]);

  useEffect(() => {
    if (!editingPrompt && isChat) {
      setPromptDraft(activeResult?.prompt ?? source.chat?.prompt ?? "");
    }
  }, [editingPrompt, isChat, activeResult?.prompt, source.chat?.prompt]);

  const {
    noteDraft: sourceNoteDraft,
    handleSideNoteChange: handleInspectorSourceNoteChange,
    flushSideNote: flushInspectorSourceNote,
  } = useSourceSideNote(source.id, source.userNote, updateSourceNote);

  const handleAddHighlightWithToast = useCallback(
    (sourceId: string, text: string, color: HighlightColor = "yellow", occurrence?: number, stackEntryId?: string) => {
      const created = addSourceHighlight(sourceId, text, color, occurrence, stackEntryId);
      if (created) toast.success("Highlighted passage");
    },
    [addSourceHighlight]
  );

  const handleExtractQuoteWithToast = useCallback(
    (sourceId: string, quoteText: string, seeLater?: boolean, anchor?: { highlightId?: string; occurrence?: number; stackEntryId?: string }) => {
      const created = extractQuoteToNote(sourceId, quoteText, seeLater, anchor);
      if (seeLater) toast.success("Saved for later in Subgoals");
      else toast.success(`Extracted note "${created.title}"`);
    },
    [extractQuoteToNote]
  );

  const handleRemoveHighlightWithToast = useCallback(
    (sourceId: string, highlightId: string) => {
      removeSourceHighlight(sourceId, highlightId);
      toast.info("Removed highlight");
    },
    [removeSourceHighlight]
  );

  const {
    selectedSnippet,
    activeHighlight,
    setActiveHighlight,
    setSelectedSnippet,
    clearSelection,
    captureSelection,
    handleHighlightSelection,
    handleExtract,
    copySelection,
    readSelection,
  } = useSourceTextSelection(
    source,
    handleAddHighlightWithToast,
    handleExtractQuoteWithToast
  );

  const references = useMemo(
    () => (isChat ? getChatReferences(session, sessions).filter((item) => item.id !== source.id) : []),
    [isChat, session, sessions, source.id]
  );

  const renderedMarkdown = useMemo(() => {
    if (isChat && progress?.pending) {
      return parseChatAnswer(
        progress.text,
        readChatModifiers(progress.prompt, references).titles
      ).main;
    }
    return source.markdown;
  }, [isChat, progress, references, source.markdown]);

  const distillIntoNote = () => {
    const n = createFieldNote(source.title.slice(0, 42));
    updateFieldNote(n.id, {
      citedSourceIds: [source.id],
      html: `<blockquote><p>${escapeHtml(source.excerpt)}</p></blockquote><p>My synthesis: </p>`,
    });
    toast.success("Created note from source");
  };

  const startEditPrompt = () => {
    setPromptDraft(readChatProgress(source.id)?.prompt ?? activeResult?.prompt ?? source.chat?.prompt ?? "");
    setEditingPrompt(true);
    requestAnimationFrame(() => promptInputRef.current?.focus());
  };

  const cancelEditPrompt = () => {
    if (!hasChatResults) return;
    clearChatProgress(source.id);
    setPromptDraft(activeResult?.prompt ?? source.chat?.prompt ?? "");
    setEditingPrompt(false);
  };

  const sendPrompt = () => {
    if (!promptDraft.trim()) return;
    setEditingPrompt(false);
    clearSelection();
    dispatchResearchCanvasAction("sendChatPrompt", source.id, undefined, promptDraft);
  };

  return (
    <div className="flex h-full flex-col bg-white" data-testid={`source-inspector-${source.id}`}>
      {/* Clean Heptabase-style header */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-2.5">
        <Button
          size="icon"
          variant="ghost"
          onClick={onCollapse}
          title="Collapse panel"
        >
          <ChevronsRight className="h-4 w-4" />
        </Button>

        <div className="flex min-w-0 max-w-[220px] items-center gap-1.5 rounded-md bg-zinc-100/90 px-2.5 py-1 text-[11px] font-medium text-zinc-700">
          {isChat ? (
            <Sparkles className="h-3 w-3 shrink-0 text-violet-500" />
          ) : (
            <Globe className="h-3 w-3 shrink-0 text-zinc-500" />
          )}
          <span className="truncate">{source.domain}</span>
          {isChat && chatResultCount > 1 && (
            <span className="shrink-0 rounded bg-violet-100 px-1 py-0.25 font-mono text-[9.5px] font-semibold text-violet-800">
              {activeResultIdx + 1}/{chatResultCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5">
          {isChat && !progress?.pending && !editingPrompt && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-[11px]"
              onClick={startEditPrompt}
              title="Edit Chat prompt"
            >
              <Pencil className="h-3 w-3" />
              Edit
            </Button>
          )}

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
              {isChat && (
                <>
                  <DropdownMenuItem onSelect={startEditPrompt}>
                    <Pencil className="h-3.5 w-3.5 text-violet-600" />
                    Edit Chat prompt
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => runCommandAction("openChatSettings")}>
                    <Settings className="h-3.5 w-3.5 text-zinc-500" />
                    Configure Chat Nodes
                  </DropdownMenuItem>
                </>
              )}
              {source.url && (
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
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <ContextMenu>
        <ContextMenuTrigger asChild>
          <ScrollArea className="flex-1">
            <div className="px-6 py-5" data-source-node-id={source.id}>
              <p className="mb-1 text-[11px] text-zinc-400">
                {isChat ? `AI Chat · ${source.domain}` : `Web clip · ${source.domain}`}
              </p>
              <h2 className="mb-3 text-xl font-bold tracking-tight text-zinc-950">
                {source.title}
              </h2>

              {/* AI Chat Prompt & Pagination Panel */}
              {isChat && (
                <div className="mb-4 rounded-xl border border-violet-200/80 bg-violet-50/45 p-3">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-violet-950">
                      <Sparkles className="h-3 w-3 text-violet-600" />
                      Prompt
                    </span>
                    <div className="flex items-center gap-1.5">
                      {chatResultCount > 1 && !editingPrompt && !progress?.pending && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label="Previous AI result"
                            disabled={activeResultIdx <= 0}
                            onClick={() => {
                              clearSelection();
                              cycleChatResult(source.id, activeResultIdx - 1, true);
                            }}
                            className="rounded p-0.5 text-violet-800 hover:bg-violet-200/60 disabled:opacity-30"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                          </button>
                          <span
                            data-testid={`inspector-chat-counter-${source.id}`}
                            className="min-w-[34px] text-center font-mono text-[10.5px] font-medium text-violet-900"
                          >
                            {activeResultIdx + 1} / {chatResultCount}
                          </span>
                          <button
                            type="button"
                            aria-label="Next AI result"
                            disabled={activeResultIdx >= chatResultCount - 1}
                            onClick={() => {
                              clearSelection();
                              cycleChatResult(source.id, activeResultIdx + 1, true);
                            }}
                            className="rounded p-0.5 text-violet-800 hover:bg-violet-200/60 disabled:opacity-30"
                          >
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Delete AI result"
                            title="Delete current result"
                            onClick={() => {
                              clearSelection();
                              deleteChatResult(source.id, activeResult?.id);
                              toast.info("Deleted AI result");
                            }}
                            className="ml-1 inline-flex items-center gap-1 rounded-md border border-red-200/80 bg-white px-1.5 py-0.5 text-[10px] font-medium text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-2.5 w-2.5" />
                            Delete
                          </button>
                        </div>
                      )}
                      {!editingPrompt && !progress?.pending && (
                        <button
                          type="button"
                          onClick={startEditPrompt}
                          className="inline-flex items-center gap-1 rounded-md border border-violet-200 bg-white px-2 py-0.5 text-[10.5px] font-medium text-violet-800 hover:bg-violet-100/70"
                        >
                          <Pencil className="h-2.5 w-2.5" />
                          Edit prompt
                        </button>
                      )}
                    </div>
                  </div>

                  {editingPrompt || progress?.error ? (
                    <form
                      className="space-y-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        sendPrompt();
                      }}
                    >
                      <textarea
                        ref={promptInputRef}
                        rows={3}
                        aria-label="Inspector Chat prompt"
                        value={promptDraft}
                        onChange={(e) => setPromptDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            e.preventDefault();
                            if (hasChatResults) cancelEditPrompt();
                          } else if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            sendPrompt();
                          }
                        }}
                        placeholder="Ask about your cards, or use /research, /papers or /explain…"
                        className="w-full resize-none rounded-lg border border-violet-200/90 bg-white px-2.5 py-2 text-xs leading-relaxed text-zinc-900 placeholder:text-zinc-400 focus:border-violet-400 focus:outline-none"
                      />
                      <div className="flex items-center justify-end gap-2">
                        {progress?.error && (
                          <p role="alert" className="mr-auto text-[11px] text-rose-700">
                            {progress.error}
                          </p>
                        )}
                        {hasChatResults && (
                          <button
                            type="button"
                            aria-label="Cancel editing prompt"
                            onClick={cancelEditPrompt}
                            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                          >
                            Cancel
                          </button>
                        )}
                        <button
                          type="submit"
                          aria-label="Send Inspector Chat prompt"
                          disabled={!promptDraft.trim()}
                          className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-zinc-700 disabled:opacity-35"
                        >
                          <ArrowUp className="h-3 w-3" />
                          Run
                        </button>
                      </div>
                    </form>
                  ) : (
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-zinc-700">
                      {activeResult?.prompt ?? source.chat?.prompt ?? "No prompt yet"}
                    </p>
                  )}
                </div>
              )}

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
                  onChange={(e) => handleInspectorSourceNoteChange(e.target.value)}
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
                        data-passage-stack-entry={entry.id}
                        onMouseUp={captureSelection}
                        onKeyUp={captureSelection}
                        onClick={() => cycleStackedWebNote(source.id, idx, true)}
                        className={`cursor-pointer rounded-xl border p-3.5 transition-colors ${
                          isTop
                            ? "border-sky-300 bg-sky-50/50"
                            : "border-zinc-200 bg-white hover:border-zinc-300"
                        }`}
                      >
                        {source.highlights?.some(h => h.stackEntryId === entry.id) ? (
                          <RichMarkdown content={entry.sentence} highlights={source.highlights.filter(h => h.stackEntryId === entry.id)}
                            onHighlightClick={hl => { setSelectedSnippet(""); setActiveHighlight(hl); }} />
                        ) : <p data-passage-source-text className="text-[13px] leading-relaxed text-zinc-800">&ldquo;{entry.sentence}&rdquo;</p>}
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
                <div
                  onMouseUp={captureSelection}
                  onKeyUp={captureSelection}
                  className="cursor-text select-text"
                  data-testid="inspector-source-markdown"
                >
                  {renderedMarkdown && (
                    <RichMarkdown
                      content={renderedMarkdown}
                      aiMath={isChat || Boolean(source.aiDescription)}
                      highlights={progress?.pending ? undefined : source.highlights?.filter(h => !source.sectionView || (h.fullArticle ?? false) === Boolean(source.sectionView.showFull))}
                      onHighlightClick={(hl) => {
                        setSelectedSnippet("");
                        setActiveHighlight(hl);
                      }}
                      onLinkClick={async (url, label) => {
                        const state = useInvestigationStore.getState();
                        const session = state.getActiveSession();
                        const stack = session.archives.find((item) => item.stack && item.memberIds.includes(source.id));
                        const existing = stack && session.sources.find((item) => stack.memberIds.includes(item.id) && item.url === url);
                        if (stack && existing) {
                          state.setStackMember(stack.id, existing.id);
                          state.setSelectedItem({ type: "source", id: existing.id });
                          return;
                        }
                        const id = toast.loading(`Loading "${label}" onto canvas...`);
                        try {
                          const article = await fetchUrlArticle(url);
                          const spawned = spawnBrowserCardFromArticle(article, source.id);
                          toast.success(`Appended "${spawned.title}" to canvas`, { id });
                        } catch (e) {
                          toast.error((e as Error).message || "Could not load link", { id });
                        }
                      }}
                    />
                  )}
                  {progress?.pending && (
                    <span role="status" className="mt-2 inline-block text-xs text-violet-700">
                      {renderedMarkdown ? "Generating…" : progress.phase || "Gathering context and generating…"}
                    </span>
                  )}
                  {isChat && !progress?.pending && !renderedMarkdown && hasChatResults && (
                    <p className="text-xs text-zinc-500">
                      The response was sent to the requested description cards.
                    </p>
                  )}
                </div>
              )}
            </div>
          </ScrollArea>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem
            onSelect={() => {
              const selection = readSelection();
              extractQuoteToNote(source.id, selection.text || source.excerpt, true, selection);
              window.getSelection()?.removeAllRanges();
              toast.success("Saved for later in Subgoals");
            }}
          >
            <CopyPlus className="h-3.5 w-3.5 text-emerald-600" />
            Save passage for later
          </ContextMenuItem>
          <ContextMenuItem
            onSelect={() => {
              const selection = readSelection();
              if (selection.text.length < 3) {
                toast.info("Select text to highlight");
                return;
              }
              addSourceHighlight(source.id, selection.text, "yellow", selection.occurrence, selection.stackEntryId);
              window.getSelection()?.removeAllRanges();
              toast.success("Highlighted passage");
            }}
          >
            <Highlighter className="h-3.5 w-3.5 text-amber-500" />
            Highlight selected text
          </ContextMenuItem>
          <ContextMenuItem
            onSelect={() => {
              const selection = readSelection();
              const created = extractQuoteToNote(source.id, selection.text.length >= 4 ? selection.text : source.excerpt, false, selection);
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
          {source.url && (
            <ContextMenuItem
              onSelect={() => window.open(source.url, "_blank", "noopener,noreferrer")}
            >
              <ExternalLink className="h-3.5 w-3.5 text-zinc-500" />
              Open original URL
            </ContextMenuItem>
          )}
        </ContextMenuContent>
      </ContextMenu>

      <div className="shrink-0 border-t border-zinc-100 bg-zinc-50/50 px-4 py-2">
        <NodeHiddenMetadataRow nodeId={source.id} />
      </div>

      <SourceHighlightBars
        source={source}
        selectedSnippet={selectedSnippet}
        activeHighlight={activeHighlight}
        onHighlightSelection={handleHighlightSelection}
        onExtract={handleExtract}
            onCopySelection={copySelection}
        onExtractQuote={handleExtractQuoteWithToast}
        onRemoveHighlight={handleRemoveHighlightWithToast}
        onDismissActiveHighlight={() => setActiveHighlight(null)}
        testIdPrefix="inspector-highlight-bar"
      />
    </div>
  );
}
