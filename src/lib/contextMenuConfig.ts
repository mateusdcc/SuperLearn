export type ContextMenuContextId =
  | "pane"
  | "multi"
  | "group"
  | "edge"
  | "node"
  | "note"
  | "browser"
  | "chat"
  | "pdf"
  | "image"
  | "function"
  | "graph"
  | "goal"
  | "flashcard"
  | "archive"
  | "stack"
  | "symlink";

export type ContextMenuOverrides = Record<string, Record<string, boolean>>;

export interface ContextMenuItemDef {
  id: string;
  ownerContext: ContextMenuContextId;
  label: string;
  description: string;
  shortcut?: string;
  danger?: boolean;
}

export interface ContextMenuContextDef {
  id: ContextMenuContextId;
  label: string;
  shortLabel: string;
  description: string;
  group: "surfaces" | "nodes";
  parentId?: ContextMenuContextId;
  /** Which inherited item IDs from ancestors actually apply to this context */
  applicableInheritedIds?: string[];
}

export const BASE_NODE_ITEM_IDS = [
  "node.bookmark",
  "node.hide",
  "node.stackOutput",
  "node.openInspector",
  "node.chainForward",
  "node.chainBackward",
  "node.link",
  "node.browseFromCard",
  "node.color",
  "node.group",
  "node.duplicate",
  "node.symlinkHere",
  "node.symlinkToFolder",
  "node.collapse",
  "node.collapseArchive",
  "node.zoom",
  "node.delete",
] as const;

