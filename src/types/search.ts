import type { ArticleLink } from "./nodes";
import type { SentenceSourceKind } from "./settings";

export interface SearchResultItem {
  id: string;
  title: string;
  url: string;
  snippet: string;
  source_kind:
    | "wikipedia"
    | "arxiv"
    | "openalex"
    | "semantic_scholar"
    | "books"
    | "literature"
    | "web"
    | string;
  domain: string;
  authors: string | null;
  published: string | null;
  pdf_url?: string | null;
  citation_count?: number | null;
  doi?: string | null;
  venue?: string | null;
  open_access?: boolean;
  tldr?: string | null;
  openalex_id?: string | null;
}

export interface PaperCitationsResponse {
  paper_title: string;
  paper_url: string;
  doi: string | null;
  openalex_id: string | null;
  citation_count: number | null;
  references: SearchResultItem[];
  citations: SearchResultItem[];
}

export interface SentenceMatchItem {
  id: string;
  query: string;
  sentence: string;
  source_title: string;
  author: string | null;
  source_kind: SentenceSourceKind | string;
  domain: string;
  url: string;
  published: string | null;
}

export interface ClippedArticle {
  title: string;
  url: string;
  domain: string;
  source_kind: string;
  excerpt: string;
  markdown: string;
  word_count: number;
  fetched_at: string;
  outbound_links?: ArticleLink[];
  wiki_complete?: boolean;
}

export interface LinkPreviewData {
  url: string;
  domain: string;
  title: string;
  description: string | null;
  extract: string;
  thumbnail: string | null;
  source_kind: "wikipedia" | "discussion" | "web" | string;
}
