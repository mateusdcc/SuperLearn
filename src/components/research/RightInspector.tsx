import { useInvestigationStore } from "@/store/useInvestigationStore";
import { FieldNoteEditor } from "@/components/editor/FieldNoteEditor";
import { ArchiveNoteEditor } from "@/components/editor/ArchiveNoteEditor";
import { FolderMetadataInspector } from "@/components/research/FolderMetadataInspector";
import { SourceInspectorView } from "@/components/research/SourceInspectorView";
import { kernel } from "@/kernel";

export function RightInspector() {
  const selectedItem = useInvestigationStore((s) => s.selectedItem);
  const selectedNote = useInvestigationStore((s) =>
    s.selectedItem?.type === "note"
      ? s.getActiveSession().notes.find((n) => n.id === s.selectedItem?.id)
      : undefined
  );
  const activeSource = useInvestigationStore((s) =>
    s.selectedItem?.type === "source"
      ? s.getActiveSession().sources.find((x) => x.id === s.selectedItem?.id)
      : undefined
  );
  const selectedArchive = useInvestigationStore((s) =>
    s.selectedItem?.type === "archive"
      ? s.getActiveSession().archives.find((a) => a.id === s.selectedItem?.id)
      : undefined
  );
  const activeCaseId = useInvestigationStore((s) => s.activeCaseId);
  const setRightPanelOpen = useInvestigationStore((s) => s.setRightPanelOpen);

  if (selectedItem?.type === "folder") {
    return (
      <FolderMetadataInspector
        key={activeCaseId}
        onCollapse={() => setRightPanelOpen(false)}
      />
    );
  }

  if (selectedItem?.type === "archive" && selectedArchive) {
    return (
      <ArchiveNoteEditor
        key={selectedArchive.id}
        archive={selectedArchive}
        onCollapse={() => setRightPanelOpen(false)}
      />
    );
  }

  if (selectedItem?.type === "note" && selectedNote) {
    return (
      <FieldNoteEditor
        key={selectedNote.id}
        note={selectedNote}
        onCollapse={() => setRightPanelOpen(false)}
      />
    );
  }

  // Microkernel NodeRegistry lookup: delegate inspector rendering to the owning plugin
  if (selectedItem?.type === "image" || selectedItem?.type === "pdf") {
    const desc = kernel.nodes
      .getByEntityKind(selectedItem.type)
      .find((d) => d.InspectorComponent);
    if (desc?.InspectorComponent) {
      const PluginInspector = desc.InspectorComponent;
      return <PluginInspector entityId={selectedItem.id} />;
    }
  }

  if (selectedItem?.type === "source" && activeSource) {
    return (
      <SourceInspectorView
        key={activeSource.id}
        activeSource={activeSource}
        onCollapse={() => setRightPanelOpen(false)}
      />
    );
  }

  return (
    <FolderMetadataInspector
      key={activeCaseId}
      onCollapse={() => setRightPanelOpen(false)}
    />
  );
}