export const CONTEXT_MENU_CONTEXTS: ContextMenuContextDef[] = [
  // ---- Canvas Surfaces ----
  {
    id: "pane",
    label: "Empty Canvas",
    shortLabel: "Canvas",
    description: "Right-clicking empty canvas space to create cards, run AI, or arrange the board.",
    group: "surfaces",
  },
  {
    id: "multi",
    label: "Multi-Selection",
    shortLabel: "Multi-Select",
    description: "Right-clicking when 2 or more cards are selected together.",
    group: "surfaces",
  },
  {
    id: "group",
    label: "Section Group",
    shortLabel: "Section",
    description: "Right-clicking a visual section frame.",
    group: "surfaces",
    parentId: "node",
    applicableInheritedIds: ["node.bookmark"],
  },
  {
    id: "edge",
    label: "Link / Arrow",
    shortLabel: "Link",
    description: "Right-clicking a connection arrow between cards.",
    group: "surfaces",
  },

  // ---- Nodes Hierarchy ----
  {
    id: "node",
    label: "All Nodes (Base)",
    shortLabel: "All Nodes",
    description:
      "Base right-click actions shared across canvas cards. Disabling an item here hides it on every node type unless overridden below.",
    group: "nodes",
  },
  {
    id: "function",
    label: "Meta Node",
    shortLabel: "Meta",
    description: "Transformative Select and Split cards",
    group: "nodes",
    parentId: "node",
    applicableInheritedIds: ["node.hide", "node.zoom", "node.delete"],
  },
  {
    id: "graph",
    label: "Stats Node",
    shortLabel: "Stats",
    description: "Chart or list visualization with an editor in the inspector.",
    group: "nodes",
    parentId: "node",
    applicableInheritedIds: ["node.bookmark", "node.hide", "node.stackOutput", "node.link", "node.group", "node.collapseArchive", "node.zoom", "node.delete"],
  },
  {
    id: "note",
    label: "Note Card",
    shortLabel: "Note",
    description: "Personal Markdown notes — inherits from All Nodes plus subgoal aggregator tools.",
    group: "nodes",
    parentId: "node",
    applicableInheritedIds: [
      "node.bookmark",
      "node.hide",
      "node.stackOutput",
      "node.openInspector",
      "node.chainForward",
      "node.chainBackward",
      "node.link",
      "node.browseFromCard",
      "node.color",
      "node.group",
      "node.duplicate",
      "node.symlinkHere",
      "node.symlinkToFolder",
      "node.collapse",
      "node.collapseArchive",
      "node.zoom",
      "node.delete",
    ],
  },
  {
    id: "browser",
    label: "Web / Article Card",
    shortLabel: "Web Note",
    description:
      "Wikipedia, arXiv, and clipped web cards — inherits from All Nodes plus reading, quoting, and live-web tools.",
    group: "nodes",
    parentId: "node",
    applicableInheritedIds: [
      "node.bookmark",
      "node.hide",
      "node.stackOutput",
      "node.openInspector",
      "node.chainForward",
      "node.chainBackward",
      "node.link",
      "node.browseFromCard",
      "node.color",
      "node.group",
      "node.duplicate",
      "node.symlinkHere",
      "node.symlinkToFolder",
      "node.collapse",
      "node.collapseArchive",
      "node.zoom",
      "node.delete",
    ],
  },
  {
    id: "chat",
    label: "AI Chat Card",
    shortLabel: "AI Chat",
    description:
      "AI Chat nodes — inherits from Web / Article Card & All Nodes, plus prompt and result navigation tools.",
    group: "nodes",
    parentId: "browser",
    applicableInheritedIds: [
      "node.bookmark",
      "node.hide",
      "node.stackOutput",
      "node.openInspector",
      "node.chainForward",
      "node.chainBackward",
      "node.link",
      "node.browseFromCard",
      "node.color",
      "node.group",
      "node.duplicate",
      "node.symlinkHere",
      "node.symlinkToFolder",
      "node.collapse",
      "node.collapseArchive",
      "node.zoom",
      "node.delete",
      "browser.saveForLater",
      "browser.toggleNotePanel",
      "browser.highlight",
      "browser.searchSentences",
      "browser.extractQuote",
    ],
  },
  {
    id: "pdf",
    label: "PDF Document",
    shortLabel: "PDF",
    description: "Interactive PDF cards — inherits from All Nodes plus PDF splitting tools.",
    group: "nodes",
    parentId: "node",
    applicableInheritedIds: [
      "node.bookmark",
      "node.hide",
      "node.stackOutput",
      "node.openInspector",
      "node.chainForward",
      "node.link",
      "node.color",
      "node.group",
      "node.symlinkHere",
      "node.symlinkToFolder",
      "node.collapse",
      "node.collapseArchive",
      "node.zoom",
      "node.delete",
    ],
  },
  {
    id: "image",
    label: "Image Card",
    shortLabel: "Image",
    description: "Canvas image cards — inherits standard node actions from All Nodes.",
    group: "nodes",
    parentId: "node",
    applicableInheritedIds: [
      "node.bookmark",
      "node.hide",
      "node.stackOutput",
      "node.openInspector",
      "node.chainForward",
      "node.link",
      "node.color",
      "node.group",
      "node.symlinkHere",
      "node.symlinkToFolder",
      "node.collapse",
      "node.collapseArchive",
      "node.zoom",
      "node.delete",
    ],
  },
  {
    id: "goal",
    label: "Goal / TODO Card",
    shortLabel: "Goal",
    description: "Checklist goal cards — inherits from All Nodes plus quick item creation.",
    group: "nodes",
    parentId: "node",
    applicableInheritedIds: [
      "node.bookmark",
      "node.hide",
      "node.stackOutput",
      "node.chainForward",
      "node.link",
      "node.color",
      "node.group",
      "node.symlinkHere",
      "node.symlinkToFolder",
      "node.zoom",
      "node.delete",
    ],
  },
  {
    id: "flashcard",
    label: "Flashcard Stack",
    shortLabel: "Flashcards",
    description: "3D flashcard stack nodes — inherits from All Nodes plus card & study actions.",
    group: "nodes",
    parentId: "node",
    applicableInheritedIds: [
      "node.bookmark",
      "node.hide",
      "node.stackOutput",
      "node.chainForward",
      "node.link",
      "node.color",
      "node.group",
      "node.symlinkHere",
      "node.symlinkToFolder",
      "node.collapseArchive",
      "node.zoom",
      "node.delete",
    ],
  },
  {
    id: "archive",
    label: "Archive Folder",
    shortLabel: "Archive",
    description: "Collapsible archive folders — inherits from All Nodes plus folder navigation and outputs.",
    group: "nodes",
    parentId: "node",
    applicableInheritedIds: [
      "node.bookmark",
      "node.hide",
      "node.stackOutput",
      "node.openInspector",
      "node.link",
      "node.symlinkHere",
      "node.symlinkToFolder",
      "node.collapseArchive",
      "node.zoom",
    ],
  },
  {
    id: "stack",
    label: "Research Stack",
    shortLabel: "Stack",
    description: "Layered card stacks — inherits Hide, Stack output and Delete from All Nodes plus stack actions.",
    group: "nodes",
    parentId: "node",
    applicableInheritedIds: ["node.bookmark", "node.hide", "node.stackOutput", "node.delete"],
  },
  {
    id: "symlink",
    label: "Symlink Card",
    shortLabel: "Symlink",
    description: "Live cross-canvas pointers — inherits from All Nodes plus jump-to-original actions.",
    group: "nodes",
    parentId: "node",
    applicableInheritedIds: [
      "node.bookmark",
      "node.hide",
      "node.stackOutput",
      "node.chainForward",
      "node.link",
      "node.color",
      "node.group",
      "node.collapse",
      "node.zoom",
      "node.delete",
    ],
  },
];

