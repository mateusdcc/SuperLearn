import { navigateWorkspace, queueWorkspaceNavigation } from "@/lib/workspaceNavigation";
import {
  Archive,
  FilePlus2,
  Folder,
  FolderKanban,
  FolderPlus,
  HardDrive,
  ImagePlus,
  Layers,
  MessageSquareQuote,
  MousePointer2,
  Orbit,
  PanelLeft,
  PanelRight,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Target,
  Terminal,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandRoot,
  CommandSearchInput,
  CommandSeparator,
} from "@/components/ui/primitives";

export function CommandPalette() {
  const commandOpen = useInvestigationStore((s) => s.commandOpen);
  if (!commandOpen) return null;
  return <CommandPaletteBody />;
}

function CommandPaletteBody() {
  const commandOpen = useInvestigationStore((s) => s.commandOpen);
  const setCommandOpen = useInvestigationStore((s) => s.setCommandOpen);
  const cases = useInvestigationStore((s) => s.cases);
  const activeCaseId = useInvestigationStore((s) => s.activeCaseId);
  const activeArchiveId = useInvestigationStore((s) => s.activeArchiveId);
  const selectedCanvasIds = useInvestigationStore((s) => s.selectedCanvasIds);
  const createVaultFolder = useInvestigationStore((s) => s.createVaultFolder);
  const setWorkspaceMode = useInvestigationStore((s) => s.setWorkspaceMode);
  const setOmnibarOpen = useInvestigationStore((s) => s.setOmnibarOpen);
  const setSubgoalsHudOpen = useInvestigationStore((s) => s.setSubgoalsHudOpen);
  const setLeftSidebarOpen = useInvestigationStore((s) => s.setLeftSidebarOpen);
  const setRightPanelOpen = useInvestigationStore((s) => s.setRightPanelOpen);
  const setSelectedItem = useInvestigationStore((s) => s.setSelectedItem);
  const createFieldNote = useInvestigationStore((s) => s.createFieldNote);
  const createGoalNode = useInvestigationStore((s) => s.createGoalNode);
  const createFlashcardDeck = useInvestigationStore(
    (s) => s.createFlashcardDeck
  );
  const forceArrangeCanvas = useInvestigationStore((s) => s.forceArrangeCanvas);
  const undo = useInvestigationStore((s) => s.undo);
  const createGroupFromSelection = useInvestigationStore(
    (s) => s.createGroupFromSelection
  );
  const collapseSelectionIntoArchive = useInvestigationStore(
    (s) => s.collapseSelectionIntoArchive
  );
  const setCliSettingsOpen = useInvestigationStore((s) => s.setCliSettingsOpen);
  const setSettingsOpen = useInvestigationStore((s) => s.setSettingsOpen);
  const setAiOrganizeOpen = useInvestigationStore((s) => s.setAiOrganizeOpen);
  const setCanvasCursorMode = useInvestigationStore(
    (s) => s.setCanvasCursorMode
  );
  const setCaseHubOpen = useInvestigationStore((s) => s.setCaseHubOpen);
  const setVaultManagerOpen = useInvestigationStore((s) => s.setVaultManagerOpen);
  const resetActiveCase = useInvestigationStore((s) => s.resetActiveCase);

  const run = (fn: () => void) => {
    setCommandOpen(false);
    fn();
  };

  return (
    <Dialog open={commandOpen} onOpenChange={setCommandOpen}>
      <DialogContent
        className="max-w-lg overflow-hidden p-0"
        aria-describedby={undefined}
      >
        <DialogTitle className="sr-only">Command Palette</DialogTitle>
        <CommandRoot className="bg-background text-foreground">
          <CommandSearchInput placeholder="Search commands, browse pages, or switch folders..." />
          <CommandList className="max-h-[360px] overflow-y-auto p-1.5">
            <CommandEmpty className="py-8 text-center text-xs text-muted-foreground">
              No results.
            </CommandEmpty>

            <CommandGroup
              heading="Vault & Canvas"
              className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
            >
              <PaletteItem
                icon={<Search className="h-3.5 w-3.5 text-zinc-500" />}
                label="Append Wikipedia / arXiv / Web Page to Canvas"
                shortcut="/"
                onSelect={() =>
                  run(() => navigateWorkspace({ mode: "canvas" }, () => {
                    setOmnibarOpen(true, "", null, "wikipedia", null);
                  }))
                }
              />
              <PaletteItem
                icon={
                  <MessageSquareQuote className="h-3.5 w-3.5 text-sky-600" />
                }
                label="In Sentence Search (Real Usage → Stacked Web Note)"
                onSelect={() =>
                  run(() => navigateWorkspace({ mode: "canvas" }, () => {
                    setOmnibarOpen(true, "", null, "sentences", null);
                  }))
                }
              />
              <PaletteItem
                icon={<FilePlus2 className="h-3.5 w-3.5 text-zinc-500" />}
                label="New Note Card"
                shortcut="N"
                onSelect={() =>
                  run(() => {
                    createFieldNote();
                    setRightPanelOpen(true);
                  })
                }
              />
              <PaletteItem
                icon={<FolderPlus className="h-3.5 w-3.5 text-zinc-500" />}
                label="New Vault Folder (Blank Canvas)"
                onSelect={() =>
                  run(() => queueWorkspaceNavigation("Creating folder…", () => {
                    createVaultFolder(`Folder ${cases.length + 1}`);
                    setWorkspaceMode("canvas");
                    toast.success("Created new vault folder");
                  }))
                }
              />
              <PaletteItem
                icon={
                  <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-500" />
                }
                label="Open Folder Metadata & Subgoals"
                onSelect={() =>
                  run(() => {
                    if (activeArchiveId) {
                      setSelectedItem({ type: "archive", id: activeArchiveId });
                    } else {
                      setSelectedItem({ type: "folder", id: activeCaseId });
                    }
                    setRightPanelOpen(true);
                  })
                }
              />
              <PaletteItem
                icon={<Target className="h-3.5 w-3.5 text-zinc-500" />}
                label="New Goal / TODO Checklist Node"
                shortcut="T"
                onSelect={() =>
                  run(() => navigateWorkspace({ mode: "canvas" }, () => {
                    const g = createGoalNode();
                    toast.success(`Created goal "${g.title}"`);
                  }))
                }
              />
              <PaletteItem
                icon={<Layers className="h-3.5 w-3.5 text-violet-600" />}
                label="New 3D Flashcard Stack Node"
                shortcut="D"
                onSelect={() =>
                  run(() => navigateWorkspace({ mode: "canvas" }, () => {
                    const fc = createFlashcardDeck();
                    toast.success(`Created stack "${fc.title}"`);
                  }))
                }
              />
              <PaletteItem
                icon={<ImagePlus className="h-3.5 w-3.5 text-emerald-600" />}
                label="Add Image to Canvas"
                onSelect={() =>
                  run(() => navigateWorkspace({ mode: "canvas" }, () => {
                    window.dispatchEvent(new CustomEvent("superlearn:add-image"));
                  }))
                }
              />
              <PaletteItem
                icon={<Sparkles className="h-3.5 w-3.5 text-zinc-900" />}
                label="Organize Canvas with AI (Reads All Cards & Links)"
                onSelect={() =>
                  run(() => navigateWorkspace({ mode: "canvas" }, () => {
                    setAiOrganizeOpen(true);
                  }))
                }
              />
              <PaletteItem
                icon={<Orbit className="h-3.5 w-3.5 text-zinc-500" />}
                label="Arrange Sequential Reading Tree (L→R)"
                shortcut="A"
                onSelect={() =>
                  run(() => navigateWorkspace({ mode: "canvas" }, () => {
                    forceArrangeCanvas();
                    toast.success("Arranged reading tree (L→R)");
                  }))
                }
              />
              <PaletteItem
                icon={<Undo2 className="h-3.5 w-3.5 text-zinc-500" />}
                label="Undo Last Canvas Action"
                shortcut="⌘Z"
                onSelect={() =>
                  run(() => {
                    const u = undo();
                    if (u) toast.info(`Undid: ${u}`);
                  })
                }
              />
              <PaletteItem
                icon={<FolderPlus className="h-3.5 w-3.5 text-zinc-500" />}
                label="Group Selected Cards into Section"
                shortcut="G"
                onSelect={() =>
                  run(() => {
                    const grp = createGroupFromSelection(selectedCanvasIds);
                    toast.success(`Created "${grp.title}"`);
                  })
                }
              />
              <PaletteItem
                icon={<Archive className="h-3.5 w-3.5 text-amber-700" />}
                label="Collapse Selection into Archive Summary Folder"
                shortcut="⇧G"
                onSelect={() =>
                  run(() => {
                    const arch =
                      collapseSelectionIntoArchive(selectedCanvasIds);
                    if (arch) {
                      toast.success(`Collapsed into Archive "${arch.title}"`);
                    } else {
                      toast.info("Select one or more cards on the canvas first");
                    }
                  })
                }
              />
              <PaletteItem
                icon={<Layers className="h-3.5 w-3.5 text-zinc-500" />}
                label="Spatial Folder Canvas"
                shortcut="⌘1"
                onSelect={() => run(() => navigateWorkspace({ mode: "canvas" }))}
              />
              <PaletteItem
                icon={<Layers className="h-3.5 w-3.5 text-violet-600" />}
                label="Flashcards Library & Study Mode"
                shortcut="⌘2"
                onSelect={() => run(() => navigateWorkspace({ mode: "flashcards" }))}
              />
              <PaletteItem
                icon={<Target className="h-3.5 w-3.5 text-zinc-500" />}
                label="Toggle Folder Subgoals Overlay"
                shortcut="S"
                onSelect={() =>
                  run(() =>
                    setSubgoalsHudOpen(
                      !useInvestigationStore.getState().subgoalsHudOpen
                    )
                  )
                }
              />
              <PaletteItem
                icon={<PanelLeft className="h-3.5 w-3.5 text-zinc-500" />}
                label="Toggle Vault File Explorer"
                shortcut="⌘\"
                onSelect={() =>
                  run(() =>
                    setLeftSidebarOpen(
                      !useInvestigationStore.getState().leftSidebarOpen
                    )
                  )
                }
              />
              <PaletteItem
                icon={<MousePointer2 className="h-3.5 w-3.5 text-zinc-500" />}
                label="Cursor"
                shortcut={useInvestigationStore
                  .getState()
                  .appSettings.hotkeys.toggleCursor.toUpperCase()}
                onSelect={() =>
                  run(() => {
                    const cur =
                      useInvestigationStore.getState().canvasCursorMode;
                    setCanvasCursorMode(cur === "pan" ? "select" : "pan");
                  })
                }
              />
              <PaletteItem
                icon={<PanelRight className="h-3.5 w-3.5 text-zinc-500" />}
                label="Toggle Right Inspector Panel"
                onSelect={() =>
                  run(() =>
                    setRightPanelOpen(
                      !useInvestigationStore.getState().rightPanelOpen
                    )
                  )
                }
              />
            </CommandGroup>

            <CommandSeparator className="my-1 h-px bg-border" />

            <CommandGroup
              heading="System"
              className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
            >
              <PaletteItem
                icon={<Settings className="h-3.5 w-3.5 text-zinc-500" />}
                label="Settings & Preferences"
                shortcut="⌘,"
                onSelect={() => run(() => setSettingsOpen(true))}
              />
              <PaletteItem
                icon={<Terminal className="h-3.5 w-3.5 text-zinc-500" />}
                label="AI CLI Engine Settings"
                onSelect={() => run(() => setCliSettingsOpen(true))}
              />
              <PaletteItem
                icon={<HardDrive className="h-3.5 w-3.5 text-zinc-500" />}
                label="Manage / Switch Local Vaults"
                onSelect={() => run(() => setVaultManagerOpen(true, "home"))}
              />
              <PaletteItem
                icon={<FolderPlus className="h-3.5 w-3.5 text-zinc-500" />}
                label="Create New Local Vault"
                onSelect={() => run(() => setVaultManagerOpen(true, "create"))}
              />
              <PaletteItem
                icon={<FolderKanban className="h-3.5 w-3.5 text-zinc-500" />}
                label="Vault Folders & Templates"
                onSelect={() => run(() => setCaseHubOpen(true))}
              />
              <PaletteItem
                icon={<RotateCcw className="h-3.5 w-3.5 text-zinc-500" />}
                label="Reset Active Folder"
                onSelect={() =>
                  run(() => {
                    resetActiveCase();
                    toast.info("Folder reset");
                  })
                }
              />
            </CommandGroup>

            <CommandSeparator className="my-1 h-px bg-border" />

            <CommandGroup
              heading="Vault Folders"
              className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
            >
              {cases.map((c) => (
                <PaletteItem
                  key={c.id}
                  icon={<Folder className="h-3.5 w-3.5 text-zinc-500" />}
                  label={c.title}
                  onSelect={() => run(() => navigateWorkspace({ caseId: c.id, archiveId: null, mode: "canvas" }))}
                />
              ))}
            </CommandGroup>
          </CommandList>
        </CommandRoot>
      </DialogContent>
    </Dialog>
  );
}

function PaletteItem({
  icon,
  label,
  shortcut,
  onSelect,
}: {
  icon: React.ReactNode;
  label: string;
  shortcut?: string;
  onSelect: () => void;
}) {
  return (
    <CommandItem
      value={label}
      onSelect={onSelect}
      className="flex cursor-pointer items-center justify-between rounded-md px-2.5 py-2 text-xs text-foreground aria-selected:bg-zinc-100"
    >
      <span className="flex items-center gap-2.5">
        {icon}
        <span>{label}</span>
      </span>
      {shortcut && (
        <kbd className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
          {shortcut}
        </kbd>
      )}
    </CommandItem>
  );
}
