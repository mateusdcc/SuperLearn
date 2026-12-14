import { navigateWorkspace } from "@/lib/workspaceNavigation";
import { useHotkeys } from "react-hotkeys-hook";
import { toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";

export function useAppHotkeys() {
  useHotkeys(
    "mod+k",
    (e) => {
      e.preventDefault();
      const s = useInvestigationStore.getState();
      s.setCommandOpen(!s.commandOpen);
    },
    { enableOnFormTags: true, enableOnContentEditable: true }
  );

  useHotkeys(
    "mod+comma",
    (e) => {
      e.preventDefault();
      const s = useInvestigationStore.getState();
      s.setSettingsOpen(!s.settingsOpen);
    },
    { enableOnFormTags: true, enableOnContentEditable: true }
  );

  useHotkeys("mod+1", (e) => {
    e.preventDefault();
    navigateWorkspace({ mode: "canvas" });
  });

  useHotkeys("mod+2", (e) => {
    e.preventDefault();
    navigateWorkspace({ mode: "flashcards" });
  });

  useHotkeys("mod+shift+n", (e) => {
    e.preventDefault();
    const s = useInvestigationStore.getState();
    const note = s.createFieldNote();
    s.setRightPanelOpen(true);
    toast.success(`Created "${note.title}"`);
  });

  useHotkeys("mod+shift+f", (e) => {
    e.preventDefault();
    navigateWorkspace({ mode: "canvas" }, () => useInvestigationStore.getState().setOmnibarOpen(true));
  });

  useHotkeys("mod+\\", (e) => {
    e.preventDefault();
    const s = useInvestigationStore.getState();
    s.setLeftSidebarOpen(!s.leftSidebarOpen);
  });
}
