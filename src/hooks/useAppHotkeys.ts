import { useEffect } from "react";
import { toast } from "sonner";
import { navigateWorkspace } from "@/lib/workspaceNavigation";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import {
  COMMAND_ACTIONS,
  getActionHotkey,
  isTypingEventTarget,
  matchesHotkeyEvent,
  runCommandAction,
  type CommandActionId,
} from "@/lib/commandActions";

/**
 * Single-key canvas-selection actions handled inside SpatialResearchCanvas
 * (which has direct access to ReactFlow viewport & selection state).
 * If a user rebinds one of these to a modifier combo, or triggers any other
 * registered Command Palette action, useAppHotkeys handles it globally.
 */
const CANVAS_LOCAL_SINGLE_KEYS = new Set<CommandActionId>([
  "omnibar",
  "newNote",
  "newGoal",
  "newFlashcard",
  "groupCards",
  "extractQuote",
  "cycleColor",
  "toggleCollapse",
  "linkMode",
  "fitBoard",
  "zoomCard",
  "forceLayout",
  "toggleSubgoals",
  "toggleCursor",
]);

export function useAppHotkeys() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // Do not fire shortcuts while Settings → Hotkeys is recording a new keybind
      if (document.body.dataset.recordingHotkey === "true") return;

      const store = useInvestigationStore.getState();
      const { appSettings } = store;
      const isTyping = isTypingEventTarget(e.target);

      // Keep legacy convenience chords alive unless explicitly bound to something else
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "n") {
        const hasExplicit = COMMAND_ACTIONS.some((a) =>
          matchesHotkeyEvent(e, getActionHotkey(a.id, appSettings), { isTyping })
        );
        if (!hasExplicit) {
          e.preventDefault();
          const note = store.createFieldNote();
          store.setRightPanelOpen(true);
          toast.success(`Created "${note.title}"`);
          return;
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "f") {
        const hasExplicit = COMMAND_ACTIONS.some((a) =>
          matchesHotkeyEvent(e, getActionHotkey(a.id, appSettings), { isTyping })
        );
        if (!hasExplicit) {
          e.preventDefault();
          navigateWorkspace({ mode: "canvas" }, () =>
            useInvestigationStore.getState().setOmnibarOpen(true)
          );
          return;
        }
      }

      // Check all registered Command Palette actions against their active (or customized) hotkeys
      for (const action of COMMAND_ACTIONS) {
        const combo = getActionHotkey(action.id, appSettings);
        if (!combo) continue;

        // Let SpatialResearchCanvas own single-key canvas actions when on canvas without modals
        const hasModifier = combo.includes("mod+") || combo.includes("alt+");
        if (
          !hasModifier &&
          CANVAS_LOCAL_SINGLE_KEYS.has(action.id) &&
          store.getActiveSession().workspaceMode === "canvas"
        ) {
          continue;
        }

        // Don't fire non-modifier shortcuts while a dialog/modal is open
        if (
          !hasModifier &&
          (store.commandOpen ||
            store.quickSwitcherOpen ||
            store.omnibarOpen ||
            store.settingsOpen ||
            store.aiOrganizeOpen ||
            store.aiCanvasCommandOpen ||
            store.vaultManagerOpen ||
            store.caseHubOpen)
        ) {
          continue;
        }

        // Don't hijack undo/redo inside text inputs/TipTap editors!
        if (
          (action.id === "undo" || action.id === "redo") &&
          isTyping
        ) {
          continue;
        }

        if (matchesHotkeyEvent(e, combo, { isTyping })) {
          e.preventDefault();
          e.stopImmediatePropagation();
          runCommandAction(action.id);
          return;
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
