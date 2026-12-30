import type { HighlightColor } from "./nodes";

export type PassageKind = "note" | "archive" | "source" | "pdf";

export interface PassageReference {
  kind: PassageKind;
  cardId: string;
  anchorId: string;
  type: "block" | "highlight" | "page";
  page?: number;
  offset?: number;
  length?: number;
  resultId?: string;
  quote?: string;
}

export interface HighlightViewFilters {
  query: string;
  kind: PassageKind | "all";
  color: HighlightColor | "all";
  caseId: string;
  sourceId?: string;
  sort: "recent" | "source";
}

export interface SavedHighlightView {
  id: string;
  name: string;
  filters: HighlightViewFilters;
}