export const CONTEXT_MENU_ITEMS: ContextMenuItemDef[] = [
  // ---- Base Node Actions (inherited by all node types) ----
  {
    id: "node.bookmark",
    ownerContext: "node",
    label: "Bookmark / Unbookmark node",
    description: "Save a live node reference in the floating bookmark shelf",
  },
  {
    id: "node.hide",
    ownerContext: "node",
    label: "Hide / Unhide node",
    description: "Toggle Hidden: True on the card (hold ⌘ on canvas to peek hidden nodes)",
  },
  {
    id: "node.stackOutput",
    ownerContext: "node",
    label: "Hide / Show stack output",
    description: "Control whether the card exposes an output port when inside a stack",
  },
  {
    id: "node.openInspector",
    ownerContext: "node",
    label: "Open in side panel / inspector",
    description: "Open the note sheet, article reader, PDF reader, image inspector, or archive summary",
    shortcut: "↵",
  },
  {
    id: "node.chainForward",
    ownerContext: "node",
    label: "Chain follow-up note",
    description: "Spawn a linked follow-up note card to the right",
    shortcut: "Tab",
  },
  {
    id: "node.chainBackward",
    ownerContext: "node",
    label: "Chain follow-up to the left",
    description: "Spawn a linked follow-up note card to the left",
    shortcut: "⇧Tab",
  },
  {
    id: "node.link",
    ownerContext: "node",
    label: "Link to another card…",
    description: "Enter link mode to connect an arrow to another card",
    shortcut: "L",
  },
  {
    id: "node.browseFromCard",
    ownerContext: "node",
    label: "Spawn / append related page…",
    description: "Open the Research Omnibar seeded from this card",
    shortcut: "/",
  },
  {
    id: "node.color",
    ownerContext: "node",
    label: "Color swatches",
    description: "Inline card tint color picker row",
  },
  {
    id: "node.group",
    ownerContext: "node",
    label: "Wrap in / Remove from section",
    description: "Group the card into a section frame or remove it from its section",
    shortcut: "G",
  },
  {
    id: "node.duplicate",
    ownerContext: "node",
    label: "Duplicate / Clone card",
    description: "Create an independent copy of this note or source card",
  },
  {
    id: "node.symlinkHere",
    ownerContext: "node",
    label: "Create symlink here",
    description: "Spawn a live symlink pointer to this card on the current canvas",
  },
  {
    id: "node.symlinkToFolder",
    ownerContext: "node",
    label: "Symlink to folder / archive…",
    description: "Create a live symlink pointer in another folder or archive",
  },
  {
    id: "node.collapse",
    ownerContext: "node",
    label: "Collapse / Expand card",
    description: "Fold or unfold the card body on the canvas",
    shortcut: "M",
  },
  {
    id: "node.collapseArchive",
    ownerContext: "node",
    label: "Collapse into Archive note",
    description: "Fold this card into a new collapsible Archive folder",
    shortcut: "⇧G",
  },
  {
    id: "node.zoom",
    ownerContext: "node",
    label: "Zoom to card",
    description: "Center and zoom the canvas viewport onto this card",
    shortcut: "Z",
  },
  {
    id: "node.delete",
    ownerContext: "node",
    label: "Delete / Remove card",
    description: "Remove the card from the canvas",
    shortcut: "⌫",
    danger: true,
  },

  // ---- Note-specific ----
  {
    id: "note.toggleAggregator",
    ownerContext: "note",
    label: "Convert to subgoal aggregator",
    description: "Project checklist items in this note to any goal canvas's Subgoals HUD",
  },
  {
    id: "note.aggregatorMeta",
    ownerContext: "note",
    label: "Subgoal note metadata",
    description: "Open destination canvas and collapsibility settings for an aggregator note",
  },

  // ---- Web / Article-specific ----
  {
    id: "browser.cropWebFrame",
    ownerContext: "browser",
    label: "Crop live web image",
    description: "Capture a visual region of a live embedded webpage as an image card",
  },
  {
    id: "browser.saveForLater",
    ownerContext: "browser",
    label: "Save passage for later",
    description: "Save selected text as a subgoal aggregator note",
  },
  {
    id: "browser.splitWikipedia",
    ownerContext: "browser",
    label: "Split Wikipedia into chapter stack",
    description: "Break a Wikipedia article into per-chapter views inside a stack",
  },
  {
    id: "browser.toggleArticleSection",
    ownerContext: "browser",
    label: "Show full Wikipedia / chapter only",
    description: "Switch a chapter card between chapter-only and full article view",
  },
  {
    id: "browser.toggleNotePanel",
    ownerContext: "browser",
    label: "Show / Hide side summary note",
    description: "Toggle the inline side summary drawer on the browser card",
  },
  {
    id: "browser.highlight",
    ownerContext: "browser",
    label: "Highlight selected text",
    description: "Save highlighted text passages on the source card",
  },
  {
    id: "browser.searchSentences",
    ownerContext: "browser",
    label: "Search selection in sentences",
    description: "Look up real-world sentence usages for the selected text",
  },
  {
    id: "browser.extractQuote",
    ownerContext: "browser",
    label: "Extract excerpt to note",
    description: "Spawn a cited field note from the selected quote",
    shortcut: "E",
  },
  {
    id: "browser.toggleViewMode",
    ownerContext: "browser",
    label: "Switch Reader / Live Web frame",
    description: "Toggle between clean Markdown reader and live embedded webpage",
  },
  {
    id: "browser.exploreCitations",
    ownerContext: "browser",
    label: "Explore citations & references…",
    description:
      "Fetch foundational references and citing papers via OpenAlex to expand a literature tree",
  },
  {
    id: "browser.openExternalUrl",
    ownerContext: "browser",
    label: "Open original URL",
    description: "Open the source link in your external browser",
  },

  // ---- AI Chat-specific ----
  {
    id: "chat.editPrompt",
    ownerContext: "chat",
    label: "Edit Chat prompt",
    description: "Reopen and edit the prompt on this AI Chat card",
  },
  {
    id: "chat.cycleResults",
    ownerContext: "chat",
    label: "Previous / Next AI result",
    description: "Step through saved responses on a multi-result Chat card",
  },
  {
    id: "chat.deleteResult",
    ownerContext: "chat",
    label: "Delete current AI result",
    description: "Delete the active paginated result when multiple exist",
    danger: true,
  },
  {
    id: "chat.configure",
    ownerContext: "chat",
    label: "Configure Chat Nodes",
    description: "Open AI provider & Chat Node settings",
  },

  // ---- PDF-specific ----
  {
    id: "pdf.splitCurrentPage",
    ownerContext: "pdf",
    label: "Split PDF at current page",
    description: "Create a stack splitting the PDF at the current page",
  },
  {
    id: "pdf.splitPageRange",
    ownerContext: "pdf",
    label: "Split PDF by page range…",
    description: "Create custom page-range views inside a PDF stack",
  },
  {
    id: "pdf.toggleFullPdf",
    ownerContext: "pdf",
    label: "Show full PDF / page range only",
    description: "Toggle between the cropped page range and the full PDF",
  },

  // ---- Goal-specific ----
  {
    id: "goal.addSubItem",
    ownerContext: "goal",
    label: "Add sub-question item",
    description: "Append a new checklist item to this Goal node",
  },

  // ---- Flashcard-specific ----
  {
    id: "flashcard.addCard",
    ownerContext: "flashcard",
    label: "Add card to stack",
    description: "Append a new front/back card to this flashcard stack",
  },
  {
    id: "flashcard.studyTab",
    ownerContext: "flashcard",
    label: "Study in Flashcards tab",
    description: "Open the full Flashcards study mode",
    shortcut: "⌘2",
  },

  // ---- Archive-specific ----
  {
    id: "archive.zoomInside",
    ownerContext: "archive",
    label: "Zoom inside archive",
    description: "Enter this subfolder archive's spatial canvas",
  },
  {
    id: "archive.addOutput",
    ownerContext: "archive",
    label: "Add output port",
    description: "Add a new named output port to this archive card",
  },
  {
    id: "archive.unarchive",
    ownerContext: "archive",
    label: "Unarchive (restore items)",
    description: "Dissolve the archive and restore its members to the parent canvas",
    danger: true,
  },

  // ---- Stack-specific ----
  {
    id: "stack.openContents",
    ownerContext: "stack",
    label: "Open stack contents",
    description: "Enter the stack as a sub-canvas to view all member cards",
  },
  {
    id: "stack.editMeta",
    ownerContext: "stack",
    label: "Edit stack metadata",
    description: "Open the stack summary and metadata inspector",
  },
  {
    id: "stack.dissolve",
    ownerContext: "stack",
    label: "Dissolve stack",
    description: "Unpack all member cards back onto the canvas",
  },

  // ---- Symlink-specific ----
  {
    id: "symlink.jumpOriginal",
    ownerContext: "symlink",
    label: "Jump to original node",
    description: "Navigate straight to the original card in its home canvas",
    shortcut: "↵",
  },
  {
    id: "symlink.openOriginal",
    ownerContext: "symlink",
    label: "Open original in inspector",
    description: "Inspect the original card's content in the right panel",
  },

  // ---- Empty Canvas Pane ----
  {
    id: "pane.researchHarvest",
    ownerContext: "pane",
    label: "Harvest resources on topic…",
    description:
      "Open multi-source Research Harvest (Wikipedia, OpenAlex, Semantic Scholar, Books, Open PDFs, Web)",
    shortcut: "⌘⇧H",
  },
  {
    id: "pane.appendWeb",
    ownerContext: "pane",
    label: "Append Wikipedia / Web page",
    description: "Open the Research Omnibar to clip a page here",
    shortcut: "/",
  },
  {
    id: "pane.searchSentences",
    ownerContext: "pane",
    label: "Search in sentences (stacked web)",
    description: "Open In Sentence search at cursor position",
  },
  {
    id: "pane.newNote",
    ownerContext: "pane",
    label: "New note here",
    description: "Create a Markdown note card at the clicked position",
    shortcut: "N",
  },
  {
    id: "pane.newSelectFunction",
    ownerContext: "pane",
    label: "New Select Meta Node",
    description: "Select one part from a connected source",
  },
  {
    id: "pane.newSplitFunction",
    ownerContext: "pane",
    label: "New Split Function",
    description: "Create a transformative Split function here",
  },
  {
    id: "function.runSplit",
    ownerContext: "function",
    label: "Run Split function",
    description: "Run the function using its current output preview",
  },
  {
    id: "graph.openInspector",
    ownerContext: "graph",
    label: "Edit Stats",
    description: "Open Stats inspector",
  },
  {
    id: "pane.newGraph",
    ownerContext: "pane",
    label: "New Stats node",
    description: "Create a data visualization at the cursor",
  },
  {
    id: "pane.newGoal",
    ownerContext: "pane",
    label: "New goal / TODO here",
    description: "Create a checklist Goal node here",
    shortcut: "T",
  },
  {
    id: "pane.newFlashcard",
    ownerContext: "pane",
    label: "New flashcard stack here",
    description: "Create a 3D flashcard stack here",
    shortcut: "D",
  },
  {
    id: "pane.addImage",
    ownerContext: "pane",
    label: "Add image here…",
    description: "Upload an image card at the clicked position",
  },
  {
    id: "pane.addPdf",
    ownerContext: "pane",
    label: "Add PDF here…",
    description: "Upload a PDF document card at the clicked position",
  },
  {
    id: "pane.newGroup",
    ownerContext: "pane",
    label: "New section group here",
    description: "Create a visual section frame at the clicked position",
    shortcut: "G",
  },
  {
    id: "pane.newChat",
    ownerContext: "pane",
    label: "New Chat Node",
    description: "Spawn an AI Chat card here",
  },
  {
    id: "pane.newStack",
    ownerContext: "pane",
    label: "New Stack Note",
    description: "Create an empty research stack here",
  },
  {
    id: "pane.aiCommand",
    ownerContext: "pane",
    label: "AI Canvas Command…",
    description: "Ask AI to generate flashcards, notes, or checklists from this canvas",
    shortcut: "⌘J",
  },
  {
    id: "pane.aiOrganize",
    ownerContext: "pane",
    label: "Organize canvas with AI",
    description: "Open the AI Canvas Organizer",
  },
  {
    id: "pane.forceArrange",
    ownerContext: "pane",
    label: "Arrange reading tree (L→R)",
    description: "Run sequential left-to-right tree layout",
    shortcut: "A",
  },
  {
    id: "pane.tidyArrange",
    ownerContext: "pane",
    label: "Tidy grid layout",
    description: "Snap cards into a clean grid",
  },
  {
    id: "pane.fitBoard",
    ownerContext: "pane",
    label: "Fit all cards in view",
    description: "Zoom and pan to fit every visible card",
    shortcut: "F",
  },
  {
    id: "pane.toggleSubgoals",
    ownerContext: "pane",
    label: "Toggle subgoals overlay",
    description: "Show or hide the Subgoals HUD",
    shortcut: "S",
  },
  {
    id: "pane.cursorMode",
    ownerContext: "pane",
    label: "Switch Pan / Select cursor",
    description: "Toggle between Pan hand and Select marquee cursor",
  },
  {
    id: "pane.undoRedo",
    ownerContext: "pane",
    label: "Undo / Redo",
    description: "Revert or reapply recent canvas actions",
    shortcut: "⌘Z",
  },
  {
    id: "pane.settings",
    ownerContext: "pane",
    label: "Canvas & App Settings…",
    description: "Open Settings modal",
    shortcut: "⌘,",
  },

  // ---- Multi-Selection ----
  {
    id: "multi.hide",
    ownerContext: "multi",
    label: "Hide / Unhide selected cards",
    description: "Toggle Hidden: True on all selected cards (hold ⌘ to peek)",
  },
  {
    id: "multi.collapseArchive",
    ownerContext: "multi",
    label: "Collapse into Archive note",
    description: "Fold all selected cards into an Archive summary folder",
    shortcut: "⇧G",
  },
  {
    id: "multi.group",
    ownerContext: "multi",
    label: "Group into section",
    description: "Wrap selected cards inside a visual section frame",
    shortcut: "G",
  },
  {
    id: "multi.color",
    ownerContext: "multi",
    label: "Color swatches",
    description: "Apply a color tint to all selected cards",
  },
  {
    id: "multi.delete",
    ownerContext: "multi",
    label: "Delete selected cards",
    description: "Remove all selected cards from the canvas",
    shortcut: "⌫",
    danger: true,
  },

  // ---- Section Group ----
  {
    id: "group.newNote",
    ownerContext: "group",
    label: "New note inside section",
    description: "Create a new note card inside this section",
  },
  {
    id: "group.newGoal",
    ownerContext: "group",
    label: "New goal inside section",
    description: "Create a new goal checklist inside this section",
  },
  {
    id: "group.color",
    ownerContext: "group",
    label: "Color swatches",
    description: "Change the tint color of this section frame",
  },
  {
    id: "group.collapseArchive",
    ownerContext: "group",
    label: "Collapse section into Archive",
    description: "Fold this section and its cards into an Archive folder",
    shortcut: "⇧G",
  },
  {
    id: "group.fit",
    ownerContext: "group",
    label: "Fit section to contents",
    description: "Resize the section frame tightly around its member cards",
  },
  {
    id: "group.zoom",
    ownerContext: "group",
    label: "Zoom to section",
    description: "Focus viewport on this section frame",
    shortcut: "Z",
  },
  {
    id: "group.ungroup",
    ownerContext: "group",
    label: "Ungroup section (keep cards)",
    description: "Delete the frame while keeping all cards on the canvas",
    shortcut: "⌫",
    danger: true,
  },

  // ---- Link / Edge ----
  {
    id: "edge.rename",
    ownerContext: "edge",
    label: "Rename link label",
    description: "Edit the inline text label on this arrow",
  },
  {
    id: "edge.kind",
    ownerContext: "edge",
    label: "Link type picker",
    description: "Switch between Supports, Proves, Derives, Cites, Contradicts",
  },
  {
    id: "edge.reverse",
    ownerContext: "edge",
    label: "Reverse direction",
    description: "Swap source and target ends of the arrow",
  },
  {
    id: "edge.optimize",
    ownerContext: "edge",
    label: "Snap to shortest side",
    description: "Recompute the shortest anchor handles between cards",
  },
  {
    id: "edge.delete",
    ownerContext: "edge",
    label: "Delete link",
    description: "Remove this connection arrow",
    shortcut: "⌫",
    danger: true,
  },
];

