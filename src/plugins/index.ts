import { kernel, type SuperLearnPlugin } from "@/kernel";
import { ensureCoreCommandsRegistered } from "@/lib/commandActions";
import { GroupSectionNode } from "@/plugins/graph/GroupSectionNode";
import { BrowserArticleNode } from "@/plugins/browser/BrowserArticleNode";
import { NoteSpatialNode } from "@/plugins/notes/NoteSpatialNode";
import { GoalChecklistNode } from "@/plugins/goals/GoalChecklistNode";
import { FlashcardStackNode } from "@/plugins/flashcards/FlashcardStackNode";
import { ArchiveSpatialNode } from "@/plugins/archives/ArchiveSpatialNode";
import { ImageSpatialNode } from "@/plugins/media/ImageSpatialNode";
import { ImageInspectorView } from "@/plugins/media/ImageInspectorView";
import { SymlinkSpatialNode } from "@/plugins/media/SymlinkSpatialNode";
import { PdfSpatialNode } from "@/plugins/pdf/PdfSpatialNode";
import { PdfInspectorView } from "@/plugins/pdf/PdfInspectorView";
import { ChatSpatialNode } from "@/components/spatial/ChatSpatialNode";
import { StackNoteNode } from "@/components/spatial/StackNoteNode";
import { SUBGOALS_AGGREGATOR_KIND } from "@/lib/aggregators";
import { countNoteTasks, flattenNoteTaskTitles, readNoteTasks } from "@/lib/noteSubgoals";

export const graphPlugin: SuperLearnPlugin = {
  manifest: {
    id: "superlearn.graph",
    name: "Spatial Graph & Section Groups",
    version: "1.0.0",
  },
  register(ctx) {
    ctx.track(
      ctx.nodes.register({
        flowType: "sectionGroup",
        entityKind: "group",
        label: "Section Group",
        Component: GroupSectionNode,
        order: 10,
        pluginId: ctx.pluginId,
      })
    );
  },
};

export const browserPlugin: SuperLearnPlugin = {
  manifest: {
    id: "superlearn.browser",
    name: "Web & Wikipedia Browser Cards",
    version: "1.0.0",
  },
  register(ctx) {
    ctx.track(
      ctx.nodes.register({
        flowType: "browserCard",
        entityKind: "source",
        label: "Web / Article Source",
        Component: BrowserArticleNode,
        order: 20,
        pluginId: ctx.pluginId,
      })
    );
  },
};

export const chatPlugin: SuperLearnPlugin = {
  manifest: {
    id: "superlearn.chat",
    name: "AI Chat Nodes",
    version: "1.0.0",
  },
  register(ctx) {
    ctx.track(
      ctx.nodes.register({
        flowType: "chatCard",
        entityKind: "source",
        label: "AI Chat Node",
        Component: ChatSpatialNode,
        order: 25,
        pluginId: ctx.pluginId,
      })
    );
  },
};

export const notesPlugin: SuperLearnPlugin = {
  manifest: {
    id: "superlearn.notes",
    name: "Rich Field Notes & Subgoal Aggregators",
    version: "1.0.0",
  },
  register(ctx) {
    ctx.track(
      ctx.nodes.register({
        flowType: "noteCard",
        entityKind: "note",
        label: "Field Note",
        Component: NoteSpatialNode,
        order: 30,
        pluginId: ctx.pluginId,
      })
    );
  },
};

export const goalsPlugin: SuperLearnPlugin = {
  manifest: {
    id: "superlearn.goals",
    name: "Goal Checklist Nodes",
    version: "1.0.0",
  },
  register(ctx) {
    ctx.track(
      ctx.nodes.register({
        flowType: "goalCard",
        entityKind: "goal",
        label: "Goal Checklist",
        Component: GoalChecklistNode,
        order: 40,
        pluginId: ctx.pluginId,
      })
    );
  },
};

export const flashcardsPlugin: SuperLearnPlugin = {
  manifest: {
    id: "superlearn.flashcards",
    name: "3D Flashcards & Study Mode",
    version: "1.0.0",
  },
  register(ctx) {
    ctx.track(
      ctx.nodes.register({
        flowType: "flashcardCard",
        entityKind: "flashcard",
        label: "Flashcard Deck",
        Component: FlashcardStackNode,
        order: 50,
        pluginId: ctx.pluginId,
      })
    );
  },
};

export const archivesPlugin: SuperLearnPlugin = {
  manifest: {
    id: "superlearn.archives",
    name: "Collapsible Archives & Research Stacks",
    version: "1.0.0",
  },
  register(ctx) {
    ctx.track(
      ctx.nodes.register({
        flowType: "archiveCard",
        entityKind: "archive",
        label: "Archive Folder",
        Component: ArchiveSpatialNode,
        order: 60,
        pluginId: ctx.pluginId,
      })
    );
    ctx.track(
      ctx.nodes.register({
        flowType: "stackCard",
        entityKind: "archive",
        label: "Research Stack",
        Component: StackNoteNode,
        order: 65,
        pluginId: ctx.pluginId,
      })
    );
  },
};

