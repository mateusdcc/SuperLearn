import { copyPassageWithToast, getActivePassage } from "@/plugins/passages/clipboard";
import { openPassageLibrary, runHighlightViewAction } from "@/plugins/passages/libraryState";
import { SPLIT_RULES, type SplitRuleAction } from "@/plugins/functions/splitRules";
import { GRAPH_CHART_TYPES, GRAPH_DISPLAY_TOGGLES, type GraphActionId } from "@/plugins/charts/chartActions";
import { queueAiSourcePrompt } from "@/lib/chatSkills";
import { CHAT_SKILLS, type ChatSkill } from "@/lib/chatSkills";
import {
  NOTE_INSERT_ACTIONS, NOTE_TABLE_ACTIONS, runNoteCommand, type NoteCommandId,
} from "@/plugins/notes/noteCommands";
import { toast } from "sonner";
import { navigateWorkspace, queueWorkspaceNavigation } from "@/lib/workspaceNavigation";
import type { AppSettings, HotkeyActionId } from "@/types/investigation";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { useDiscordPresenceSettings } from "@/plugins/discord/presenceSettings";
import {
  emitBridgedCanvasEvent,
  formatHotkeyDisplay,
  isTypingEventTarget,
  kernel,
  keyboardEventToCombo,
  matchesHotkeyEvent,
  normalizeHotkeyCombo,
  type CommandActionGroup,
} from "@/kernel";

export type { CommandActionGroup };
export {
  formatHotkeyDisplay,
  isTypingEventTarget,
  keyboardEventToCombo,
  matchesHotkeyEvent,
  normalizeHotkeyCombo,
};

export type ResearchCanvasAction =
  | ChatSkill["id"]
  | GraphActionId
  | SplitRuleAction
  | "openNodesMenu"
  | "newSelectFunction"
  | "runSelectFunction"
  | "deleteSelectFunction"
  | "selectMetaPart"
  | "newSplitFunction"
  | "runSplitFunction"
  | "deleteSplitFunction"
  | "detectSplitHeadings"
  | "cancelSplitScan"
  | "bookmarkToggle"
  | "bookmarkRemove"
  | "bookmarkPlace"
  | "bookmarkToggleTray"
  | "bookmarkJump"
  | "bookmarkDeleteReference"
  | "newGraph"
  | "newChat"
  | "sendChatPrompt"
  | "editChatPrompt"
  | "previousChatResult"
  | "nextChatResult"
  | "deleteChatResult"
  | "openChatSettings"
  | "cropWebFrame"
  | "newStack"
  | "toggleSubgoalAggregator"
  | "subgoalNoteMetadata"
  | "saveQuoteForLater"
  | "splitWikipedia"
  | "toggleArticleSection"
  | "splitPdf"
  | "splitPdfRanges"
  | "toggleFullPdf"
  | "toggleStackOutput"
  | "toggleHideNode"
  | "previousStackCard"
  | "nextStackCard"
  | "toggleStackRing"
  | "removeStackCard"
  | "deleteStack"
  | "searchLiterature"
  | "openSearchSettings";

export type CommandActionId =
  | ResearchCanvasAction
  | HotkeyActionId
  | NoteCommandId
  | "copyPassageLink"
  | "copyPassageEmbed"
  | "passageBacklinks"
  | "saveHighlightView"
  | "deleteHighlightView"
  | "highlightLibrary"
  | "openBacklinks"
  | "quickSwitcher"
  | "commandPalette"
  | "searchPdfs"
  | "searchSentences"
  | "researchHarvest"
  | "searchPapers"
  | "searchBooks"
  | "exploreCitations"
  | "newPdf"
  | "uploadPdf"
  | "addImage"
  | "newFolder"
  | "openFolderMetadata"
  | "aiOrganize"
  | "aiAddSources"
  | "aiCanvasCommand"
  | "collapseArchive"
  | "undo"
  | "redo"
  | "viewCanvas"
  | "viewFlashcards"
  | "toggleSidebar"
  | "toggleInspector"
  | "openSettings"
  | "openNoteMathSettings"
  | "openDiscordSettings"
  | "toggleDiscordPresence"
  | "openVaultManager"
  | "openCaseHub"
  | "openCliSettings"
  | "resetActiveCase";

export interface CommandActionDef {
  id: CommandActionId;
  label: string;
  description: string;
  group: CommandActionGroup;
  defaultShortcut: string;
  legacyHotkeyId?: HotkeyActionId;
  showInPalette?: boolean;
  keywords?: string;
}

const functionActions: CommandActionDef[] = [
  { id: "openNodesMenu", label: "Open Nodes Menu", description: "Browse categorized canvas nodes", group: "create", defaultShortcut: "" },
  { id: "newSelectFunction", label: "New Select Meta Node", description: "Choose one chapter, section, page or text block from a connected node", group: "create", defaultShortcut: "", keywords: "function select chapter PDF portion" },
  { id: "runSelectFunction", label: "Run Select Meta Node", description: "Replace the meta node with its selected part", group: "canvas", defaultShortcut: "" },
  { id: "selectMetaPart", label: "Select: Choose Next Part", description: "Choose a part in the Select node preview", group: "canvas", defaultShortcut: "" },
  { id: "deleteSelectFunction", label: "Delete Select Meta Node", description: "Delete the selected Select node", group: "canvas", defaultShortcut: "" },
  { id: "newSplitFunction", label: "New Split Function Node", description: "Transform a connected document into a stack of sections", group: "create", defaultShortcut: "", keywords: "function transform split chapter PDF" },
  { id: "runSplitFunction", label: "Run Split Function", description: "Replace the selected Split node with its previewed output stack", group: "canvas", defaultShortcut: "" },
  { id: "detectSplitHeadings", label: "Split: Detect PDF Text Headings", description: "Scan a PDF for estimated chapter boundaries when no outline exists", group: "canvas", defaultShortcut: "" },
  { id: "cancelSplitScan", label: "Split: Cancel Heading Scan", description: "Stop the selected function’s text scan", group: "canvas", defaultShortcut: "" },
  { id: "deleteSplitFunction", label: "Delete Split Function", description: "Delete the selected function without modifying its input", group: "canvas", defaultShortcut: "" },
  ...SPLIT_RULES.map(({ action, label, description }): CommandActionDef => ({
    id: action, label: `Split: ${label}`, description, group: "canvas", defaultShortcut: "",
  })),
];