export const CONTEXT_BY_ID = new Map<ContextMenuContextId, ContextMenuContextDef>(
  CONTEXT_MENU_CONTEXTS.map((c) => [c.id, c])
);

export const ITEM_BY_ID = new Map<string, ContextMenuItemDef>(
  CONTEXT_MENU_ITEMS.map((item) => [item.id, item])
);

/**
 * Returns the inheritance chain from `contextId` up to the root abstraction,
 * e.g. `["chat", "browser", "node"]`.
 */
export function getContextAncestry(
  contextId: ContextMenuContextId
): ContextMenuContextId[] {
  const chain: ContextMenuContextId[] = [];
  const seen = new Set<ContextMenuContextId>();
  let cur: ContextMenuContextId | undefined = contextId;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    chain.push(cur);
    cur = CONTEXT_BY_ID.get(cur)?.parentId;
  }
  return chain;
}

/**
 * Returns the inheritance breadcrumb from base abstraction down to `contextId`,
 * e.g. `[All Nodes (Base), Web / Article Card, AI Chat Card]`.
 */
export function getContextBreadcrumb(
  contextId: ContextMenuContextId
): ContextMenuContextDef[] {
  return getContextAncestry(contextId)
    .reverse()
    .map((id) => CONTEXT_BY_ID.get(id))
    .filter((c): c is ContextMenuContextDef => Boolean(c));
}

