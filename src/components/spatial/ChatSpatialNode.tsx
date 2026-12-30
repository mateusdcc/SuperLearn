import { CHAT_SKILLS, type ChatSkill } from "@/lib/chatSkills";
import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { type Node, type NodeProps } from "@xyflow/react";
import {
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Loader2,
  Maximize2,
  PanelRight,
  Pencil,
  Quote,
  Sparkles,
  Trash2,
} from "lucide-react";
import { RichMarkdown } from "@/components/markdown/RichMarkdown";
import { CanvasReaderDetail, NodeAction } from "@/components/spatial/nodes/shared";
import type { BrowserNodeData } from "@/plugins/browser/BrowserArticleNode";
import {
  AI_CARD_BG_BY_COLOR,
  SourceCardFrameHandles,
  SourceHighlightBars,
  SourceSideNoteDrawer,
  VisibleReader,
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
import { dispatchResearchCanvasAction } from "@/lib/commandActions";
import { cn } from "@/lib/utils";
import { clearChatProgress, readChatProgress, subscribeToChat } from "@/services/chatGeneration";
import { useInvestigationStore } from "@/store/useInvestigationStore";

export interface ChatNodeData extends BrowserNodeData {
  onCycleChatResult: (sourceId: string, deltaOrIndex: number, absolute?: boolean) => void;
  onDeleteChatResult: (sourceId: string, resultId?: string) => void;
}

export const ChatSpatialNode = React.memo(function ChatSpatialNode({
  id,
  data,
  selected,
}: NodeProps<Node<ChatNodeData>>) {
  const { source } = data;
  const session = useInvestigationStore((state) => state.getActiveSession());
  const sessions = useInvestigationStore((state) => state.sessions);
  const readerDetail = useContext(CanvasReaderDetail);
  const progress = useSyncExternalStore(
    (listener) => subscribeToChat(id, listener),
    () => readChatProgress(id)
  );

  const results = useMemo(() => getChatResults(source), [source]);
  const resultCount = results.length;
  const activeResultIdx = useMemo(() => getActiveChatResultIndex(source), [source]);
  const activeResult = resultCount > 0 ? results[activeResultIdx] : null;
  const hasResults = resultCount > 0;

  const [prompt, setPrompt] = useState(progress?.prompt || activeResult?.prompt || source.chat?.prompt || "");
  const [editing, setEditing] = useState(!hasResults);
  const [caret, setCaret] = useState(0);
  const [suggestIndex, setSuggestIndex] = useState(0);
  const [suggesting, setSuggesting] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const reader = useRef<HTMLDivElement>(null);
  const stickToEnd = useRef(true);
  const prevResultCountRef = useRef(resultCount);

  const {
    noteDraft,
    hasPersonalNote,
    handleSideNoteChange,
    flushSideNote,
  } = useSourceSideNote(source.id, source.userNote, data.onUpdateSourceNote);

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
  } = useSourceTextSelection(source, data.onAddHighlight, data.onExtractQuote);

  const references = useMemo(
    () => getChatReferences(session, sessions).filter((item) => item.id !== id),
    [session, sessions, id]
  );
  const activeMention = suggesting
    ? /(?:^|\s)@("[^"\n]*|[\p{Letter}\p{Number}_.-]*)$/u.exec(prompt.slice(0, caret))
    : null;
  const slashMatch = suggesting ? /^\s*(\/[a-z]*)$/i.exec(prompt.slice(0, caret)) : null;
  const skills = slashMatch ? CHAT_SKILLS.filter((skill) => skill.command.startsWith(slashMatch[1].toLowerCase())) : [];
  const query = activeMention?.[1].replace(/^"/, "").toLowerCase();
  const suggestions =
    query === undefined
      ? []
      : references
          .filter(
            (item) =>
              item.title.toLowerCase().includes(query) ||
              `${item.sourceKind ?? ""}-${item.title}`.toLowerCase().includes(query)
          )
          .slice(0, 7);

  const suggestionCount = skills.length || suggestions.length;
  const answer = progress?.pending
    ? parseChatAnswer(progress.text, readChatModifiers(progress.prompt, references).titles).main
    : source.markdown;
  const composing = !progress?.pending && (editing || Boolean(progress?.error));

  // If a new result arrives (e.g. triggered via Command Palette or Right Inspector), exit compose mode
  useEffect(() => {
    if (resultCount > prevResultCountRef.current) {
      setEditing(false);
      setSuggesting(false);
    } else if (resultCount === 0 && !progress?.pending) {
      setEditing(true);
    }
    prevResultCountRef.current = resultCount;
  }, [resultCount, progress?.pending]);

  useLayoutEffect(() => {
    const viewport = reader.current;
    if (viewport && progress?.pending && stickToEnd.current) {
      viewport.scrollTop = viewport.scrollHeight;
    }
  }, [answer, progress?.pending]);

  useLayoutEffect(() => {
    if (!composing || !selected || data.collapsed) return;
    input.current?.focus({ preventScroll: true });
  }, [composing, selected, data.collapsed]);

  useEffect(() => {
    const onEdit = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) return;
      if (data.collapsed) {
        data.onToggleCollapse(source.id);
      }
      setPrompt(readChatProgress(id)?.prompt ?? activeResult?.prompt ?? source.chat?.prompt ?? "");
      clearSelection();
      setEditing(true);
      requestAnimationFrame(() => input.current?.focus());
    };
    window.addEventListener("superlearn:edit-chat", onEdit);
    return () => window.removeEventListener("superlearn:edit-chat", onEdit);
  }, [id, source.id, source.chat?.prompt, activeResult?.prompt, data.collapsed, data.onToggleCollapse, clearSelection]);

  useEffect(() => {
    const onSkill = (event: Event) => {
      const detail = (event as CustomEvent<{ id: string; command: ChatSkill["command"] }>).detail;
      if (detail.id !== id || readChatProgress(id)?.pending) return;
      if (data.collapsed) data.onToggleCollapse(source.id);
      setEditing(true);
      setPrompt((value) => `${detail.command} ${value.replace(/^\s*\/(research|papers|explain)\s*/i, "")}`);
      setSuggesting(false);
      requestAnimationFrame(() => {
        input.current?.focus();
        input.current?.setSelectionRange(input.current.value.length, input.current.value.length);
      });
    };
    window.addEventListener("superlearn:chat-skill", onSkill);
    return () => window.removeEventListener("superlearn:chat-skill", onSkill);
  }, [id, data.collapsed, data.onToggleCollapse, source.id]);

  const handleMarkdownLinkClick = useCallback(
    (url: string, label: string) => {
      data.onSpawnLink(source.id, url, label);
    },
    [data.onSpawnLink, source.id]
  );

  const cancelEdit = useCallback(() => {
    if (!hasResults) return;
    clearChatProgress(id);
    setPrompt(activeResult?.prompt ?? source.chat?.prompt ?? "");
    setSuggesting(false);
    setEditing(false);
  }, [hasResults, id, activeResult?.prompt, source.chat?.prompt]);

  function send() {
    if (!prompt.trim()) return;
    setSuggesting(false);
    setEditing(false);
    clearSelection();
    stickToEnd.current = true;
    dispatchResearchCanvasAction("sendChatPrompt", id, undefined, prompt);
  }

  function insertMention(index: number) {
    const item = suggestions[index];
    if (!item || !activeMention) return;
    const start = caret - activeMention[1].length - 1;
    const duplicates = references.filter((other) => other.title === item.title).length > 1;
    const mention = duplicates || item.title.includes('"') ? `@${item.id} ` : `@"${item.title}" `;
    setPrompt(prompt.slice(0, start) + mention + prompt.slice(caret));
    setSuggesting(false);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(start + mention.length, start + mention.length);
    });
  }

  function insertSkill(skill: ChatSkill) {
    if (!slashMatch || !skill) return;
    const value = skill.command + " " + prompt.slice(caret).trimStart();
    setPrompt(value);
    setSuggesting(false);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(skill.command.length + 1, skill.command.length + 1);
    });
  }

  const cardBg = AI_CARD_BG_BY_COLOR[data.color] || AI_CARD_BG_BY_COLOR.white;

  return (
    <div
      data-source-node-id={source.id}
      data-testid={`chat-node-${id}`}
      className="group relative flex h-full w-full flex-col"
    >
      <SourceCardFrameHandles
        selected={selected}
        minWidth={280}
        minHeight={data.collapsed ? 76 : 160}
      />

      <div className="relative min-h-0 flex-1">
        {/* Main AI Chat Card Surface */}
        <div
          data-card-surface="chat"
          style={{ "--ai-card-bg": cardBg } as React.CSSProperties}
          className={cn(
            "ai-canvas-card relative z-10 flex h-full w-full flex-col overflow-hidden rounded-xl text-zinc-900 shadow-sm transition-shadow",
            selected && "ring-2 ring-zinc-900/20 shadow-md",
            data.isConnectSource && "ring-2 ring-blue-500"
          )}
        >
          {/* Header Bar — matches BrowserArticleNode chrome with AI controls */}
          <header
            data-node-header
            className="flex h-9 shrink-0 cursor-grab items-center justify-between gap-2 border-b border-zinc-200/70 bg-white/85 px-2.5 active:cursor-grabbing"
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-violet-500" />
              <span className="min-w-0 truncate text-xs font-semibold text-zinc-900">
                {source.chat?.prompt ? source.title : "Chat"}
              </span>
              {resultCount > 1 && (
                <span className="shrink-0 rounded bg-violet-100 px-1 py-0.5 font-mono text-[9.5px] font-medium text-violet-800">
                  {activeResultIdx + 1}/{resultCount}
                </span>
              )}
            </div>

            <div className="nodrag flex shrink-0 items-center gap-0.5">
              {data.spawningLinkUrl && (
                <Loader2 className="mr-1 h-3 w-3 animate-spin text-blue-600" />
              )}

              {!composing && !progress?.pending && (
                <NodeAction
                  type="button"
                  aria-label="Edit Chat prompt"
                  title="Edit Chat prompt"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    dispatchResearchCanvasAction("editChatPrompt", id);
                  }}
                  className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                >
                  <Pencil className="h-3 w-3" />
                </NodeAction>
              )}

              {composing && hasResults && (
                <NodeAction
                  type="button"
                  aria-label="Back to AI result"
                  title="Back to AI result (Esc)"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    cancelEdit();
                  }}
                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                >
                  <ArrowLeft className="h-3 w-3" />
                  <span>Back</span>
                </NodeAction>
              )}

              <NodeAction
                type="button"
                aria-label={`Toggle side note for ${source.title}`}
                title={
                  data.notePanelOpen
                    ? "Collapse personal summary side-panel"
                    : "Open personal summary side-panel"
                }
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  data.onToggleNotePanel(source.id);
                }}
                className={cn(
                  "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors",
                  data.notePanelOpen
                    ? "bg-emerald-100 text-emerald-800"
                    : hasPersonalNote
                    ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                    : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                )}
              >
                <PanelRight className="h-3 w-3" />
                <span>Note</span>
                {hasPersonalNote && !data.notePanelOpen && (
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                )}
              </NodeAction>

              <NodeAction
                type="button"
                aria-label={`Extract quote from ${source.title}`}
                title="Extract excerpt to linked note (E)"
                onMouseDown={(e) => {
                  captureSelection();
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={(event) => handleExtract(event)}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900"
              >
                <Quote className="h-3 w-3" />
              </NodeAction>

              <NodeAction
                type="button"
                title="Open in full side reader (Enter)"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  data.onOpenInspector(source.id);
                }}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900"
              >
                <Maximize2 className="h-3 w-3" />
              </NodeAction>

              <NodeAction
                type="button"
                title={data.collapsed ? "Expand card (M)" : "Collapse card (M)"}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  data.onToggleCollapse(source.id);
                }}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900"
              >
                {data.collapsed ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronUp className="h-3.5 w-3.5" />
                )}
              </NodeAction>

              <NodeAction
                type="button"
                title="Remove card"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  data.onDelete(source.id);
                }}
                className="rounded p-1 text-zinc-400 opacity-0 transition-opacity hover:bg-red-50 hover:text-red-600 group-hover:opacity-100"
              >
                <Trash2 className="h-3 w-3" />
              </NodeAction>
            </div>
          </header>

          {/* Sub-bar showing prompt/AI provenance when reading */}
          {!data.collapsed && !composing && hasResults && (
            <div className="flex h-6 shrink-0 items-center justify-between gap-2 border-b border-zinc-100 bg-zinc-50/75 px-2.5 font-mono text-[10px] text-zinc-400">
              <span className="truncate" title={activeResult?.prompt ?? source.chat?.prompt}>
                {activeResult?.prompt ?? source.chat?.prompt ?? source.domain}
              </span>
              <span className="shrink-0 text-violet-500/80">{source.domain}</span>
            </div>
          )}

          {/* Collapsed Preview */}
          {data.collapsed && (
            <div className="line-clamp-2 px-3 py-2 text-[11px] text-zinc-500">
              {hasPersonalNote ? noteDraft : source.excerpt || source.chat?.prompt || "Empty AI Chat node"}
            </div>
          )}

          {/* Main Body */}
          <div
            className={cn(
              "flex min-h-0 flex-1 flex-col overflow-hidden",
              data.collapsed && "hidden"
            )}
          >
            {composing ? (
              <form
                className="nodrag nopan relative flex min-h-0 flex-1 flex-col gap-2 p-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  send();
                }}
              >
                <textarea
                  ref={input}
                  value={prompt}
                  placeholder="Ask about your cards, or type / for AI skills…"
                  aria-label="Chat prompt"
                  aria-autocomplete="list"
                  autoComplete="off"
                  spellCheck
                  className="nowheel min-h-16 flex-1 resize-none bg-transparent text-sm leading-relaxed outline-none placeholder:text-zinc-400"
                  onChange={(event) => {
                    setPrompt(event.target.value);
                    setCaret(event.target.selectionStart ?? 0);
                    setSuggestIndex(0);
                    setSuggesting(true);
                  }}
                  onClick={(event) => {
                    setCaret(event.currentTarget.selectionStart ?? 0);
                    setSuggestIndex(0);
                    setSuggesting(true);
                  }}
                  onKeyDown={(event) => {
                    if (suggestionCount && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
                      event.preventDefault();
                      setSuggestIndex(
                        (suggestIndex + (event.key === "ArrowDown" ? 1 : -1) + suggestionCount) %
                          suggestionCount
                      );
                    } else if (
                      suggestionCount &&
                      (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey))
                    ) {
                      event.preventDefault();
                      if (skills.length) insertSkill(skills[suggestIndex]);
                      else insertMention(suggestIndex);
                    } else if (event.key === "Escape") {
                      event.preventDefault();
                      event.stopPropagation();
                      if (suggestionCount) {
                        setSuggesting(false);
                      } else if (hasResults) {
                        cancelEdit();
                      }
                    } else if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      send();
                    }
                  }}
                />
                {skills.length > 0 && (
                  <div role="listbox" aria-label="AI skills" className="absolute inset-x-3 top-14 z-10 rounded-lg border bg-white p-1 shadow-md">
                    {skills.map((skill, index) => (
                      <button key={skill.id} type="button" role="option" aria-selected={index === suggestIndex}
                        className="block w-full rounded px-2 py-1.5 text-left text-xs aria-selected:bg-violet-50 hover:bg-violet-50"
                        onMouseDown={(event) => event.preventDefault()} onClick={() => insertSkill(skill)}>
                        <span className="font-mono font-semibold text-violet-700">{skill.command}</span>
                        <span className="ml-2 text-zinc-500">{skill.description}</span>
                      </button>
                    ))}
                  </div>
                )}
                {suggestions.length > 0 && (
                  <div
                    role="listbox"
                    aria-label="Mention canvas card"
                    className="absolute inset-x-3 top-14 z-10 max-h-36 overflow-auto rounded-lg border bg-white p-1 shadow-md"
                  >
                    {suggestions.map((item, index) => (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={index === suggestIndex}
                        className="block w-full truncate rounded px-2 py-1 text-left text-xs aria-selected:bg-violet-50"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => insertMention(index)}
                      >
                        {item.title} <span className="ml-1 text-zinc-400">{item.kind}</span>
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex items-center justify-end gap-2">
                  {progress?.error && (
                    <p role="alert" className="mr-auto text-xs text-rose-700">
                      {progress.error}
                    </p>
                  )}
                  {hasResults && (
                    <button
                      type="button"
                      aria-label="Cancel editing prompt"
                      onClick={cancelEdit}
                      className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 hover:text-zinc-900"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    aria-label="Send Chat prompt"
                    disabled={!prompt.trim()}
                    className="rounded-lg bg-zinc-900 p-1.5 text-white hover:bg-zinc-700 disabled:opacity-35"
                  >
                    <ArrowUp className="size-4" />
                  </button>
                </div>
              </form>
            ) : (
              <>
                {readerDetail === "overview" && !progress?.pending ? (
                  <p className="line-clamp-4 px-3.5 py-3 text-[12.5px] text-zinc-500">
                    {source.excerpt || answer}
                  </p>
                ) : (
                  <div
                    ref={reader}
                    aria-busy={Boolean(progress?.pending)}
                    onMouseUp={captureSelection}
                    onKeyUp={captureSelection}
                    onScroll={() => {
                      const view = reader.current;
                      if (view) {
                        stickToEnd.current =
                          view.scrollHeight - view.clientHeight - view.scrollTop < 40;
                      }
                    }}
                    className="nodrag nowheel min-h-0 flex-1 cursor-text select-text overflow-y-auto px-3.5 py-3 text-[12.5px]"
                    data-testid="chat-markdown"
                  >
                    <VisibleReader
                      enabled={readerDetail === "visible" && !progress?.pending}
                      preview={<p className="line-clamp-4 text-zinc-500">{source.excerpt}</p>}
                    >
                      {answer && (
                        <RichMarkdown
                          content={answer}
                          aiMath
                          className="prose-xs leading-relaxed"
                          highlights={progress?.pending ? undefined : source.highlights}
                          onLinkClick={handleMarkdownLinkClick}
                          onHighlightClick={(hl) => {
                            setSelectedSnippet("");
                            setActiveHighlight(hl);
                          }}
                        />
                      )}
                      {progress?.pending && (
                        <span role="status" className="text-xs text-violet-700">
                          {answer ? "Generating…" : progress.phase || "Gathering context and generating…"}
                        </span>
                      )}
                      {!progress?.pending && !answer && (
                        <p className="text-xs text-zinc-500">
                          The response was sent to the requested description cards.
                        </p>
                      )}
                    </VisibleReader>
                  </div>
                )}

                {selectedSnippet || activeHighlight ? (
                  <SourceHighlightBars
                    source={source}
                    selectedSnippet={selectedSnippet}
                    activeHighlight={activeHighlight}
                    onHighlightSelection={handleHighlightSelection}
                    onExtract={handleExtract}
            onCopySelection={copySelection}
                    onExtractQuote={data.onExtractQuote}
                    onRemoveHighlight={data.onRemoveHighlight}
                    onDismissActiveHighlight={() => setActiveHighlight(null)}
                  />
                ) : !progress?.pending && resultCount > 1 ? (
                  <div
                    data-testid={`chat-pagination-${source.id}`}
                    className="nodrag flex h-8 shrink-0 items-center justify-between border-t border-zinc-100 bg-zinc-50/80 px-2.5"
                  >
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Previous AI result"
                        title="Previous AI result"
                        disabled={activeResultIdx <= 0}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          clearSelection();
                          data.onCycleChatResult(source.id, activeResultIdx - 1, true);
                        }}
                        className="rounded p-0.5 text-zinc-600 hover:bg-black/5 hover:text-zinc-950 disabled:opacity-30"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <span
                        data-testid={`chat-result-counter-${source.id}`}
                        className="min-w-[38px] text-center font-mono text-[10.5px] font-medium text-zinc-700"
                      >
                        {activeResultIdx + 1} / {resultCount}
                      </span>
                      <button
                        type="button"
                        aria-label="Next AI result"
                        title="Next AI result"
                        disabled={activeResultIdx >= resultCount - 1}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          clearSelection();
                          data.onCycleChatResult(source.id, activeResultIdx + 1, true);
                        }}
                        className="rounded p-0.5 text-zinc-600 hover:bg-black/5 hover:text-zinc-950 disabled:opacity-30"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <button
                      type="button"
                      aria-label="Delete AI result"
                      title="Delete current result"
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        clearSelection();
                        data.onDeleteChatResult(source.id, activeResult?.id);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-red-200/80 bg-white px-2 py-0.5 text-[10px] font-medium text-red-600 transition-colors hover:bg-red-50"
                    >
                      <Trash2 className="h-2.5 w-2.5" />
                      Delete
                    </button>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>

        {/* Minimalist External Sliding Note Drawer — shared with Web Node */}
        <SourceSideNoteDrawer
          source={source}
          open={Boolean(data.notePanelOpen)}
          collapsed={Boolean(data.collapsed)}
          noteDraft={noteDraft}
          onChange={handleSideNoteChange}
          onFlush={flushSideNote}
          onPromote={data.onPromoteSourceNote}
          onClose={data.onToggleNotePanel}
        />
      </div>
    </div>
  );
}, (prev, next) =>
  prev.selected === next.selected &&
  prev.data.source === next.data.source &&
  prev.data.color === next.data.color &&
  prev.data.collapsed === next.data.collapsed &&
  prev.data.notePanelOpen === next.data.notePanelOpen &&
  prev.data.isConnectSource === next.data.isConnectSource &&
  prev.data.spawningLinkUrl === next.data.spawningLinkUrl
);
