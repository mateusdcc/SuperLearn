import { getCardOwnerArchiveId } from "@/lib/archiveUtils";
import { getSplitInput, effectiveRule, selectPartKey, MAX_SPLIT_PARTS, SPLIT_HEIGHT, SPLIT_WIDTH } from "./splitRules";
import type { FunctionsSlice, StoreSliceCreator } from "@/kernel/store/types";
import type { ArchiveNodeModel, CanvasCardLayout, EvidenceSource, FieldNote, FunctionNodeModel, PdfNodeModel } from "@/types/investigation";
import { getPdfBounds } from "@/lib/sourceViews";
import { uid } from "@/lib/utils";

export const createFunctionsSlice: StoreSliceCreator<FunctionsSlice> = (set, get, { pushCheckpointInternal, updateActiveSession }) => ({
  createSplitFunction: (pos, kind = "split") => {
    const fn: FunctionNodeModel = { id: uid("fn"), kind, rule: "chapters", chunkSize: kind === "select" ? "1" : "5", customRanges: "" };
    pushCheckpointInternal(`create ${kind} meta node`);
    updateActiveSession((session) => ({
      ...session, functions: [...(session.functions || []), fn],
      archives: session.archives.map((archive) => archive.id === get().activeArchiveId
        ? { ...archive, memberIds: [...archive.memberIds, fn.id] } : archive),
      cardLayouts: { ...session.cardLayouts, [fn.id]: { ...pos, width: SPLIT_WIDTH, height: SPLIT_HEIGHT, color: "white", manuallyMoved: true } },
    }));
    set({ selectedCanvasIds: [fn.id] });
    return fn;
  },

  updateSplitFunction: (id, patch) => updateActiveSession((session) => ({
    ...session, functions: (session.functions || []).map((fn) => fn.id === id ? { ...fn, ...patch, selectedPartKey: patch.rule !== undefined || patch.chunkSize !== undefined || patch.customRanges !== undefined ? undefined : patch.selectedPartKey ?? fn.selectedPartKey } : fn),
  })),

  runSplitFunction: (id, input, parts) => {
    const state = get();
    const session = state.getActiveSession();
    const fn = session.functions?.find((item) => item.id === id);
    const current = getSplitInput(session, state.sessions, id).input;
    // Fail closed if the input or preview changed since the user reviewed it.
    if (!fn || !current || current.node !== input.node || current.caseId !== input.caseId ||
        current.inputId !== input.inputId || current.kind !== input.kind || (fn.kind === "select" ? parts.length !== 1 : parts.length < 2 || parts.length > MAX_SPLIT_PARTS) ||
        parts.some((part) => part.kind !== input.kind)) return null;
    if (current.kind === "source" && input.kind === "source" && current.markdown !== input.markdown) return null;
    if (fn.kind === "select" && fn.selectedPartKey && fn.selectedPartKey !== selectPartKey(current, effectiveRule(fn, current), parts[0])) return null;
    if (input.kind === "pdf") {
      const bounds = getPdfBounds(input.node, Math.max(input.node.pageCount, ...parts.flatMap((part) => part.kind === "pdf" ? [part.range.end] : [])));
      if (parts.some((part) => part.kind !== "pdf" || !Number.isInteger(part.range.start) || !Number.isInteger(part.range.end) ||
        part.range.start < bounds.start || part.range.end > bounds.end || part.range.start > part.range.end)) return null;
    }
    const now = new Date().toISOString();
    const totalPages = input.kind === "pdf" ? Math.max(input.node.pageCount, ...parts.flatMap((part) => part.kind === "pdf" ? [part.range.end] : [])) : 0;
    const pdfs: PdfNodeModel[] = [];
    const sources: EvidenceSource[] = [];
    const notes: FieldNote[] = [];
    const memberIds: string[] = [];
    const selecting = fn.kind === "select";
    const makeId = (prefix: string) => selecting ? id : uid(prefix);
    for (const part of parts) {
      if (input.kind === "pdf" && part.kind === "pdf") {
        const source = input.node;
        const pdf: PdfNodeModel = {
          ...source, id: makeId("pdf"), title: part.title, pageRange: part.range,
          pageCount: totalPages, currentPage: part.range.start,
          userNote: "",
          showFullDocument: false, extractedText: undefined,
          highlights: source.highlights.filter(({ page }) => page >= part.range.start && page <= part.range.end),
          viewSettings: source.viewSettings && { ...source.viewSettings, lastScrollRatio: undefined }, createdAt: now,
        };
        pdfs.push(pdf); memberIds.push(pdf.id);
      } else if (input.kind === "source" && part.kind === "source") {
        const source = input.node;
        const copy: EvidenceSource = {
          ...source, id: makeId("src"), title: part.title, markdown: part.markdown,
          excerpt: part.markdown.slice(0, 260), wordCount: part.markdown.trim().split(/\s+/).length,
          chat: undefined, aiDescription: undefined, userNote: undefined, stackEntries: undefined, activeStackIndex: undefined, stackQuery: undefined,
          sectionView: input.caseId === session.caseId ? { originalId: source.id } : undefined,
          highlights: source.highlights?.filter(({ text }) => part.markdown.includes(text)),
          outboundLinks: source.outboundLinks?.filter(({ url }) => part.markdown.includes(url)),
          clippedAt: now, pinnedToCanvas: true,
        };
        sources.push(copy); memberIds.push(copy.id);
      } else if (input.kind === "note" && part.kind === "note") {
        const note: FieldNote = { ...input.node, id: makeId("note"), title: part.title, html: part.html,
          plainText: part.plainText, pinnedToCanvas: true, aggregators: undefined, subgoalAggregator: undefined, linkedSubgoalId: undefined, updatedAt: now };
        notes.push(note); memberIds.push(note.id);
      }
    }
    if (memberIds.length !== parts.length) return null;
    // Select replaces the meta node with one ordinary card, keeping all existing edges and scope.
    if (selecting) {
      const output = pdfs[0] || sources[0] || notes[0];
      pushCheckpointInternal("run Select meta node");
      updateActiveSession(cur => {
        const layout = cur.cardLayouts[id] || { x: 120, y: 120, width: SPLIT_WIDTH, height: SPLIT_HEIGHT, color: "white" as const };
        const sourceLayout = state.sessions[input.caseId]?.cardLayouts[input.node.id];
        const cardLayouts = { ...cur.cardLayouts, [id]: {
          ...layout, width: Math.max(300, sourceLayout?.width || layout.width),
          height: Math.max(220, sourceLayout?.height || layout.height),
          color: sourceLayout?.color || layout.color, collapsed: false, viewMode: "reader" as const,
        } };
        return { ...cur, functions: (cur.functions || []).filter(item => item.id !== id),
          pdfs: [...cur.pdfs, ...pdfs], sources: [...cur.sources, ...sources], notes: [...cur.notes, ...notes], cardLayouts };
      });
      set({ selectedCanvasIds: [id], selectedItem: null });
      return output;
    }
    // Keep the same graph identity so the input/output connections and parent scope survive replacement.
    const stack: ArchiveNodeModel = {
      id, title: `${input.node.title} · Split`, html: "", plainText: "", outputs: [],
      showInheritedOutputs: false, memberIds, parentArchiveId: getCardOwnerArchiveId(id, session.archives),
      stack: { activeMemberId: memberIds[0] }, createdAt: now, updatedAt: now,
    };
    pushCheckpointInternal("run Split function");
    updateActiveSession((cur) => {
      const original = cur.cardLayouts[id] || { x: 120, y: 120, width: SPLIT_WIDTH, height: SPLIT_HEIGHT, color: "white" as const };
      const sourceLayout = state.sessions[input.caseId]?.cardLayouts[input.node.id];
      const width = Math.min(640, Math.max(480, sourceLayout?.width || 0));
      const height = Math.min(680, Math.max(440, (sourceLayout?.height || 0) + 100));
      const cardLayouts: Record<string, CanvasCardLayout> = {
        ...cur.cardLayouts, [id]: { ...original, width, height, color: "white", collapsed: false },
      };
      memberIds.forEach((memberId, index) => {
        cardLayouts[memberId] = {
          x: 32 + (index % 3) * (width + 35), y: 40 + Math.floor(index / 3) * (height + 35),
          width: width - 32, height: height - 105, color: sourceLayout?.color || "white", viewMode: "reader",
        };
      });
      return { ...cur, functions: (cur.functions || []).filter((item) => item.id !== id),
        pdfs: [...cur.pdfs, ...pdfs], sources: [...cur.sources, ...sources], notes: [...cur.notes, ...notes],
        archives: [...cur.archives, stack], cardLayouts };
    });
    set({ selectedCanvasIds: [id], selectedItem: null });
    return stack;
  },
});