/**
 * Returns the child contexts directly inheriting from `parentId`.
 */
export function getChildContexts(
  parentId: ContextMenuContextId
): ContextMenuContextDef[] {
  return CONTEXT_MENU_CONTEXTS.filter((c) => c.parentId === parentId);
}

/**
 * Lists own items (defined directly on `contextId`) and applicable inherited items
 * from ancestor contexts.
 */
export function getItemsForContext(contextId: ContextMenuContextId): {
  own: ContextMenuItemDef[];
  inherited: Array<{ item: ContextMenuItemDef; fromContext: ContextMenuContextDef }>;
} {
  const ctx = CONTEXT_BY_ID.get(contextId);
  const own = CONTEXT_MENU_ITEMS.filter((item) => item.ownerContext === contextId);
  const inherited: Array<{ item: ContextMenuItemDef; fromContext: ContextMenuContextDef }> =
    [];

  if (ctx?.applicableInheritedIds) {
    for (const id of ctx.applicableInheritedIds) {
      const item = ITEM_BY_ID.get(id);
      if (!item) continue;
      const fromContext = CONTEXT_BY_ID.get(item.ownerContext);
      if (!fromContext) continue;
      inherited.push({ item, fromContext });
    }
  }

  return { own, inherited };
}

export interface ResolvedContextMenuItemState {
  visible: boolean;
  source: "own" | "inherited" | "default";
  inheritedFrom?: ContextMenuContextId;
  parentVisible: boolean;
}

