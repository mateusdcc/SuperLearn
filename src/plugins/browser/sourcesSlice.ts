import { getCardOwnerArchiveId } from "@/lib/archiveUtils";
import { createChatDescription, getActiveChatResultIndex, getChatResults } from "@/lib/chatContext";
import { computeShortestHandles } from "@/lib/shortestHandles";
import { uid } from "@/lib/utils";
import type {
  ArchiveNodeModel,
  ClippedArticle,
  CanvasCardLayout,
  CardColor,
  ChatResultEntry,
  EvidenceEdge,
  EvidenceSource,
  HighlightColor,
  SentenceMatchItem,
  SourceHighlight,
  StackedWebEntry,
} from "@/types/investigation";
import {
  createInitialSession,
  getAbsolutePos,
  optimizeEdgesForShortestPaths,
  stackSpawnedSiblings,
} from "@/kernel/store/sessionHelpers";
import type { SourcesSlice, StoreSliceCreator } from "@/kernel/store/types";

function researchSource(article: ClippedArticle): EvidenceSource {
  return {
    id: uid("src"), clippedAt: new Date().toISOString(),
    title: article.title, url: article.url, domain: article.domain,
    sourceKind: article.source_kind === "wikipedia" || article.source_kind === "arxiv" ? article.source_kind : "web",
    excerpt: article.excerpt, markdown: article.markdown, wordCount: article.word_count,
    linkedSubgoalIds: [], pinnedToCanvas: true, outboundLinks: article.outbound_links,
    wikiComplete: article.wiki_complete,
  };
}