export const mediaPlugin: SuperLearnPlugin = {
  manifest: {
    id: "superlearn.media",
    name: "Images & Universal Symlinks",
    version: "1.0.0",
  },
  register(ctx) {
    ctx.track(
      ctx.nodes.register({
        flowType: "imageCard",
        entityKind: "image",
        label: "Image Card",
        Component: ImageSpatialNode,
        InspectorComponent: ImageInspectorView,
        order: 70,
        pluginId: ctx.pluginId,
      })
    );
    ctx.track(
      ctx.nodes.register({
        flowType: "symlinkCard",
        entityKind: "symlink",
        label: "Symlink Reference",
        Component: SymlinkSpatialNode,
        order: 75,
        pluginId: ctx.pluginId,
      })
    );
  },
};

export const pdfPlugin: SuperLearnPlugin = {
  manifest: {
    id: "superlearn.pdf",
    name: "Interactive PDF Documents",
    version: "1.0.0",
  },
  register(ctx) {
    ctx.track(
      ctx.nodes.register({
        flowType: "pdfCard",
        entityKind: "pdf",
        label: "PDF Document",
        Component: PdfSpatialNode,
        InspectorComponent: PdfInspectorView,
        order: 80,
        pluginId: ctx.pluginId,
      })
    );
  },
};

export const searchPlugin: SuperLearnPlugin = {
  manifest: {
    id: "superlearn.search",
    name: "Omnibar Search Providers",
    version: "1.0.0",
  },
  register(ctx) {
    ctx.track(
      ctx.search.registerTab({
        id: "wikipedia",
        label: "Wikipedia",
        placeholder: "Search Wikipedia articles across configured languages…",
        order: 10,
        isEnabled: (s) => s.searchEnabledProviders?.wikipedia !== false,
        pluginId: ctx.pluginId,
      })
    );
    ctx.track(
      ctx.search.registerTab({
        id: "sentences",
        label: "In Sentence",
        placeholder: "Search real-world sentences (Wikipedia, HN, Reddit)…",
        order: 20,
        pluginId: ctx.pluginId,
      })
    );
    ctx.track(
      ctx.search.registerTab({
        id: "pdfs",
        label: "PDFs in here",
        placeholder: "Search inside PDFs on the current canvas…",
        order: 30,
        pluginId: ctx.pluginId,
      })
    );
    ctx.track(
      ctx.search.registerTab({
        id: "arxiv",
        label: "arXiv",
        placeholder: "Search arXiv preprints…",
        order: 40,
        isEnabled: (s) => s.searchEnabledProviders?.arxiv !== false,
        pluginId: ctx.pluginId,
      })
    );
    ctx.track(
      ctx.search.registerTab({
        id: "literature",
        label: "Literature",
        placeholder: "Search scholarly publications (Europe PMC & Crossref)…",
        order: 50,
        isEnabled: (s) => s.searchEnabledProviders?.literature !== false,
        pluginId: ctx.pluginId,
      })
    );
    ctx.track(
      ctx.search.registerTab({
        id: "web",
        label: "Web",
        placeholder: "Search the web or paste any URL…",
        order: 60,
        isEnabled: (s) => s.searchEnabledProviders?.web !== false,
        pluginId: ctx.pluginId,
      })
    );
    ctx.track(
      ctx.search.registerTab({
        id: "all",
        label: "All",
        placeholder: "Search across all enabled research providers…",
        order: 70,
        pluginId: ctx.pluginId,
      })
    );
  },
};

export const aggregatorsPlugin: SuperLearnPlugin = {
  manifest: {
    id: "superlearn.aggregators",
    name: "Canvas Aggregator Extensions",
    version: "1.0.0",
    description:
      "Extensible note-to-canvas aggregators that project structured items onto any goal canvas in the vault by UID.",
  },
  register(ctx) {
    ctx.track(
      ctx.aggregators.register({
        id: SUBGOALS_AGGREGATOR_KIND,
        label: "Subgoals Aggregator",
        shortLabel: "Subgoals",
        description:
          "Projects Markdown checklist tasks from this note into any goal canvas's Subgoals HUD across the vault.",
        enableLabel: "Convert to subgoal aggregator",
        disableLabel: "Convert to regular note",
        defaultOptions: { collapsible: true },
        extractItems: (note) => readNoteTasks(note.html),
        countItems: (note) => countNoteTasks(readNoteTasks(note.html))[0],
        previewItemTitles: (note, _att, max = 4) =>
          flattenNoteTaskTitles(readNoteTasks(note.html), max),
        order: 10,
        pluginId: ctx.pluginId,
      })
    );
  },
};

export const BUILTIN_PLUGINS: SuperLearnPlugin[] = [
  graphPlugin,
  browserPlugin,
  chatPlugin,
  notesPlugin,
  aggregatorsPlugin,
  goalsPlugin,
  flashcardsPlugin,
  archivesPlugin,
  mediaPlugin,
  pdfPlugin,
  searchPlugin,
];

let pluginsBootstrapped = false;

export function bootstrapSuperLearnKernel(): void {
  if (pluginsBootstrapped) return;
  pluginsBootstrapped = true;
  ensureCoreCommandsRegistered();
  for (const plugin of BUILTIN_PLUGINS) {
    kernel.registerPlugin(plugin);
  }
  kernel.boot();
  if (typeof window !== "undefined") {
    (window as unknown as { __SUPERLEARN_KERNEL__?: typeof kernel }).__SUPERLEARN_KERNEL__ = kernel;
  }
}
