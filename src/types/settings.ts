import type { AiOrganizeMode } from "./ai";
import type { CardColor } from "./graph";

export type WorkspaceMode = "canvas" | "flashcards";
export type OmnibarSearchTab =
  | "wikipedia"
  | "sentences"
  | "pdfs"
  | "arxiv"
  | "literature"
  | "web"
  | "all";
export type SentenceSourceKind =
  | "discussion"
  | "community"
  | "wikipedia"
  | "corpus";

export type CanvasCursorMode = "pan" | "select";
export type CanvasGridVariant = "dots" | "lines" | "cross" | "none";
export type EditorFontFamily = "sans" | "serif" | "mono";

export type HotkeyActionId =
  | "omnibar"
  | "newNote"
  | "newGoal"
  | "newFlashcard"
  | "groupCards"
  | "extractQuote"
  | "cycleColor"
  | "toggleCollapse"
  | "linkMode"
  | "fitBoard"
  | "zoomCard"
  | "forceLayout"
  | "toggleSubgoals"
  | "toggleCursor";

export interface ChatSettings {
  systemPrompt: string;
  contextCharacters: number;
  pdfPages: number;
  maxOutputTokens: number;
  temperature: number;
  /** @deprecated Migrated to shared CliSettings.endpoint */
  endpoint?: string;
  /** @deprecated Migrated to shared CliSettings.modelOverride */
  model?: string;
  /** @deprecated Migrated to shared CliSettings.apiKeyEnv */
  apiKeyEnv?: string;
}

export interface AppSettings {
  uiScale: number;
  showBottomHints: boolean;
  canvasHints: string[];
  canvasButtons: string[];
  defaultNoteColor: CardColor;
  openBrowserNoteByDefault: boolean;
  reduceMotion: boolean;

  editorFontFamily: EditorFontFamily;
  editorFontSize: number;
  editorLineHeight: number;
  showEditorToolbar: boolean;
  showNoteInfoByDefault: boolean;
  autosaveDebounceMs: number;

  defaultCursorMode: CanvasCursorMode;
  canvasGridVariant: CanvasGridVariant;
  canvasGridGap: number;
  panScrollSpeed: number;
  shortestSideArrows: boolean;
  autoStackSpawnedLinks: boolean;
  forceRepulsion: number;
  forceSpringGap: number;

  aiOrganizePrepend: string;
  aiOrganizeDefaultMode: AiOrganizeMode;
  aiOrganizeAllowArchiveByDefault: boolean;
  chat: ChatSettings;

  wikipediaLanguages: string[];
  defaultSearchTab: OmnibarSearchTab;
  searchEnabledProviders: {
    wikipedia: boolean;
    arxiv: boolean;
    literature: boolean;
    web: boolean;
  };
  searchMaxResults: number;
  searchDebounceMs: number;
  sentenceSearchSources: {
    wikipedia: boolean;
    hackerNews: boolean;
    reddit: boolean;
  };
  sentenceMaxResults: number;
  searchAutoLinkToSelected: boolean;
  searchKeepOpenAfterAdd: boolean;

  hotkeys: Record<HotkeyActionId, string>;
  commandHotkeys?: Record<string, string>;
  contextMenuOverrides?: Record<string, Record<string, boolean>>;
}