const bookmarkActions: CommandActionDef[] = [
  { id: "bookmarkToggle", label: "Toggle Bookmark on Selected Node", description: "Save or unsave the selected node in the vault bookmark shelf", group: "canvas", defaultShortcut: "", keywords: "bookmark pin reference favorite" },
  { id: "bookmarkRemove", label: "Unbookmark Selected Node", description: "Remove a saved node from the shelf without deleting references", group: "canvas", defaultShortcut: "" },
  { id: "bookmarkPlace", label: "Place Bookmark Reference", description: "Place a live reference to the selected or first saved bookmark", group: "create", defaultShortcut: "" },
  { id: "bookmarkToggleTray", label: "Toggle Bookmark Shelf", description: "Expand or collapse the floating bookmark shelf", group: "canvas", defaultShortcut: "" },
  { id: "bookmarkJump", label: "Bookmark: Go to Original Node", description: "Jump to the original of a selected bookmark reference", group: "canvas", defaultShortcut: "" },
  { id: "bookmarkDeleteReference", label: "Bookmark: Remove Reference", description: "Delete only the selected bookmark reference", group: "canvas", defaultShortcut: "" },
];

const graphActions: CommandActionDef[] = [
  { id: "newGraph", label: "New Stats Node", description: "Create a read-only canvas visualization with data editable in the inspector", group: "create", defaultShortcut: "", keywords: "graph chart plot visualization data statistics" },
  ...GRAPH_CHART_TYPES.map(({ id, label }): CommandActionDef => ({
    id, label: `Stats: ${label === "List" ? "List Visualization" : label + " Chart"}`, description: `Switch the selected graph to a ${label.toLowerCase()} chart`, group: "canvas", defaultShortcut: "",
  })),
  ...GRAPH_DISPLAY_TOGGLES.map(({ id, label }): CommandActionDef => ({
    id, label: `Stats: Toggle ${label}`, description: `Show or hide ${label.toLowerCase()} on the selected Stats chart`, group: "canvas", defaultShortcut: "",
  })),
  { id: "graphAddRow", label: "Stats: Add Data Row", description: "Append a row to the selected graph", group: "canvas", defaultShortcut: "" },
  { id: "graphRemoveRow", label: "Stats: Remove Last Data Row", description: "Remove the last row of the selected graph", group: "canvas", defaultShortcut: "" },
  { id: "graphToggleData", label: "Stats: Open Inspector", description: "Open the selected Stats node’s data and visualization editor", group: "canvas", defaultShortcut: "" },
  { id: "graphDelete", label: "Stats: Delete Node", description: "Delete the selected graph", group: "canvas", defaultShortcut: "" },
];

const noteActions: CommandActionDef[] = [
  { id: "noteCopyBlockLink", label: "Copy Paragraph Link", description: "Copy a persistent link to this note paragraph", group: "create", defaultShortcut: "" },
  { id: "noteCopyBlockEmbed", label: "Copy Paragraph Embed", description: "Copy a live paragraph embed to paste into a note", group: "create", defaultShortcut: "" },
  { id: "noteCopyHighlightLink", label: "Copy Highlight Link", description: "Copy a link to selected or highlighted text in the note", group: "create", defaultShortcut: "" },
  { id: "noteSlashMenu", label: "Open Note Insert Menu", description: "Browse Markdown blocks, equations, and tables", group: "create", defaultShortcut: "" },
  { id: "noteMention", label: "Mention Vault Item in Note", description: "Open vault mentions at the note caret", group: "create", defaultShortcut: "" },
  ...NOTE_INSERT_ACTIONS.map(({ id, label, keywords }): CommandActionDef => ({
    id, label: `Note: ${label}`, description: `Insert ${label.toLowerCase()} in the open note`,
    group: "create", defaultShortcut: "", keywords,
  })),
  ...NOTE_TABLE_ACTIONS.map(({ id, label }): CommandActionDef => ({
    id, label, description: `${label} in the active note table`, group: "create", defaultShortcut: "",
  })),
];