/**
 * Resolves the effective visibility of `itemId` in `contextId` by walking the
 * inheritance chain (`contextId -> parent -> ... -> root`).
 */
export function resolveContextMenuItemState(
  contextId: ContextMenuContextId,
  itemId: string,
  overrides?: ContextMenuOverrides
): ResolvedContextMenuItemState {
  const ancestry = getContextAncestry(contextId);

  // Compute what the parent chain alone would resolve to (for reset-to-inherit UX)
  let parentVisible = true;
  let parentSourceId: ContextMenuContextId | undefined;
  for (let i = 1; i < ancestry.length; i++) {
    const ancestorId = ancestry[i];
    const val = overrides?.[ancestorId]?.[itemId];
    if (typeof val === "boolean") {
      parentVisible = val;
      parentSourceId = ancestorId;
      break;
    }
  }

  const ownVal = overrides?.[contextId]?.[itemId];
  if (typeof ownVal === "boolean") {
    return {
      visible: ownVal,
      source: "own",
      inheritedFrom: parentSourceId,
      parentVisible,
    };
  }

  if (parentSourceId) {
    return {
      visible: parentVisible,
      source: "inherited",
      inheritedFrom: parentSourceId,
      parentVisible,
    };
  }

  return {
    visible: true,
    source: "default",
    parentVisible: true,
  };
}

