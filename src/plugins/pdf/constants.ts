import type {
  HighlightColor,
  PdfHighlight,
  PdfHighlightRect,
  PdfNodeModel,
  PdfPageGap,
  PdfReadingTint,
  PdfViewSettings,
} from "@/types/investigation";

export const DEFAULT_PDF_VIEW_SETTINGS: PdfViewSettings = {
  scrollMode: "paginated",
  fitMode: "fit-width",
  pageGap: "normal",
  readingTint: "paper",
  showHighlights: true,
  showPageNumbers: true,
  rememberScrollPosition: true,
};

export const HIGHLIGHT_SWATCHES: {
  color: HighlightColor;
  label: string;
  bg: string;
  overlay: string;
}[] = [
  {
    color: "yellow",
    label: "Yellow",
    bg: "bg-amber-300 border-amber-400",
    overlay: "bg-amber-300/45",
  },
  {
    color: "green",
    label: "Green",
    bg: "bg-emerald-300 border-emerald-400",
    overlay: "bg-emerald-300/45",
  },
  {
    color: "blue",
    label: "Blue",
    bg: "bg-sky-300 border-sky-400",
    overlay: "bg-sky-300/45",
  },
  {
    color: "rose",
    label: "Rose",
    bg: "bg-rose-300 border-rose-400",
    overlay: "bg-rose-300/45",
  },
];

export const OVERLAY_BY_COLOR: Record<HighlightColor, string> = {
  yellow: "bg-amber-300/45 hover:bg-amber-300/65",
  green: "bg-emerald-300/45 hover:bg-emerald-300/65",
  blue: "bg-sky-300/45 hover:bg-sky-300/65",
  rose: "bg-rose-300/45 hover:bg-rose-300/65",
};

export const TINT_CANVAS_CLASS: Record<PdfReadingTint, string> = {
  paper: "",
  sepia: "[filter:sepia(0.32)_brightness(0.97)_contrast(0.98)]",
  night: "[filter:invert(0.88)_hue-rotate(180deg)_contrast(0.95)]",
};

export const TINT_BG_CLASS: Record<PdfReadingTint, string> = {
  paper: "bg-zinc-100/80",
  sepia: "bg-[#ede4d3]",
  night: "bg-zinc-900",
};

export const PAGE_GAP_CLASS: Record<PdfPageGap, string> = {
  compact: "gap-2",
  normal: "gap-4",
  spacious: "gap-7",
};

export interface TextSpanItem {
  id: string;
  str: string;
  left: number;
  top: number;
  fontSize: number;
  width: number;
  angle: number;
}

export interface PendingSelection {
  page: number;
  text: string;
  rects: PdfHighlightRect[];
}

export interface PdfDocumentViewerProps {
  pdf: PdfNodeModel;
  vaultPath: string | null;
  compact?: boolean;
  onUpdatePdf: (
    pdfId: string,
    patch: Partial<
      Pick<
        PdfNodeModel,
        | "title"
        | "src"
        | "fileName"
        | "pageCount"
        | "currentPage"
        | "zoom"
        | "extractedText"
        | "viewSettings"
        | "pageRange"
        | "showFullDocument"
      >
    >
  ) => void;
  onAddHighlight: (
    pdfId: string,
    hl: Omit<PdfHighlight, "id" | "createdAt">
  ) => PdfHighlight | null;
  onRemoveHighlight: (pdfId: string, highlightId: string) => void;
  onExtractQuote: (pdfId: string, page: number, text: string, anchor?: { highlightId?: string; rects?: PdfHighlight["rects"] }) => void;
  onExtractImage: (
    pdfId: string,
    page: number,
    title: string,
    src: string,
    dims?: { naturalWidth?: number; naturalHeight?: number }
  ) => void;
  onOpenInspector?: (pdfId: string) => void;
}

