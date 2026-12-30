import type { DiscordPresenceActivity } from "@/types/discord";
import type { InvestigationStore } from "@/kernel/store/types";
import type { DiscordPresenceSettings } from "./presenceSettings";
import { getArchiveBreadcrumbPath } from "@/lib/archiveUtils";
import { resolveSymlinkTarget } from "@/lib/bookmarks";

function activityText(workspace: InvestigationStore, focusedElement: Element | null) {
  if (!workspace.activeVault || workspace.vaultManagerOpen) return { action: "Browsing vaults" };
  if (workspace.omnibarOpen) return { action: "Searching research sources" };
  const session = workspace.getActiveSession();
  if (session.workspaceMode === "flashcards") return { action: "Studying flashcards" };

  const focusedNode = focusedElement?.closest(".react-flow__node[data-id]")?.getAttribute("data-id");
  const inInspector = focusedElement?.closest("[data-presence-inspector]");
  const inspectorId = workspace.rightPanelOpen || workspace.mobileInspectorOpen ? workspace.selectedItem?.id : undefined;
  const selectedId = focusedNode || (inInspector && inspectorId) ||
    (workspace.selectedCanvasIds.length === 1 ? workspace.selectedCanvasIds[0] : inspectorId);
  const editing = !!(focusedNode || inInspector) && !!focusedElement?.closest('input, textarea, [contenteditable="true"]');

  if (selectedId) {
    const note = session.notes.find((item) => item.id === selectedId);
    if (note) return { action: editing ? "Editing a note" : "Working on a note", title: note.title };
    const pdf = session.pdfs.find((item) => item.id === selectedId);
    if (pdf) return { action: editing ? "Editing PDF notes" : "Reading a PDF", title: pdf.title };
    const source = session.sources.find((item) => item.id === selectedId);
    if (source) return { action: source.chat ? "Working with AI" : editing ? "Editing a source note" : "Reading a source", title: source.title };
    const deck = session.flashcards.find((item) => item.id === selectedId);
    if (deck) return { action: editing ? "Editing flashcards" : "Working on flashcards", title: deck.title };
    const goal = session.goals.find((item) => item.id === selectedId);
    if (goal) return { action: editing ? "Editing a checklist" : "Working on a checklist", title: goal.title };
    const graph = session.graphs.find((item) => item.id === selectedId);
    if (graph) return { action: editing ? "Editing a chart" : "Working on a chart", title: graph.title };
    const archive = session.archives.find((item) => item.id === selectedId);
    if (archive) return { action: editing ? "Editing an archive summary" : "Working on an archive", title: archive.title };
    const image = session.images.find((item) => item.id === selectedId);
    if (image) return { action: "Viewing an image", title: image.title };
    const group = session.groups.find((item) => item.id === selectedId);
    if (group) return { action: "Organizing a section", title: group.title };
    const reference = session.symlinks.find((item) => item.id === selectedId);
    if (reference) return { action: "Viewing a reference", title: reference.alias || resolveSymlinkTarget(reference, workspace.sessions)?.title };
    const transform = session.functions?.find((item) => item.id === selectedId);
    if (transform) return { action: "Working with a " + transform.kind + " node" };
  }
  return { action: "Working on a canvas" };
}

// Discord limits each line to 128 bytes. Keep complete Unicode characters.
function presenceLine(value: string, maxBytes = 128): string {
  const encoder = new TextEncoder();
  let result = "";
  let bytes = 0;
  for (const character of value.replace(/\s+/g, " ").trim()) {
    bytes += encoder.encode(character).length;
    if (bytes > maxBytes) break;
    result += character;
  }
  return result;
}

function canvasPath(workspace: InvestigationStore): string {
  const archives = getArchiveBreadcrumbPath(workspace.activeArchiveId, workspace.getActiveSession().archives);
  const titles = [workspace.getActiveCase().title, ...archives.map((archive) => archive.title)];
  const path = titles.join(" / ");
  const encoder = new TextEncoder();
  if (encoder.encode(path).length <= 128) return path;

  // Keep every canvas visible when possible, even when Discord's line limit requires abbreviated titles.
  const segmentLimit = Math.floor((128 - 3 * (titles.length - 1)) / titles.length);
  if (segmentLimit < 4) {
    return presenceLine(titles[0], 48) + " / … / " + presenceLine(titles[titles.length - 1], 70);
  }
  return titles.map((title) => encoder.encode(title).length <= segmentLimit
    ? title
    : presenceLine(title, segmentLimit - 3) + "…"
  ).join(" / ");
}

export function describeDiscordActivity(
  workspace: InvestigationStore,
  settings: DiscordPresenceSettings,
  startTimestamp: number | null,
  focusedElement: Element | null,
): DiscordPresenceActivity {
  const { action, title } = activityText(workspace, focusedElement);
  const path = workspace.activeVault && !workspace.vaultManagerOpen && settings.showCanvasName
    ? canvasPath(workspace)
    : "";
  const details = settings.showItemTitle && title ? action + ": " + title : action;
  const status = [path, settings.customStatus.trim()].filter(Boolean).join(" · ");
  return {
    details: presenceLine(details),
    state: presenceLine(status || "Researching with SuperLearn"),
    startTimestamp: settings.showElapsedTime ? startTimestamp : null,
  };
}