export function isContextMenuItemVisible(
  contextId: ContextMenuContextId,
  itemId: string,
  overrides?: ContextMenuOverrides
): boolean {
  return resolveContextMenuItemState(contextId, itemId, overrides).visible;
}

/**
 * Returns a new `ContextMenuOverrides` map with `(contextId, itemId)` set to `value`,
 * or cleared (reverted to inherit/default) when `value === undefined`.
 */
export function updateContextMenuOverride(
  overrides: ContextMenuOverrides | undefined,
  contextId: ContextMenuContextId,
  itemId: string,
  value: boolean | undefined
): ContextMenuOverrides {
  const next: ContextMenuOverrides = { ...(overrides || {}) };
  const bucket = { ...(next[contextId] || {}) };
  if (value === undefined) {
    delete bucket[itemId];
  } else {
    bucket[itemId] = value;
  }
  if (Object.keys(bucket).length === 0) {
    delete next[contextId];
  } else {
    next[contextId] = bucket;
  }
  return next;
}

export function countVisibleItemsInContext(
  contextId: ContextMenuContextId,
  overrides?: ContextMenuOverrides
): { visible: number; total: number; overrideCount: number } {
  const { own, inherited } = getItemsForContext(contextId);
  const all = [...own, ...inherited.map((i) => i.item)];
  let visible = 0;
  let overrideCount = 0;
  for (const item of all) {
    const state = resolveContextMenuItemState(contextId, item.id, overrides);
    if (state.visible) visible++;
    if (state.source === "own") overrideCount++;
  }
  return { visible, total: all.length, overrideCount };
}