export const createSourcesSlice: StoreSliceCreator<SourcesSlice> = (
  set,
  get,
  { pushCheckpointInternal, triggerVaultSync, updateActiveSession }
) => {
  return {
  createChatNode: (pos) =>
    get().addClippedSource({
      title: "Chat", url: "", domain: "SuperLearn AI", sourceKind: "primary",
      excerpt: "", markdown: "", wordCount: 0, linkedSubgoalIds: [], pinnedToCanvas: true,
      chat: { prompt: "", contextIds: [] },
    }, pos),

  commitChatResponse: (scope, id, result) => {
    const state = get();
    if (state.activeVault?.id !== scope.vaultId) return;
    const session = state.sessions[scope.caseId];
    const parent = session?.sources.find((source) => source.id === id);
    if (!parent?.chat) return;
    if (state.activeCaseId === scope.caseId) pushCheckpointInternal("generate Chat response");
    const owner = getCardOwnerArchiveId(id, session.archives);
    const position = getAbsolutePos(id, session.cardLayouts, session.groups);
    const cards = { ...session.cardLayouts };
    const edges = [...session.edges];
    const descriptions: EvidenceSource[] = [];
    const newIds: string[] = [];
    for (const child of result.children) {
      const existing = session.sources.find((item) =>
        item.aiDescription?.parentChatId === id && item.title === child.title &&
        !descriptions.some((updated) => updated.id === item.id));
      const childId = existing?.id ?? uid("src");
      const description = createChatDescription(parent, childId, child.title, child.markdown);
      descriptions.push(existing ? { ...existing, ...description, userNote: existing.userNote,
        highlights: existing.highlights, linkedSubgoalIds: existing.linkedSubgoalIds } : description);
      if (existing) continue;
      newIds.push(childId);
      cards[childId] = {
        x: Math.round(position.x + position.width + 78), y: position.y + 9999 + newIds.length,
        width: 380, height: 340, color: "white", spawnedFromId: id,
      };
      edges.push({ id: uid("edge"), source: id, target: childId, label: "generated", kind: "DERIVES" });
    }
    const byId = new Map(descriptions.map((description) => [description.id, description]));
    const sources = session.sources.map((source) => {
      if (source.id !== id) return byId.get(source.id) ?? source;
      const title = result.prompt.replace(/\s+/g, " ").trim().slice(0, 58) || "Chat";
      const wordCount = result.main.split(/\s+/).filter(Boolean).length;
      const excerpt = result.main.slice(0, 240);
      const existingResults = getChatResults(source);
      const activeIdx = getActiveChatResultIndex(source);
      const syncedExisting = existingResults.map((entry, idx) =>
        idx === activeIdx ? { ...entry, highlights: source.highlights ?? entry.highlights } : entry
      );
      const newEntry: ChatResultEntry = {
        id: uid("chatres"),
        prompt: result.prompt,
        title,
        markdown: result.main,
        excerpt,
        wordCount,
        contextIds: result.contextIds,
        highlights: [],
        createdAt: new Date().toISOString(),
      };
      const nextResults = [...syncedExisting, newEntry];
      const nextIndex = nextResults.length - 1;
      return {
        ...source,
        title,
        markdown: result.main,
        excerpt,
        wordCount,
        highlights: [],
        chat: {
          prompt: result.prompt,
          contextIds: result.contextIds,
          results: nextResults,
          activeResultIndex: nextIndex,
        },
      };
    });
    let archives = newIds.length && owner ? session.archives.map((archive) => archive.id === owner
      ? { ...archive, memberIds: [...archive.memberIds, ...newIds] } : archive) : session.archives;
    let layouts = newIds.length ? stackSpawnedSiblings(id, cards, session.groups) : { ...session.cardLayouts };
    const materials: EvidenceSource[] = [];
    let researchStackId: string | undefined;
    if (result.researchArticles?.length) {
      const parentStack = archives.find((archive) => archive.id === owner && archive.stack);
      const existing = new Map(session.sources.filter((item) => parentStack?.memberIds.includes(item.id) && item.url)
        .map((item) => [item.url, item.id]));
      const resourceIds = result.researchArticles.map((article) => {
        const previous = existing.get(article.url);
        if (previous) return previous;
        const material = researchSource(article);
        materials.push(material);
        layouts[material.id] = { x: 0, y: 0, width: 430, height: 410, color: "white" };
        existing.set(article.url, material.id);
        return material.id;
      });
      // Keep the research inputs available to downstream Chat nodes and result history.
      const updatedChat = sources.find((source) => source.id === id)!;
      const contextIds = [...new Set([...result.contextIds, ...resourceIds])];
      if (updatedChat.chat) {
        updatedChat.chat.contextIds = contextIds;
        const entries = updatedChat.chat.results!;
        entries[entries.length - 1] = { ...entries[entries.length - 1], contextIds };
      }
      if (parentStack) {
        researchStackId = parentStack.id;
        archives = archives.map((archive) => archive.id === parentStack.id
          ? { ...archive, memberIds: [...new Set([id, ...archive.memberIds, ...resourceIds])],
              stack: { ...archive.stack, activeMemberId: id } }
          : archive);
      } else {
        const now = new Date().toISOString();
        const stack: ArchiveNodeModel = {
          id: uid("arch"), title: updatedChat.title, html: "", plainText: "", outputs: [],
          showInheritedOutputs: false, memberIds: [id, ...resourceIds], parentArchiveId: owner,
          stack: { activeMemberId: id }, createdAt: now, updatedAt: now,
        };
        researchStackId = stack.id;
        const layout = layouts[id];
        layouts[stack.id] = { ...layout, x: layout?.x ?? position.x, y: layout?.y ?? position.y,
          width: Math.max(480, layout?.width ?? 430), height: Math.max(540, (layout?.height ?? 380) + 80),
          color: layout?.color ?? "white", collapsed: false };
        if (layout) layouts[id] = { ...layout, groupId: undefined, collapsed: false };
        archives = [...archives.map((archive) => archive.id === owner
          ? { ...archive, memberIds: archive.memberIds.map((member) => member === id ? stack.id : member) }
          : archive), stack];
      }
    }
    const next = {
      ...session,
      sources: [...sources, ...descriptions.filter(({ id: childId }) => newIds.includes(childId)), ...materials],
      edges,
      cardLayouts: layouts,
      archives,
      lastUpdated: new Date().toISOString(),
    };
    set({ sessions: { ...state.sessions, [scope.caseId]: next },
      ...(researchStackId && state.activeCaseId === scope.caseId && state.activeArchiveId === owner
        ? { selectedCanvasIds: [researchStackId] } : {}) });
    triggerVaultSync();
  },

  appendResearchArticles: (articles, pos) => {
    const session = get().getActiveSession();
    const owner = get().activeArchiveId;
    const existing = new Set(session.sources.filter((source) => getCardOwnerArchiveId(source.id, session.archives) === owner).map((source) => source.url));
    const added = articles.flatMap((article) => {
      if (existing.has(article.url)) return [];
      existing.add(article.url);
      return [researchSource(article)];
    });
    if (!added.length) return [];
    pushCheckpointInternal("append research sources");
    updateActiveSession((cur) => ({
      ...cur, sources: [...cur.sources, ...added],
      cardLayouts: { ...cur.cardLayouts, ...Object.fromEntries(added.map((source, index) => [source.id, {
        x: pos.x + (index % 3) * 470, y: pos.y + Math.floor(index / 3) * 450,
        width: 430, height: 410, color: "white", notePanelOpen: false,
      }])) },
      archives: cur.archives.map((archive) => archive.id === owner
        ? { ...archive, memberIds: [...archive.memberIds, ...added.map(({ id }) => id)] } : archive),
    }));
    set({ selectedCanvasIds: [added[0].id] });
    return added;
  },

  cycleChatResult: (sourceId, deltaOrIndex, absolute = false) => {
    updateActiveSession((cur) => ({
      ...cur,
      sources: cur.sources.map((s) => {
        if (s.id !== sourceId || !s.chat) return s;
        const results = getChatResults(s);
        if (results.length <= 1) return s;
        const curIdx = getActiveChatResultIndex(s);
        const synced = results.map((entry, idx) =>
          idx === curIdx ? { ...entry, highlights: s.highlights ?? entry.highlights } : entry
        );
        const nextIdx = absolute
          ? Math.max(0, Math.min(synced.length - 1, deltaOrIndex))
          : (curIdx + deltaOrIndex + synced.length) % synced.length;
        const active = synced[nextIdx];
        return {
          ...s,
          title: active.title,
          markdown: active.markdown,
          excerpt: active.excerpt,
          wordCount: active.wordCount,
          highlights: active.highlights ?? [],
          chat: {
            ...s.chat,
            prompt: active.prompt,
            contextIds: active.contextIds,
            results: synced,
            activeResultIndex: nextIdx,
          },
        };
      }),
    }));
  },

  deleteChatResult: (sourceId, resultId) => {
    const session = get().getActiveSession();
    const target = session.sources.find((s) => s.id === sourceId);
    if (!target?.chat) return;
    const currentResults = getChatResults(target);
    if (currentResults.length <= 1) return;

    pushCheckpointInternal("delete AI chat result");
    updateActiveSession((cur) => ({
      ...cur,
      sources: cur.sources.map((s) => {
        if (s.id !== sourceId || !s.chat) return s;
        const results = getChatResults(s);
        if (results.length <= 1) return s;
        const curIdx = getActiveChatResultIndex(s);
        const targetId = resultId ?? results[curIdx]?.id;
        const remaining = results.filter((entry) => entry.id !== targetId);
        if (remaining.length === 0 || remaining.length === results.length) return s;
        const nextIdx = Math.min(curIdx, remaining.length - 1);
        const active = remaining[nextIdx];
        return {
          ...s,
          title: active.title,
          markdown: active.markdown,
          excerpt: active.excerpt,
          wordCount: active.wordCount,
          highlights: active.highlights ?? [],
          chat: {
            ...s.chat,
            prompt: active.prompt,
            contextIds: active.contextIds,
            results: remaining,
            activeResultIndex: nextIdx,
          },
        };
      }),
    }));
  },

  addClippedSource: (sourceInput, pos) => {
    pushCheckpointInternal(`append "${sourceInput.title}"`);
    const curSession = get().getActiveSession();
    const newSource: EvidenceSource = {
      ...sourceInput,
      id: uid("src"),
      clippedAt: new Date().toISOString(),
    };

    const maxRight = Object.keys(curSession.cardLayouts).reduce(
      (acc, id) => {
        const abs = getAbsolutePos(
          id,
          curSession.cardLayouts,
          curSession.groups
        );
        return Math.max(acc, abs.x + abs.width);
      },
      120
    );

    const targetPos = pos || {
      x: Math.min(maxRight + 50, 1400),
      y: 80 + (curSession.sources.length % 4) * 90,
    };

    const settings = get().appSettings;
    const notePanelOpen = sourceInput.chat ? false : settings.openBrowserNoteByDefault;

    updateActiveSession((session) => {
      let nextLayouts: Record<string, CanvasCardLayout> = {
        ...session.cardLayouts,
        [newSource.id]: {
          x: targetPos.x,
          y: targetPos.y,
          width: 430,
          height: sourceInput.chat ? 180 : 410,
          color: "white",
          notePanelOpen,
          spawnedFromId: pos?.spawnedFromId,
          manuallyMoved: false,
        },
      };
      if (pos?.spawnedFromId && settings.autoStackSpawnedLinks) {
        nextLayouts = stackSpawnedSiblings(
          pos.spawnedFromId,
          nextLayouts,
          session.groups
        );
      }
      const activeArchId = get().activeArchiveId;
      return {
        ...session,
        sources: [newSource, ...session.sources],
        archives: activeArchId
          ? (session.archives || []).map((a) =>
              a.id === activeArchId && !a.memberIds.includes(newSource.id)
                ? { ...a, memberIds: [...a.memberIds, newSource.id] }
                : a
            )
          : session.archives || [],
        cardLayouts: nextLayouts,
      };
    });
    set({ selectedCanvasIds: [newSource.id] });
    return newSource;
  },

  spawnBrowserCardFromArticle: (article, parentCardId, explicitPos) => {
    const session = get().getActiveSession();
    const existing = session.sources.find((s) => s.url === article.url);
    if (existing) {
      if (parentCardId && parentCardId !== existing.id) {
        get().addEvidenceEdge(
          parentCardId,
          existing.id,
          "CITES",
          "linked"
        );
      }
      set({ selectedCanvasIds: [existing.id] });
      return existing;
    }

    let pos: { x: number; y: number; spawnedFromId?: string } | undefined =
      explicitPos ? { x: explicitPos.x, y: explicitPos.y } : undefined;
    if (!pos && parentCardId) {
      const parentRect = getAbsolutePos(
        parentCardId,
        session.cardLayouts,
        session.groups
      );
      pos = {
        x: Math.round(parentRect.x + parentRect.width + 78),
        y: Math.round(parentRect.y + 9999),
        spawnedFromId: parentCardId,
      };
    }

    const kind =
      article.source_kind === "wikipedia" ||
      article.source_kind === "arxiv" ||
      article.source_kind === "primary"
        ? article.source_kind
        : "web";

    const created = get().addClippedSource(
      {
        title: article.title,
        url: article.url,
        domain: article.domain,
        sourceKind: kind,
        excerpt: article.excerpt,
        markdown: article.markdown,
        wordCount: article.word_count,
        linkedSubgoalIds: [],
        pinnedToCanvas: true,
        outboundLinks: article.outbound_links || [],
        wikiComplete: article.wiki_complete,
      },
      pos
    );

    if (parentCardId) {
      updateActiveSession((cur) => {
        const sRect = getAbsolutePos(
          parentCardId,
          cur.cardLayouts,
          cur.groups
        );
        const tRect = getAbsolutePos(
          created.id,
          cur.cardLayouts,
          cur.groups
        );
        const best = computeShortestHandles(sRect, tRect);
        return {
          ...cur,
          edges: [
            ...cur.edges,
            {
              id: uid("edge"),
              source: parentCardId,
              target: created.id,
              sourceHandle: best.sourceHandle,
              targetHandle: best.targetHandle,
              kind: "DERIVES",
              label: "link",
            },
          ],
        };
      });
    }

    return created;
  },

  spawnStackedWebNoteFromSentences: (
    query,
    items,
    parentCardId,
    explicitPos
  ) => {
    const cleanQuery = query.trim();
    if (!cleanQuery || items.length === 0) return null;

    const toEntry = (item: SentenceMatchItem): StackedWebEntry => {
      const byline = item.author
        ? `${item.author} · ${item.source_title}`
        : item.source_title;
      return {
        id: uid("wstack"),
        query: cleanQuery,
        sentence: item.sentence,
        title: item.source_title,
        author: item.author,
        url: item.url,
        domain: item.domain,
        sourceKind: item.source_kind,
        published: item.published,
        markdown: `> "${item.sentence}"\n\n— **${byline}** ([${item.domain}](${item.url}))`,
      };
    };

    const entries = items.map(toEntry);
    const first = entries[0];
    const session = get().getActiveSession();

    let targetPos = explicitPos;
    if (!targetPos && parentCardId) {
      const parentRect = getAbsolutePos(
        parentCardId,
        session.cardLayouts,
        session.groups
      );
      targetPos = {
        x: Math.round(parentRect.x + parentRect.width + 78),
        y: Math.round(parentRect.y + 40),
      };
    }
    if (!targetPos) {
      const maxRight = Object.keys(session.cardLayouts).reduce(
        (acc, id) => {
          const abs = getAbsolutePos(
            id,
            session.cardLayouts,
            session.groups
          );
          return Math.max(acc, abs.x + abs.width);
        },
        120
      );
      targetPos = {
        x: Math.min(maxRight + 50, 1400),
        y: 110 + (session.sources.length % 4) * 90,
      };
    }

    pushCheckpointInternal(`create stacked web note "${cleanQuery}"`);

    const totalWords = entries.reduce(
      (sum, e) => sum + e.sentence.split(/\s+/).filter(Boolean).length,
      0
    );

    const newSource: EvidenceSource = {
      id: uid("src-stack"),
      title: `“${cleanQuery}” in sentences`,
      url: first.url,
      domain: first.domain,
      sourceKind: "web",
      excerpt: first.sentence,
      markdown: first.markdown,
      wordCount: totalWords,
      clippedAt: new Date().toISOString(),
      linkedSubgoalIds: [],
      pinnedToCanvas: true,
      outboundLinks: [],
      stackEntries: entries,
      activeStackIndex: 0,
      stackQuery: cleanQuery,
    };

    const settings = get().appSettings;
    updateActiveSession((cur) => {
      const nextLayouts: Record<string, CanvasCardLayout> = {
        ...cur.cardLayouts,
        [newSource.id]: {
          x: targetPos!.x,
          y: targetPos!.y,
          width: 390,
          height: 300,
          color: "white",
          notePanelOpen: settings.openBrowserNoteByDefault,
          spawnedFromId: parentCardId,
          manuallyMoved: false,
        },
      };

      let nextEdges = cur.edges;
      if (parentCardId) {
        const sRect = getAbsolutePos(
          parentCardId,
          nextLayouts,
          cur.groups
        );
        const tRect = getAbsolutePos(
          newSource.id,
          nextLayouts,
          cur.groups
        );
        const best = computeShortestHandles(sRect, tRect);
        nextEdges = [
          ...cur.edges,
          {
            id: uid("edge"),
            source: parentCardId,
            target: newSource.id,
            sourceHandle: best.sourceHandle,
            targetHandle: best.targetHandle,
            kind: "CITES",
            label: "in sentences",
          },
        ];
      }

      const activeArchId = get().activeArchiveId;
      return {
        ...cur,
        sources: [newSource, ...cur.sources],
        archives: activeArchId
          ? (cur.archives || []).map((a) =>
              a.id === activeArchId && !a.memberIds.includes(newSource.id)
                ? { ...a, memberIds: [...a.memberIds, newSource.id] }
                : a
            )
          : cur.archives || [],
        cardLayouts: nextLayouts,
        edges: nextEdges,
      };
    });

    set({ selectedCanvasIds: [newSource.id] });
    return newSource;
  },

  appendSentencesToStackedWebNote: (sourceId, items) => {
    if (items.length === 0) return 0;
    const session = get().getActiveSession();
    const target = session.sources.find((s) => s.id === sourceId);
    if (!target) return 0;

    const existing = target.stackEntries || [];
    const existingSet = new Set(
      existing.map((e) => e.sentence.toLowerCase().trim())
    );

    const query = target.stackQuery || items[0].query || target.title;
    const fresh: StackedWebEntry[] = [];
    for (const item of items) {
      const key = item.sentence.toLowerCase().trim();
      if (existingSet.has(key)) continue;
      existingSet.add(key);
      const byline = item.author
        ? `${item.author} · ${item.source_title}`
        : item.source_title;
      fresh.push({
        id: uid("wstack"),
        query,
        sentence: item.sentence,
        title: item.source_title,
        author: item.author,
        url: item.url,
        domain: item.domain,
        sourceKind: item.source_kind,
        published: item.published,
        markdown: `> "${item.sentence}"\n\n— **${byline}** ([${item.domain}](${item.url}))`,
      });
    }
    if (fresh.length === 0) return 0;

    pushCheckpointInternal("add sentences to stacked web note");
    const merged = [...existing, ...fresh];
    const newActiveIdx = existing.length;
    const active = merged[newActiveIdx] || merged[0];

    updateActiveSession((cur) => ({
      ...cur,
      sources: cur.sources.map((s) =>
        s.id === sourceId
          ? {
              ...s,
              stackEntries: merged,
              activeStackIndex: newActiveIdx,
              url: active.url,
              domain: active.domain,
              excerpt: active.sentence,
              markdown: active.markdown,
              wordCount: merged.reduce(
                (sum, e) =>
                  sum + e.sentence.split(/\s+/).filter(Boolean).length,
                0
              ),
            }
          : s
      ),
    }));

    set({ selectedCanvasIds: [sourceId] });
    return fresh.length;
  },

  cycleStackedWebNote: (sourceId, deltaOrIndex, absolute = false) => {
    updateActiveSession((cur) => ({
      ...cur,
      sources: cur.sources.map((s) => {
        if (s.id !== sourceId || !s.stackEntries || s.stackEntries.length <= 1) {
          return s;
        }
        const len = s.stackEntries.length;
        const curIdx = s.activeStackIndex ?? 0;
        const nextIdx = absolute
          ? Math.max(0, Math.min(len - 1, deltaOrIndex))
          : (curIdx + deltaOrIndex + len) % len;
        const active = s.stackEntries[nextIdx];
        return {
          ...s,
          activeStackIndex: nextIdx,
          url: active.url,
          domain: active.domain,
          excerpt: active.sentence,
          markdown: active.markdown,
        };
      }),
    }));
  },

  removeStackedWebEntry: (sourceId, entryId) => {
    const session = get().getActiveSession();
    const target = session.sources.find((s) => s.id === sourceId);
    if (!target?.stackEntries || target.stackEntries.length <= 1) return;

    pushCheckpointInternal("remove sentence from web stack");
    updateActiveSession((cur) => ({
      ...cur,
      sources: cur.sources.map((s) => {
        if (s.id !== sourceId || !s.stackEntries) return s;
        const remaining = s.stackEntries.filter((e) => e.id !== entryId);
        if (remaining.length === 0) return s;
        const nextIdx = Math.min(
          s.activeStackIndex ?? 0,
          remaining.length - 1
        );
        const active = remaining[nextIdx];
        return {
          ...s,
          stackEntries: remaining,
          activeStackIndex: nextIdx,
          url: active.url,
          domain: active.domain,
          excerpt: active.sentence,
          markdown: active.markdown,
        };
      }),
    }));
  },

  updateSourceNote: (sourceId, userNote) =>
    updateActiveSession((session) => ({
      ...session,
      sources: session.sources.map((s) =>
        s.id === sourceId ? { ...s, userNote } : s
      ),
    })),

  toggleSourceNotePanel: (sourceId) => {
    pushCheckpointInternal("toggle browser side note");
    updateActiveSession((session) => {
      const cur = session.cardLayouts[sourceId] || {
        x: 100,
        y: 100,
        width: 430,
        height: 410,
        color: "white" as CardColor,
      };
      const opening = !cur.notePanelOpen;
      return {
        ...session,
        cardLayouts: {
          ...session.cardLayouts,
          [sourceId]: {
            ...cur,
            notePanelOpen: opening,
            collapsed: opening ? false : cur.collapsed,
          },
        },
      };
    });
    set({ selectedCanvasIds: [sourceId] });
  },

  promoteSourceNoteToCard: (sourceId) => {
    const session = get().getActiveSession();
    const src = session.sources.find((s) => s.id === sourceId);
    if (!src) return null;
    const text = (src.userNote || "").trim() || src.excerpt;
    return get().extractQuoteToNote(sourceId, text);
  },

  addSourceHighlight: (sourceId, text, color = "yellow", occurrence, requestedEntryId, recordHistory = true) => {
    const clean = text.replace(/\s+/g, " ").trim().slice(0, 600);
    if (clean.length < 3) return null;
    const session = get().getActiveSession();
    const src = session.sources.find((s) => s.id === sourceId);
    if (!src) return null;

    const stackEntryId = requestedEntryId ?? src.stackEntries?.[src.activeStackIndex ?? 0]?.id;
    const fullArticle = src.sectionView ? Boolean(src.sectionView.showFull) : undefined;
    const existing = (src.highlights || []).find(
      h => h.text.toLowerCase() === clean.toLowerCase() && (h.occurrence ?? 0) === (occurrence ?? 0) &&
        h.stackEntryId === stackEntryId && (h.fullArticle ?? false) === (fullArticle ?? false)
    );
    if (existing) {
      if (existing.color !== color) {
        if (recordHistory) pushCheckpointInternal("recolor highlight");
        updateActiveSession((cur) => ({
          ...cur,
          sources: cur.sources.map((s) => {
            if (s.id !== sourceId) return s;
            const nextHighlights = (s.highlights || []).map((h) =>
              h.id === existing.id ? { ...h, color } : h
            );
            if (!s.chat?.results?.length) {
              return { ...s, highlights: nextHighlights };
            }
            const activeIdx = getActiveChatResultIndex(s);
            return {
              ...s,
              highlights: nextHighlights,
              chat: {
                ...s.chat,
                results: s.chat.results.map((entry, idx) =>
                  idx === activeIdx ? { ...entry, highlights: nextHighlights } : entry
                ),
              },
            };
          }),
        }));
      }
      return { ...existing, color };
    }

    if (recordHistory) pushCheckpointInternal("highlight text");
    const created: SourceHighlight = {
      id: uid("hl"),
      text: clean,
      occurrence,
      stackEntryId,
      fullArticle,
      color,
      createdAt: new Date().toISOString(),
    };
    updateActiveSession((cur) => ({
      ...cur,
      sources: cur.sources.map((s) => {
        if (s.id !== sourceId) return s;
        const nextHighlights = [...(s.highlights || []), created];
        if (!s.chat?.results?.length) {
          return { ...s, highlights: nextHighlights };
        }
        const activeIdx = getActiveChatResultIndex(s);
        return {
          ...s,
          highlights: nextHighlights,
          chat: {
            ...s.chat,
            results: s.chat.results.map((entry, idx) =>
              idx === activeIdx ? { ...entry, highlights: nextHighlights } : entry
            ),
          },
        };
      }),
    }));
    return created;
  },

  removeSourceHighlight: (sourceId, highlightId) => {
    pushCheckpointInternal("remove highlight");
    updateActiveSession((cur) => ({
      ...cur,
      sources: cur.sources.map((s) => {
        if (s.id !== sourceId) return s;
        const nextHighlights = (s.highlights || []).filter(
          (h) => h.id !== highlightId
        );
        if (!s.chat?.results?.length) {
          return { ...s, highlights: nextHighlights };
        }
        const activeIdx = getActiveChatResultIndex(s);
        return {
          ...s,
          highlights: nextHighlights,
          chat: {
            ...s.chat,
            results: s.chat.results.map((entry, idx) =>
              idx === activeIdx ? { ...entry, highlights: nextHighlights } : entry
            ),
          },
        };
      }),
    }));
  },

  removeSource: (sourceId) => {
    pushCheckpointInternal("remove browser card");
    updateActiveSession((session) => {
      const nextLayouts = { ...session.cardLayouts };
      delete nextLayouts[sourceId];
      return {
        ...session,
        sources: session.sources.filter((s) => s.id !== sourceId),
        cardLayouts: nextLayouts,
        edges: session.edges.filter(
          (e) => e.source !== sourceId && e.target !== sourceId
        ),
      };
    });
    const cur = get();
    const sel = cur.selectedItem;
    set({
      selectedItem: sel?.type === "source" && sel.id === sourceId ? null : sel,
      selectedCanvasIds: cur.selectedCanvasIds.filter((id) => id !== sourceId),
      connectFromCardId:
        cur.connectFromCardId === sourceId ? null : cur.connectFromCardId,
    });
  },

  linkSourceToSubgoal: (sourceId, subgoalId) =>
    updateActiveSession((session) => ({
      ...session,
      sources: session.sources.map((s) =>
        s.id === sourceId
          ? {
              ...s,
              linkedSubgoalIds: s.linkedSubgoalIds.includes(subgoalId)
                ? s.linkedSubgoalIds
                : [...s.linkedSubgoalIds, subgoalId],
            }
          : s
      ),
    })),

  cloneSource: (sourceId, opts) => {
    const state = get();
    const activeCaseId = state.activeCaseId;
    const activeSession = state.getActiveSession();
    const original = activeSession.sources.find((s) => s.id === sourceId);
    if (!original) return null;

    const destCaseId = opts?.targetCaseId ?? activeCaseId;
    const destCaseDef = state.cases.find((c) => c.id === destCaseId);
    if (!destCaseDef) return null;

    const sameCase = destCaseId === activeCaseId;
    const destArchiveId =
      opts?.targetArchiveId !== undefined
        ? opts.targetArchiveId
        : sameCase
          ? state.activeArchiveId
          : null;

    const origOwnerArchive =
      (activeSession.archives || []).find((a) => a.memberIds.includes(sourceId))?.id ?? null;
    const sameScope = sameCase && destArchiveId === origOwnerArchive;

    const cloned: EvidenceSource = {
      ...JSON.parse(JSON.stringify(original)),
      id: uid("src"),
      title:
        opts?.title ||
        (sameScope ? `${original.title} (Copy)` : original.title),
      clippedAt: new Date().toISOString(),
    };

    const origLayout = activeSession.cardLayouts[sourceId];
    const origAbs = origLayout
      ? getAbsolutePos(sourceId, activeSession.cardLayouts, activeSession.groups)
      : { x: 160, y: 140, width: 420, height: 390 };

    if (sameCase) {
      pushCheckpointInternal(`clone "${original.title}"`);
      updateActiveSession((session) => {
        const count = session.sources.length;
        const x =
          opts?.x ??
          (sameScope ? Math.round(origAbs.x + 54) : 120 + (count % 4) * 56);
        const y =
          opts?.y ??
          (sameScope ? Math.round(origAbs.y + 54) : 120 + (count % 4) * 44);
        const nextArchives = destArchiveId
          ? (session.archives || []).map((a) =>
              a.id === destArchiveId && !a.memberIds.includes(cloned.id)
                ? { ...a, memberIds: [...a.memberIds, cloned.id] }
                : a
            )
          : session.archives || [];

        return {
          ...session,
          sources: [cloned, ...session.sources],
          archives: nextArchives,
          cardLayouts: {
            ...session.cardLayouts,
            [cloned.id]: {
              x,
              y,
              width: origLayout?.width ?? 420,
              height: origLayout?.height ?? 390,
              color: origLayout?.color ?? "white",
              manuallyMoved: true,
            },
          },
        };
      });
      return cloned;
    }

    // Clone into another vault folder (case)
    const dstSession =
      state.sessions[destCaseId] || createInitialSession(destCaseDef);
    const count = dstSession.sources.length;
    const x = opts?.x ?? 120 + (count % 4) * 56;
    const y = opts?.y ?? 120 + (count % 4) * 44;
    const nextDstArchives = destArchiveId
      ? (dstSession.archives || []).map((a) =>
          a.id === destArchiveId && !a.memberIds.includes(cloned.id)
            ? { ...a, memberIds: [...a.memberIds, cloned.id] }
            : a
        )
      : dstSession.archives || [];

    set({
      sessions: {
        ...state.sessions,
        [destCaseId]: {
          ...dstSession,
          sources: [cloned, ...dstSession.sources],
          archives: nextDstArchives,
          cardLayouts: {
            ...dstSession.cardLayouts,
            [cloned.id]: {
              x,
              y,
              width: origLayout?.width ?? 420,
              height: origLayout?.height ?? 390,
              color: origLayout?.color ?? "white",
              manuallyMoved: true,
            },
          },
          lastUpdated: new Date().toISOString(),
        },
      },
    });
    triggerVaultSync();
    return cloned;
  },
  };
};
