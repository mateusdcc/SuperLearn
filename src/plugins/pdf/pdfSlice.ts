import { passageReferenceHtml } from "@/plugins/passages/passageModel";
import { escapeHtml, uid } from "@/lib/utils";
import type {
  CanvasCardLayout,
  EvidenceEdge,
  FieldNote,
  PdfHighlight,
  PdfNodeModel,
} from "@/types/investigation";
import {
  getAbsolutePos,
  optimizeEdgesForShortestPaths,
  stackSpawnedSiblings,
} from "@/kernel/store/sessionHelpers";
import type { PdfSlice, StoreSliceCreator } from "@/kernel/store/types";

export const createPdfSlice: StoreSliceCreator<PdfSlice> = (
  set,
  get,
  { pushCheckpointInternal, triggerVaultSync, updateActiveSession }
) => {
  return {
  createPdfNode: (opts) => {
    pushCheckpointInternal("add PDF");
    const session = get().getActiveSession();
    const num = (session.pdfs || []).length + 1;
    const pdf: PdfNodeModel = {
      id: uid("pdf"),
      title: opts?.title?.trim() || `PDF Document ${num}`,
      src: opts?.src || "",
      fileName: opts?.fileName || "",
      pageCount: opts?.pageCount || 0,
      currentPage: 1,
      zoom: 1,
      highlights: [],
      userNote: "",
      extractedText: opts?.extractedText || "",
      createdAt: new Date().toISOString(),
    };
    const baseX = opts?.x ?? 200 + ((session.pdfs || []).length % 4) * 56;
    const baseY = opts?.y ?? 140 + ((session.pdfs || []).length % 4) * 48;

    updateActiveSession((cur) => {
      const activeArchId = get().activeArchiveId;
      return {
        ...cur,
        pdfs: [pdf, ...(cur.pdfs || [])],
        archives: activeArchId
          ? (cur.archives || []).map((a) =>
              a.id === activeArchId && !a.memberIds.includes(pdf.id)
                ? { ...a, memberIds: [...a.memberIds, pdf.id] }
                : a
            )
          : cur.archives || [],
        cardLayouts: {
          ...cur.cardLayouts,
          [pdf.id]: {
            x: baseX,
            y: baseY,
            width: 460,
            height: 580,
            color: "white",
            manuallyMoved: false,
          },
        },
      };
    });
    set({ selectedCanvasIds: [pdf.id] });
    return pdf;
  },

  updatePdfNode: (pdfId, patch) =>
    updateActiveSession((session) => ({
      ...session,
      pdfs: (session.pdfs || []).map((p) =>
        p.id === pdfId ? { ...p, ...patch } : p
      ),
    })),

  deletePdfNode: (pdfId) => {
    pushCheckpointInternal("delete PDF");
    updateActiveSession((session) => {
      const nextLayouts = { ...session.cardLayouts };
      delete nextLayouts[pdfId];
      return {
        ...session,
        pdfs: (session.pdfs || []).filter((p) => p.id !== pdfId),
        archives: (session.archives || []).map((a) => ({
          ...a,
          memberIds: a.memberIds.filter((mid) => mid !== pdfId),
        })),
        cardLayouts: nextLayouts,
        edges: session.edges.filter(
          (e) => e.source !== pdfId && e.target !== pdfId
        ),
      };
    });
    const sel = get().selectedItem;
    if (sel?.type === "pdf" && sel.id === pdfId) {
      set({ selectedItem: null });
    }
  },

  addPdfHighlight: (pdfId, highlight) => {
    const clean = highlight.text.trim();
    if (!clean) return null;
    pushCheckpointInternal("highlight PDF text");
    const created: PdfHighlight = {
      id: uid("pdfhl"),
      page: highlight.page,
      text: clean,
      color: highlight.color,
      rects: highlight.rects || [],
      note: highlight.note,
      createdAt: new Date().toISOString(),
    };
    updateActiveSession((session) => ({
      ...session,
      pdfs: (session.pdfs || []).map((p) =>
        p.id === pdfId
          ? { ...p, highlights: [...(p.highlights || []), created] }
          : p
      ),
    }));
    return created;
  },

  removePdfHighlight: (pdfId, highlightId) => {
    pushCheckpointInternal("remove PDF highlight");
    updateActiveSession((session) => ({
      ...session,
      pdfs: (session.pdfs || []).map((p) =>
        p.id === pdfId
          ? {
              ...p,
              highlights: (p.highlights || []).filter(
                (h) => h.id !== highlightId
              ),
            }
          : p
      ),
    }));
  },

  extractPdfQuoteToNote: (pdfId, page, text, anchor) => {
    const clean = text.trim();
    if (!clean) return null;
    const session = get().getActiveSession();
    const pdf = (session.pdfs || []).find((p) => p.id === pdfId);
    if (!pdf) return null;

    pushCheckpointInternal(`extract quote from "${pdf.title}"`);
    const pdfAbs = getAbsolutePos(pdfId, session.cardLayouts, session.groups);
    const noteId = uid("note");
    const defaultColor = get().appSettings.defaultNoteColor || "sage";
    const safeQuote = escapeHtml(clean);
    const existing = pdf.highlights.find(h => h.id === anchor?.highlightId);
    const highlight: PdfHighlight | undefined = existing || (anchor?.rects?.length ? {
      id: uid("pdfhl"), page, text: clean, color: "yellow", rects: anchor.rects, createdAt: new Date().toISOString(),
    } : undefined);
    const reference = { kind: "pdf" as const, cardId: pdf.id, type: highlight ? "highlight" as const : "page" as const,
      anchorId: highlight?.id || `page-${page}-${anchor?.offset ?? 0}`, page, quote: clean, offset: anchor?.offset, length: anchor?.length };
    const citation = `<p data-passage-block="${uid("block")}">${passageReferenceHtml(reference)}</p>`;
    const html = `<blockquote><p>${safeQuote}</p></blockquote><p><em>Source: ${escapeHtml(pdf.title)} (p. ${page})</em></p>${citation}<p></p>`;
    const note: FieldNote = {
      id: noteId,
      title: `${pdf.title} · p.${page}`,
      html,
      plainText: `${clean}\nSource: ${pdf.title} (p. ${page})`,
      tags: ["pdf-excerpt"],
      color: defaultColor,
      citedSourceIds: [],
      pinnedToCanvas: true,
      updatedAt: new Date().toISOString(),
    };
    const noteX = Math.round(pdfAbs.x + pdfAbs.width + 64);
    const existingCount = session.edges.filter(
      (e) => e.source === pdfId
    ).length;
    const noteY = Math.round(pdfAbs.y + existingCount * 42);

    updateActiveSession((cur) => {
      const activeArchId = get().activeArchiveId;
      return {
        ...cur,
        notes: [note, ...cur.notes],
        pdfs: highlight && !existing ? cur.pdfs.map(p => p.id === pdfId ? { ...p, highlights: [...p.highlights, highlight] } : p) : cur.pdfs,
        archives: activeArchId
          ? (cur.archives || []).map((a) =>
              a.id === activeArchId && !a.memberIds.includes(note.id)
                ? { ...a, memberIds: [...a.memberIds, note.id] }
                : a
            )
          : cur.archives || [],
        cardLayouts: {
          ...cur.cardLayouts,
          [note.id]: {
            x: noteX,
            y: noteY,
            width: 340,
            height: 240,
            color: defaultColor,
            spawnedFromId: pdfId,
            manuallyMoved: false,
          },
        },
        edges: [
          ...cur.edges,
          {
            id: uid("edge"),
            source: pdfId,
            target: note.id,
            sourceHandle: "right",
            targetHandle: "left",
            kind: "CITES",
            label: `quote p.${page}`,
          },
        ],
      };
    });
    set({
      selectedCanvasIds: [note.id],
      selectedItem: { type: "note", id: note.id },
    });
    return note;
  },
  };
};