export const COMMAND_ACTIONS: CommandActionDef[] = [
  ...graphActions,
  ...bookmarkActions,
  ...functionActions,
  ...CHAT_SKILLS.map((skill): CommandActionDef => ({
    id: skill.id, label: `Chat: ${skill.command}`, description: skill.description,
    group: "canvas", defaultShortcut: "", keywords: "AI skill slash command research sources",
  })),
  // ---- Search & Jump ----
  { id: "copyPassageLink", label: "Copy Selected Passage Link", description: "Copy a persistent link to the active source or PDF highlight", group: "create", defaultShortcut: "" },
  { id: "copyPassageEmbed", label: "Copy Selected Passage Embed", description: "Copy an embed for the active highlight", group: "create", defaultShortcut: "" },
  { id: "passageBacklinks", label: "Show Passage Backlinks", description: "Find references to the active highlight", group: "search", defaultShortcut: "" },
  { id: "saveHighlightView", label: "Save Highlight Library View", description: "Persist the current highlight search and filters", group: "search", defaultShortcut: "" },
  { id: "deleteHighlightView", label: "Delete Saved Highlight View", description: "Remove the selected saved filter view", group: "search", defaultShortcut: "" },
  { id: "highlightLibrary", label: "Open Highlight Library", description: "Search highlights across the vault and manage saved views", group: "search", defaultShortcut: "" },
  { id: "openBacklinks", label: "Show Backlinks", description: "Find incoming links and references to the selected card", group: "search", defaultShortcut: "" },
  {
    id: "quickSwitcher",
    label: "Universal Quick Switcher (Jump Anywhere)",
    description: "Search and jump across all canvases, notes, PDFs, sources, and archives",
    group: "search",
    defaultShortcut: "mod+o",
    keywords: "universal search jump switch canvas quick switcher go to open",
  },
  {
    id: "commandPalette",
    label: "Open Command Palette",
    description: "Run any SuperLearn command or switch vault folders",
    group: "search",
    defaultShortcut: "mod+k",
    showInPalette: false,
    keywords: "command palette actions menu",
  },
  {
    id: "omnibar",
    label: "Append Wikipedia / arXiv / Web Page to Canvas",
    description: "Open the research search omnibar to append sources onto the canvas",
    group: "search",
    defaultShortcut: "/",
    legacyHotkeyId: "omnibar",
    keywords: "wikipedia arxiv web search append source omnibar",
  },
  {
    id: "researchHarvest",
    label: "Research Harvest (Multi-Source Bibliography & Open PDFs)",
    description:
      "Harvest Wikipedia, OpenAlex, Semantic Scholar, Open Library books, arXiv, and Web in parallel with 1-click PDF import",
    group: "search",
    defaultShortcut: "mod+shift+h",
    keywords:
      "harvest bibliography research papers openalex semantic scholar books pdf multilingual searxng",
  },
  {
    id: "searchPapers",
    label: "Search Scholarly Papers (OpenAlex, Semantic Scholar, arXiv)",
    description:
      "Search 450M+ scholarly works with citation counts, TL;DRs, and open-access PDFs",
    group: "search",
    defaultShortcut: "",
    keywords: "papers academic openalex semantic scholar arxiv doi citations pdf",
  },
  {
    id: "searchBooks",
    label: "Search Books & Monographs (Open Library)",
    description:
      "Discover textbooks, monographs, editions, and reference books via Open Library",
    group: "search",
    defaultShortcut: "",
    keywords: "books textbook monograph open library literature reference",
  },
  {
    id: "exploreCitations",
    label: "Explore Citations & References for Selected Paper",
    description:
      "Inspect foundational references and citing papers for the selected source card via OpenAlex",
    group: "search",
    defaultShortcut: "",
    keywords: "citations references citation graph literature tree openalex paper",
  },
  {
    id: "searchPdfs",
    label: "Search PDFs in Here (Book / Document Search)",
    description: "Search across pages of PDFs on the current canvas with per-PDF filters",
    group: "search",
    defaultShortcut: "",
    keywords: "pdf search book find text pages quotes research",
  },
  {
    id: "searchSentences",
    label: "In Sentence Search (Real Usage → Stacked Web Note)",
    description: "Search real-world sentence usages across Wikipedia, HN, and Reddit",
    group: "search",
    defaultShortcut: "",
    keywords: "sentence context usage stack quote",
  },

  // ---- Create Nodes ----
  {
    id: "newNote",
    label: "New Note Card",
    description: "Create a rich markdown note card at the viewport center",
    group: "create",
    defaultShortcut: "n",
    legacyHotkeyId: "newNote",
    keywords: "note markdown card write",
  },
  {
    id: "newPdf",
    label: "New PDF Node (Upload or Drop PDF)",
    description: "Spawn a PDF reader card on the canvas ready for upload or drag-and-drop",
    group: "create",
    defaultShortcut: "",
    keywords: "pdf document book reader paper upload highlight",
  },
  {
    id: "uploadPdf",
    label: "Upload PDF File to Canvas…",
    description: "Open the file picker to add a .pdf document straight to the canvas",
    group: "create",
    defaultShortcut: "",
    keywords: "pdf import upload file book paper",
  },
  {
    id: "addImage",
    label: "Add Image to Canvas",
    description: "Open the file picker to place an image card on the canvas",
    group: "create",
    defaultShortcut: "",
    keywords: "image picture figure photo diagram",
  },
  {
    id: "newGoal",
    label: "New Goal / TODO Checklist Node",
    description: "Spawn a checklist goal card at the viewport center",
    group: "create",
    defaultShortcut: "t",
    legacyHotkeyId: "newGoal",
    keywords: "goal todo checklist task",
  },
  {
    id: "newFlashcard",
    label: "New 3D Flashcard Stack Node",
    description: "Spawn a flippable 3D flashcard deck at the viewport center",
    group: "create",
    defaultShortcut: "d",
    legacyHotkeyId: "newFlashcard",
    keywords: "flashcard deck study spaced repetition",
  },
  {
    id: "newFolder",
    label: "New Vault Folder (Blank Canvas)",
    description: "Create a new empty canvas folder inside the current vault",
    group: "create",
    defaultShortcut: "",
    keywords: "folder canvas case new board",
  },

  // ---- Canvas & Layout ----
  {
    id: "aiAddSources", label: "AI: Add Research Sources",
    description: "Open the AI helper to discover and append external reading sources",
    group: "search", defaultShortcut: "", keywords: "research sources papers articles external AI",
  },
  {
    id: "aiCanvasCommand",
    label: "AI Canvas Command (Generate Cards / Flashcards from Opened Canvas)",
    description: "Open a canvas-aware AI command prompt that reads the open canvas and creates flashcards, notes, goals, or subgoals",
    group: "canvas",
    defaultShortcut: "mod+j",
    keywords: "ai command prompt generate flashcard stack note goal canvas assistant ask",
  },
  {
    id: "aiOrganize",
    label: "Organize Canvas with AI (Archive-First & Layout)",
    description: "Open the AI Canvas Organizer to archive topic clusters and arrange the board",
    group: "canvas",
    defaultShortcut: "",
    keywords: "ai organize cluster archive layout smart",
  },
  {
    id: "forceLayout",
    label: "Arrange Sequential Reading Tree (L→R)",
    description: "Auto-arrange cards into a left-to-right reading tree",
    group: "canvas",
    defaultShortcut: "a",
    legacyHotkeyId: "forceLayout",
    keywords: "arrange tree layout auto organize",
  },
  {
    id: "groupCards",
    label: "Group Selected Cards into Section",
    description: "Wrap selected cards inside a visual section group",
    group: "canvas",
    defaultShortcut: "g",
    legacyHotkeyId: "groupCards",
    keywords: "group section frame cluster",
  },
  {
    id: "collapseArchive",
    label: "Collapse Selection into Archive Summary Folder",
    description: "Fold selected cards into a summarized Archive folder with output ports",
    group: "canvas",
    defaultShortcut: "shift+g",
    keywords: "archive collapse folder summarize",
  },
  {
    id: "extractQuote",
    label: "Extract Quote from Selected Source",
    description: "Spawn a cited note from the selected web source card",
    group: "canvas",
    defaultShortcut: "e",
    legacyHotkeyId: "extractQuote",
    showInPalette: false,
    keywords: "quote cite extract source",
  },
  {
    id: "cycleColor",
    label: "Cycle Selected Card Color",
    description: "Cycle color theme on the selected card(s)",
    group: "canvas",
    defaultShortcut: "c",
    legacyHotkeyId: "cycleColor",
    showInPalette: false,
    keywords: "color tint theme card",
  },
  {
    id: "toggleCollapse",
    label: "Collapse / Expand Selected Card",
    description: "Fold or unfold the selected card on the canvas",
    group: "canvas",
    defaultShortcut: "m",
    legacyHotkeyId: "toggleCollapse",
    showInPalette: false,
    keywords: "collapse minimize expand fold",
  },
  {
    id: "linkMode",
    label: "Link Selected Card to Another",
    description: "Enter link mode to connect the selected card with an arrow",
    group: "canvas",
    defaultShortcut: "l",
    legacyHotkeyId: "linkMode",
    showInPalette: false,
    keywords: "link edge arrow connect",
  },
  {
    id: "fitBoard",
    label: "Fit All Cards in View",
    description: "Zoom and pan the canvas so all visible cards fit in frame",
    group: "canvas",
    defaultShortcut: "f",
    legacyHotkeyId: "fitBoard",
    keywords: "fit board zoom view center",
  },
  {
    id: "zoomCard",
    label: "Zoom to Selected Card",
    description: "Center and zoom the viewport onto the selected card",
    group: "canvas",
    defaultShortcut: "z",
    legacyHotkeyId: "zoomCard",
    showInPalette: false,
    keywords: "zoom focus center card",
  },
  {
    id: "toggleCursor",
    label: "Toggle Pan / Select Cursor",
    description: "Switch between Pan hand cursor and Select box cursor",
    group: "canvas",
    defaultShortcut: "v",
    legacyHotkeyId: "toggleCursor",
    keywords: "cursor pan select tool",
  },
  {
    id: "undo",
    label: "Undo Last Canvas Action",
    description: "Revert the most recent canvas change",
    group: "canvas",
    defaultShortcut: "mod+z",
    keywords: "undo revert history",
  },
  {
    id: "redo",
    label: "Redo Canvas Action",
    description: "Re-apply the last undone canvas change",
    group: "canvas",
    defaultShortcut: "mod+shift+z",
    keywords: "redo history",
  },

  // ---- Navigation & Panels ----
  {
    id: "viewCanvas",
    label: "Spatial Folder Canvas",
    description: "Switch main workspace view to the Spatial Canvas",
    group: "navigate",
    defaultShortcut: "mod+1",
    keywords: "canvas spatial board view",
  },
  {
    id: "viewFlashcards",
    label: "Flashcards Library & Study Mode",
    description: "Switch main workspace view to the Flashcards Library",
    group: "navigate",
    defaultShortcut: "mod+2",
    keywords: "flashcards study review library",
  },
  {
    id: "toggleSubgoals",
    label: "Toggle Folder Subgoals Overlay",
    description: "Show or hide the floating folder subgoals checklist HUD",
    group: "navigate",
    defaultShortcut: "s",
    legacyHotkeyId: "toggleSubgoals",
    keywords: "subgoals checklist overlay hud",
  },
  {
    id: "toggleSidebar",
    label: "Toggle Vault File Explorer",
    description: "Show or hide the left Vault navigator sidebar",
    group: "navigate",
    defaultShortcut: "mod+\\",
    keywords: "sidebar navigator explorer left panel",
  },
  {
    id: "toggleInspector",
    label: "Toggle Right Inspector Panel",
    description: "Show or hide the right reader/editor inspector panel",
    group: "navigate",
    defaultShortcut: "",
    keywords: "inspector right panel editor reader",
  },
  {
    id: "openFolderMetadata",
    label: "Open Folder Metadata & Subgoals",
    description: "Inspect properties, tags, and subgoals for the current folder or archive",
    group: "navigate",
    defaultShortcut: "",
    keywords: "folder metadata properties tags subgoals",
  },

  // ---- App & Vault ----
  {
    id: "openSettings",
    label: "Open Settings (Appearance, Search, Hotkeys, AI, Data)",
    description: "Open the Settings modal",
    group: "app",
    defaultShortcut: "mod+,",
    keywords: "settings preferences hotkeys search wikipedia",
  },
  {
    id: "openVaultManager",
    label: "Manage Local Vaults (Create / Switch / Open Folder)",
    description: "Open the local Vault Manager to create or switch vaults",
    group: "app",
    defaultShortcut: "",
    keywords: "vault local folder switch create obsidian",
  },
  {
    id: "openCaseHub",
    label: "Switch / Manage Vault Folders",
    description: "Open the Vault Folders Hub",
    group: "app",
    defaultShortcut: "",
    keywords: "folders cases canvases hub switch",
  },
  {
    id: "openCliSettings",
    label: "Configure Local AI CLI (Claude, Gemini, Codex, Ollama)",
    description: "Open AI CLI Provider Settings",
    group: "app",
    defaultShortcut: "",
    keywords: "cli ai claude gemini codex ollama",
  },
  {
    id: "resetActiveCase",
    label: "Reset Active Folder Workspace",
    description: "Reset the active folder canvas back to its starter layout",
    group: "app",
    defaultShortcut: "",
    keywords: "reset folder workspace clear",
  },
  {
    id: "newChat",
    label: "New Chat Node",
    group: "create",
    defaultShortcut: "",
    description: "Ask an AI model about connected or mentioned canvas cards",
  },
  {
    id: "sendChatPrompt",
    label: "Send Chat Prompt",
    group: "canvas",
    defaultShortcut: "",
    description: "Generate a response from the selected Chat node",
  },
  {
    id: "editChatPrompt",
    label: "Edit Chat Prompt",
    group: "canvas",
    defaultShortcut: "",
    description: "Reopen the prompt on a Chat node",
  },
  {
    id: "previousChatResult",
    label: "Previous AI Chat Result",
    group: "canvas",
    defaultShortcut: "",
    description: "View the previous paginated result on the selected Chat node",
  },
  {
    id: "nextChatResult",
    label: "Next AI Chat Result",
    group: "canvas",
    defaultShortcut: "",
    description: "View the next paginated result on the selected Chat node",
  },
  {
    id: "deleteChatResult",
    label: "Delete Current AI Chat Result",
    group: "canvas",
    defaultShortcut: "",
    description: "Delete the active result on the selected Chat node when more than one exists",
  },
  {
    id: "openChatSettings",
    label: "Configure Chat Nodes",
    group: "app",
    defaultShortcut: "",
    description: "Configure Chat Nodes and the shared AI provider",
  },
  {
    id: "cropWebFrame",
    label: "Crop Live Web Image",
    group: "canvas",
    defaultShortcut: "",
    description: "Capture a region of the selected live web frame as a linked image",
  },
  {
    id: "newStack",
    label: "New Stack Note",
    group: "create",
    description: "Group canvas cards in a stack",
    defaultShortcut: "",
  },
  {
    id: "toggleSubgoalAggregator",
    label: "Toggle Subgoal Aggregator",
    group: "canvas",
    description: "Use the selected note’s checklists as canvas subgoals, or convert it back",
    defaultShortcut: "",
  },
  {
    id: "subgoalNoteMetadata",
    label: "Open Subgoal Note Metadata",
    group: "canvas",
    description: "Assign subgoals to a canvas and set their collapsibility",
    defaultShortcut: "",
  },
  {
    id: "saveQuoteForLater",
    label: "Save Passage for Later",
    group: "canvas",
    description: "Save a cited passage as a subgoal from the selected source",
    defaultShortcut: "",
  },
  {
    id: "splitWikipedia",
    label: "Split Wikipedia into Chapter Stack",
    group: "canvas",
    description: "Create editable chapter views of the selected article",
    defaultShortcut: "",
  },
  {
    id: "toggleArticleSection",
    label: "Toggle Full Wikipedia Article",
    group: "canvas",
    description: "Switch between the entire original article and the chapter view",
    defaultShortcut: "",
  },
  {
    id: "splitPdf",
    label: "Split PDF at Current Page",
    group: "canvas",
    description: "Create two views with the current page starting the second view",
    defaultShortcut: "",
  },
  {
    id: "splitPdfRanges",
    label: "Split PDF by Page Range",
    group: "canvas",
    description: "Create views for explicit PDF page ranges",
    defaultShortcut: "",
  },
  {
    id: "toggleFullPdf",
    label: "Toggle Full PDF Document",
    group: "canvas",
    description: "Switch between the PDF page range and the complete original",
    defaultShortcut: "",
  },
  {
    id: "toggleStackOutput",
    label: "Toggle Hide Output on Stack",
    group: "canvas",
    description: "Control whether the selected card exposes an output port on its stack",
    defaultShortcut: "",
  },
  {
    id: "toggleHideNode",
    label: "Hide / Unhide Selected Node(s)",
    group: "canvas",
    description: "Hide selected canvas nodes (Hidden: True — hold ⌘ to peek) or unhide them",
    defaultShortcut: "",
    keywords: "hide unhide invisible peek command hidden node",
  },
  {
    id: "previousStackCard",
    label: "Previous Stack Card",
    group: "canvas",
    description: "Turn to the previous card in the selected stack",
    defaultShortcut: "",
  },
  {
    id: "nextStackCard",
    label: "Next Stack Card",
    group: "canvas",
    description: "Turn to the next card in the selected stack",
    defaultShortcut: "",
  },
  {
    id: "toggleStackRing",
    label: "Toggle Stack Lock",
    group: "canvas",
    description: "Unlock or lock the selected stack",
    defaultShortcut: "",
  },
  {
    id: "removeStackCard",
    label: "Remove Current Stack Card",
    group: "canvas",
    description: "Move the current card out of the stack and onto the canvas",
    defaultShortcut: "",
  },
  {
    id: "deleteStack",
    label: "Delete Stack",
    group: "canvas",
    description: "Delete the selected stack and all its contained cards (undoable)",
    defaultShortcut: "",
    keywords: "remove entire layered stack",
  },
  {
    id: "searchLiterature",
    label: "Search Research Literature",
    group: "search",
    description: "Search scholarly publications with Europe PMC and Crossref",
    defaultShortcut: "",
  },
  {
    id: "openSearchSettings",
    label: "Configure Wikipedia Languages & Providers",
    group: "app",
    description: "Configure search providers and Wikipedia languages",
    defaultShortcut: "",
  },
  ...noteActions,
  {
    id: "openDiscordSettings",
    label: "Open Discord Settings",
    description: "Configure Discord Rich Presence",
    group: "app",
    defaultShortcut: "",
  },
  {
    id: "toggleDiscordPresence",
    label: "Toggle Discord Rich Presence",
    description: "Enable or disable sharing your activity with Discord",
    group: "app",
    defaultShortcut: "",
  },
  {
    id: "openNoteMathSettings",
    label: "Open Note Math Settings",
    description: "Configure LaTeX and Typst for notes",
    group: "app",
    defaultShortcut: "",
  },
];

export const COMMAND_ACTION_MAP: Record<CommandActionId, CommandActionDef> =
  COMMAND_ACTIONS.reduce((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {} as Record<CommandActionId, CommandActionDef>);

export function dispatchResearchCanvasAction(
  action: ResearchCanvasAction,
  nodeId?: string,
  position?: { x: number; y: number },
  prompt?: string
) {
  emitBridgedCanvasEvent(kernel.events, "canvas:research-action", {
    action,
    nodeId,
    position,
    prompt,
  });
}

function createBuiltinCommandHandlers(): Partial<Record<CommandActionId, () => boolean>> {
  const researchCanvasActions: ResearchCanvasAction[] = [
    ...CHAT_SKILLS.map((skill) => skill.id),
    ...functionActions.map(({ id }) => id as ResearchCanvasAction),
    ...bookmarkActions.map(({ id }) => id as ResearchCanvasAction),
    ...graphActions.map(({ id }) => id as ResearchCanvasAction),
    "newChat",
    "sendChatPrompt",
    "editChatPrompt",
    "previousChatResult",
    "nextChatResult",
    "deleteChatResult",
    "cropWebFrame",
    "newStack",
    "toggleSubgoalAggregator",
    "subgoalNoteMetadata",
    "saveQuoteForLater",
    "splitWikipedia",
    "toggleArticleSection",
    "splitPdf",
    "splitPdfRanges",
    "toggleFullPdf",
    "toggleStackOutput",
    "toggleHideNode",
    "previousStackCard",
    "nextStackCard",
    "toggleStackRing",
    "removeStackCard",
    "deleteStack",
  ];

  const handlers: Partial<Record<CommandActionId, () => boolean>> = {};

  for (const { id } of noteActions) {
    handlers[id] = () => {
      const selected = useInvestigationStore.getState().selectedItem;
      if (runNoteCommand(selected?.id, id as NoteCommandId)) return true;
      toast.info(id.startsWith("noteTable") ? "Focus a cell in a note table first." : "Open a note first.");
      return false;
    };
  }

  for (const action of researchCanvasActions) {
    handlers[action] = () => {
      navigateWorkspace({ mode: "canvas" }, () => dispatchResearchCanvasAction(action));
      return true;
    };
  }

  Object.assign(handlers, {
    openDiscordSettings: () => {
      useInvestigationStore.getState().setSettingsOpen(true, "discord");
      return true;
    },
    toggleDiscordPresence: () => {
      const enabled = !useDiscordPresenceSettings.getState().enabled;
      useDiscordPresenceSettings.setState({ enabled });
      toast.info(enabled ? "Discord Rich Presence enabled" : "Discord Rich Presence disabled");
      return true;
    },
    openNoteMathSettings: () => {
      useInvestigationStore.getState().setSettingsOpen(true, "editor");
      return true;
    },
    openChatSettings: () => {
      useInvestigationStore.getState().setSettingsOpen(true, "ai");
      return true;
    },
    searchLiterature: () => {
      navigateWorkspace({ mode: "canvas" }, () =>
        useInvestigationStore.getState().setOmnibarOpen(true, "", null, "literature", null)
      );
      return true;
    },
    openSearchSettings: () => {
      const store = useInvestigationStore.getState();
      store.setOmnibarOpen(false);
      store.setSettingsOpen(true, "search");
      return true;
    },
    copyPassageLink: () => {
      const ref = getActivePassage();
      if (!ref) { toast.info("Select a highlight first."); return false; }
      copyPassageWithToast(ref);
      return true;
    },
    copyPassageEmbed: () => {
      const ref = getActivePassage();
      if (!ref) { toast.info("Select a highlight first."); return false; }
      copyPassageWithToast(ref, true);
      return true;
    },
    passageBacklinks: () => {
      const ref = getActivePassage();
      if (!ref) { toast.info("Select a highlight first."); return false; }
      useInvestigationStore.getState().setCommandOpen(false);
      openPassageLibrary("backlinks", ref.cardId, ref.anchorId);
      return true;
    },
    saveHighlightView: () => {
      if (runHighlightViewAction("save")) { useInvestigationStore.getState().setCommandOpen(false); return true; }
      toast.info("Open the highlight library and name a view first.");
      return false;
    },
    deleteHighlightView: () => {
      if (runHighlightViewAction("remove")) { useInvestigationStore.getState().setCommandOpen(false); return true; }
      toast.info("Select a saved highlight view first.");
      return false;
    },
    highlightLibrary: () => {
      useInvestigationStore.getState().setCommandOpen(false);
      openPassageLibrary("highlights");
      return true;
    },
    openBacklinks: () => {
      const store = useInvestigationStore.getState();
      const id = store.selectedItem?.id || store.selectedCanvasIds[0];
      if (!id) { toast.info("Select a card first."); return false; }
      store.setCommandOpen(false);
      openPassageLibrary("backlinks", id);
      return true;
    },
    quickSwitcher: () => {
      const store = useInvestigationStore.getState();
      store.setCommandOpen(false);
      store.setQuickSwitcherOpen(!store.quickSwitcherOpen);
      return true;
    },
    commandPalette: () => {
      const store = useInvestigationStore.getState();
      store.setQuickSwitcherOpen(false);
      store.setCommandOpen(!store.commandOpen);
      return true;
    },
    omnibar: () => {
      navigateWorkspace({ mode: "canvas" }, () => {
        useInvestigationStore.getState().setOmnibarOpen(true, "", null, "wikipedia", null);
      });
      return true;
    },
    researchHarvest: () => {
      navigateWorkspace({ mode: "canvas" }, () => {
        useInvestigationStore.getState().setOmnibarOpen(true, "", null, "harvest", null);
      });
      return true;
    },
    searchPapers: () => {
      navigateWorkspace({ mode: "canvas" }, () => {
        useInvestigationStore.getState().setOmnibarOpen(true, "", null, "papers", null);
      });
      return true;
    },
    searchBooks: () => {
      navigateWorkspace({ mode: "canvas" }, () => {
        useInvestigationStore.getState().setOmnibarOpen(true, "", null, "books", null);
      });
      return true;
    },
    exploreCitations: () => {
      const store = useInvestigationStore.getState();
      const session = store.getActiveSession();
      const selectedId =
        store.selectedCanvasIds[0] ||
        (store.selectedItem?.type === "source" ? store.selectedItem.id : undefined);
      const source = selectedId
        ? session.sources.find((s) => s.id === selectedId)
        : undefined;
      if (!source) {
        toast.info("Select a paper or web source card first to explore its citations");
        return false;
      }
      window.dispatchEvent(
        new CustomEvent("superlearn:explore-citations", {
          detail: {
            sourceId: source.id,
            identifier: source.url || source.title,
            title: source.title,
          },
        })
      );
      return true;
    },
    searchPdfs: () => {
      navigateWorkspace({ mode: "canvas" }, () => {
        useInvestigationStore.getState().setOmnibarOpen(true, "", null, "pdfs", null);
      });
      return true;
    },
    searchSentences: () => {
      navigateWorkspace({ mode: "canvas" }, () => {
        useInvestigationStore.getState().setOmnibarOpen(true, "", null, "sentences", null);
      });
      return true;
    },
    newNote: () => {
      navigateWorkspace({ mode: "canvas" }, () => {
        emitBridgedCanvasEvent(kernel.events, "canvas:new-note");
      });
      return true;
    },
    newPdf: () => {
      navigateWorkspace({ mode: "canvas" }, () => {
        emitBridgedCanvasEvent(kernel.events, "canvas:new-pdf");
      });
      return true;
    },
    uploadPdf: () => {
      navigateWorkspace({ mode: "canvas" }, () => {
        emitBridgedCanvasEvent(kernel.events, "canvas:add-pdf");
      });
      return true;
    },
    addImage: () => {
      navigateWorkspace({ mode: "canvas" }, () => {
        emitBridgedCanvasEvent(kernel.events, "canvas:add-image");
      });
      return true;
    },
    newGoal: () => {
      navigateWorkspace({ mode: "canvas" }, () => {
        emitBridgedCanvasEvent(kernel.events, "canvas:new-goal");
      });
      return true;
    },
    newFlashcard: () => {
      navigateWorkspace({ mode: "canvas" }, () => {
        emitBridgedCanvasEvent(kernel.events, "canvas:new-flashcard");
      });
      return true;
    },
    newFolder: () => {
      queueWorkspaceNavigation("Creating folder…", () => {
        const s = useInvestigationStore.getState();
        s.createVaultFolder(`Folder ${s.cases.length + 1}`);
        s.setWorkspaceMode("canvas");
        toast.success("Created new vault folder");
      });
      return true;
    },
    openFolderMetadata: () => {
      const store = useInvestigationStore.getState();
      if (store.activeArchiveId) {
        store.setSelectedItem({ type: "archive", id: store.activeArchiveId });
      } else {
        store.setSelectedItem({ type: "folder", id: store.activeCaseId });
      }
      store.setRightPanelOpen(true);
      return true;
    },
    aiAddSources: () => {
      navigateWorkspace({ mode: "canvas" }, () => {
        queueAiSourcePrompt();
        useInvestigationStore.getState().setAiCanvasCommandOpen(true);
      });
      return true;
    },
    aiCanvasCommand: () => {
      navigateWorkspace({ mode: "canvas" }, () => {
        useInvestigationStore.getState().setAiCanvasCommandOpen(true);
      });
      return true;
    },
    aiOrganize: () => {
      navigateWorkspace({ mode: "canvas" }, () => {
        useInvestigationStore.getState().setAiOrganizeOpen(true);
      });
      return true;
    },
    forceLayout: () => {
      navigateWorkspace({ mode: "canvas" }, () => {
        useInvestigationStore.getState().forceArrangeCanvas();
        emitBridgedCanvasEvent(kernel.events, "canvas:fit");
        toast.success("Arranged reading tree (L→R)");
      });
      return true;
    },
    groupCards: () => {
      const store = useInvestigationStore.getState();
      const grp = store.createGroupFromSelection(store.selectedCanvasIds);
      toast.success(`Created "${grp.title}"`);
      return true;
    },
    collapseArchive: () => {
      const store = useInvestigationStore.getState();
      const arch = store.collapseSelectionIntoArchive(store.selectedCanvasIds);
      if (arch) {
        toast.success(`Collapsed into Archive "${arch.title}"`);
      } else {
        toast.info("Select one or more cards on the canvas first");
      }
      return true;
    },
    undo: () => {
      const label = useInvestigationStore.getState().undo();
      if (label) toast.info(`Undid: ${label}`);
      return true;
    },
    redo: () => {
      const label = useInvestigationStore.getState().redo();
      if (label) toast.info(`Redid: ${label}`);
      return true;
    },
    viewCanvas: () => {
      navigateWorkspace({ mode: "canvas" });
      return true;
    },
    viewFlashcards: () => {
      navigateWorkspace({ mode: "flashcards" });
      return true;
    },
    toggleSubgoals: () => {
      const store = useInvestigationStore.getState();
      store.setSubgoalsHudOpen(!store.subgoalsHudOpen);
      return true;
    },
    toggleSidebar: () => {
      const store = useInvestigationStore.getState();
      store.setLeftSidebarOpen(!store.leftSidebarOpen);
      return true;
    },
    toggleInspector: () => {
      const store = useInvestigationStore.getState();
      store.setRightPanelOpen(!store.rightPanelOpen);
      return true;
    },
    toggleCursor: () => {
      const store = useInvestigationStore.getState();
      const next = store.canvasCursorMode === "pan" ? "select" : "pan";
      store.setCanvasCursorMode(next);
      toast.info(
        next === "pan"
          ? "Pan cursor — drag to move canvas"
          : "Select cursor — drag to box-select cards"
      );
      return true;
    },
    fitBoard: () => {
      navigateWorkspace({ mode: "canvas" }, () => {
        emitBridgedCanvasEvent(kernel.events, "canvas:fit");
      });
      return true;
    },
    openSettings: () => {
      const store = useInvestigationStore.getState();
      store.setSettingsOpen(!store.settingsOpen);
      return true;
    },
    openVaultManager: () => {
      useInvestigationStore.getState().setVaultManagerOpen(true, "home");
      return true;
    },
    openCaseHub: () => {
      useInvestigationStore.getState().setCaseHubOpen(true);
      return true;
    },
    openCliSettings: () => {
      useInvestigationStore.getState().setCliSettingsOpen(true);
      return true;
    },
    resetActiveCase: () => {
      useInvestigationStore.getState().resetActiveCase();
      toast.success("Workspace reset");
      return true;
    },
  });

  return handlers;
}

let coreCommandsBootstrapped = false;

export function ensureCoreCommandsRegistered(): void {
  if (coreCommandsBootstrapped) return;
  coreCommandsBootstrapped = true;
  const handlers = createBuiltinCommandHandlers();
  for (const def of COMMAND_ACTIONS) {
    const handler = handlers[def.id] ?? (() => false);
    kernel.commands.register(def, handler);
  }
}

// Register immediately at module load so CommandPalette, Hotkeys, and plugins see all actions.
ensureCoreCommandsRegistered();

/** Resolve the active shortcut combo for any action from AppSettings. */
export function getActionHotkey(
  actionId: CommandActionId,
  appSettings: AppSettings
): string {
  ensureCoreCommandsRegistered();
  return kernel.commands.getActionHotkey(actionId, appSettings);
}

/** Execute any Command Palette / global hotkey action cleanly via the kernel CommandRegistry. */
export function runCommandAction(actionId: CommandActionId): boolean {
  ensureCoreCommandsRegistered();
  const handled = kernel.commands.execute(actionId);
  kernel.events.emit("command:executed", { actionId, handled });
  return handled;
}
