import type React from "react";
import { navigateWorkspace } from "@/lib/workspaceNavigation";
import {
  Archive,
  ChartColumn,
  BookOpenText,
  Compass,
  FilePlus2,
  FileText,
  FileUp,
  Folder,
  FolderKanban,
  FolderPlus,
  HardDrive,
  ImagePlus,
  Layers,
  Maximize2,
  MessageSquareQuote,
  MousePointer2,
  Orbit,
  PanelLeft,
  PanelRight,
  Redo2,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Target,
  Terminal,
  Undo2,
} from "lucide-react";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import {
  COMMAND_ACTIONS,
  formatHotkeyDisplay,
  getActionHotkey,
  runCommandAction,
  type CommandActionGroup,
  type CommandActionId,
} from "@/lib/commandActions";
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

const GROUP_LABELS: { id: CommandActionGroup; heading: string }[] = [
  { id: "search", heading: "Search & Jump" },
  { id: "create", heading: "Create & Import" },
  { id: "canvas", heading: "Canvas & Layout" },
  { id: "navigate", heading: "Navigation & Panels" },
  { id: "app", heading: "System & Vault" },
];

function iconForAction(id: CommandActionId): React.ReactNode {
  switch (id) {
    case "quickSwitcher":
      return <Compass className="h-3.5 w-3.5 text-indigo-600" />;
    case "omnibar":
      return <Search className="h-3.5 w-3.5 text-zinc-500" />;
    case "searchPdfs":
      return <BookOpenText className="h-3.5 w-3.5 text-rose-600" />;
    case "searchSentences":
      return <MessageSquareQuote className="h-3.5 w-3.5 text-sky-600" />;
    case "newNote":
      return <FilePlus2 className="h-3.5 w-3.5 text-zinc-500" />;
    case "newPdf":
      return <FileText className="h-3.5 w-3.5 text-rose-600" />;
    case "uploadPdf":
      return <FileUp className="h-3.5 w-3.5 text-rose-600" />;
    case "addImage":
      return <ImagePlus className="h-3.5 w-3.5 text-emerald-600" />;
    case "newGraph":
      return <ChartColumn className="h-3.5 w-3.5 text-indigo-600" />;
    case "newGoal":
      return <Target className="h-3.5 w-3.5 text-zinc-500" />;
    case "newFlashcard":
      return <Layers className="h-3.5 w-3.5 text-violet-600" />;
    case "newFolder":
      return <FolderPlus className="h-3.5 w-3.5 text-zinc-500" />;
    case "aiOrganize":
      return <Sparkles className="h-3.5 w-3.5 text-zinc-900" />;
    case "forceLayout":
      return <Orbit className="h-3.5 w-3.5 text-zinc-500" />;
    case "groupCards":
      return <FolderPlus className="h-3.5 w-3.5 text-zinc-500" />;
    case "collapseArchive":
      return <Archive className="h-3.5 w-3.5 text-amber-700" />;
    case "fitBoard":
      return <Maximize2 className="h-3.5 w-3.5 text-zinc-500" />;
    case "toggleCursor":
      return <MousePointer2 className="h-3.5 w-3.5 text-zinc-500" />;
    case "undo":
      return <Undo2 className="h-3.5 w-3.5 text-zinc-500" />;
    case "redo":
      return <Redo2 className="h-3.5 w-3.5 text-zinc-500" />;
    case "viewCanvas":
      return <Layers className="h-3.5 w-3.5 text-zinc-500" />;
    case "viewFlashcards":
      return <Layers className="h-3.5 w-3.5 text-violet-600" />;
    case "toggleSubgoals":
      return <Target className="h-3.5 w-3.5 text-zinc-500" />;
    case "toggleSidebar":
      return <PanelLeft className="h-3.5 w-3.5 text-zinc-500" />;
    case "toggleInspector":
      return <PanelRight className="h-3.5 w-3.5 text-zinc-500" />;
    case "openFolderMetadata":
      return <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-500" />;
    case "openSettings":
      return <Settings className="h-3.5 w-3.5 text-zinc-500" />;
    case "openVaultManager":
      return <HardDrive className="h-3.5 w-3.5 text-zinc-500" />;
    case "openCaseHub":
      return <FolderKanban className="h-3.5 w-3.5 text-zinc-500" />;
    case "openCliSettings":
      return <Terminal className="h-3.5 w-3.5 text-zinc-500" />;
    case "resetActiveCase":
      return <RotateCcw className="h-3.5 w-3.5 text-zinc-500" />;
    default:
      return <Search className="h-3.5 w-3.5 text-zinc-500" />;
  }
}

export function CommandPalette() {
  const commandOpen = useInvestigationStore((s) => s.commandOpen);
  if (!commandOpen) return null;
  return <CommandPaletteBody />;
}

function CommandPaletteBody() {
  const commandOpen = useInvestigationStore((s) => s.commandOpen);
  const setCommandOpen = useInvestigationStore((s) => s.setCommandOpen);
  const cases = useInvestigationStore((s) => s.cases);
  const appSettings = useInvestigationStore((s) => s.appSettings);
  const setVaultManagerOpen = useInvestigationStore((s) => s.setVaultManagerOpen);

  const run = (fn: () => void) => {
    setCommandOpen(false);
    fn();
  };

  return (
    <Dialog open={commandOpen} onOpenChange={setCommandOpen}>
      <DialogContent
        className="max-w-lg overflow-hidden p-0"
        aria-describedby={undefined}
        data-testid="command-palette-dialog"
      >
        <DialogTitle className="sr-only">Command Palette</DialogTitle>
        <CommandRoot className="bg-background text-foreground">
          <CommandSearchInput placeholder="Search commands, create PDF/note, or switch folders..." />
          <CommandList className="max-h-[380px] overflow-y-auto p-1.5">
            <CommandEmpty className="py-8 text-center text-xs text-muted-foreground">
              No commands match.
            </CommandEmpty>

            {GROUP_LABELS.map((grp, groupIndex) => {
              const items = COMMAND_ACTIONS.filter(
                (a) => a.group === grp.id && a.showInPalette !== false
              );
              if (items.length === 0) return null;
              return (
                <div key={grp.id}>
                  {groupIndex > 0 && (
                    <CommandSeparator className="my-1 h-px bg-border" />
                  )}
                  <CommandGroup
                    heading={grp.heading}
                    className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
                  >
                    {items.map((action) => {
                      const shortcut = formatHotkeyDisplay(
                        getActionHotkey(action.id, appSettings)
                      );
                      return (
                        <PaletteItem
                          key={action.id}
                          icon={iconForAction(action.id)}
                          label={action.label}
                          searchValue={`${action.label} ${action.description} ${action.keywords || ""}`}
                          shortcut={shortcut || undefined}
                          onSelect={() => run(() => runCommandAction(action.id))}
                        />
                      );
                    })}
                    {grp.id === "app" && (
                      <PaletteItem
                        icon={<FolderPlus className="h-3.5 w-3.5 text-zinc-500" />}
                        label="Create New Local Vault"
                        searchValue="Create New Local Vault obsidian folder"
                        onSelect={() =>
                          run(() => setVaultManagerOpen(true, "create"))
                        }
                      />
                    )}
                  </CommandGroup>
                </div>
              );
            })}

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
                  searchValue={`folder canvas ${c.title} ${c.subtitle || ""}`}
                  onSelect={() =>
                    run(() =>
                      navigateWorkspace({
                        caseId: c.id,
                        archiveId: null,
                        mode: "canvas",
                      })
                    )
                  }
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
  searchValue,
  shortcut,
  onSelect,
}: {
  icon: React.ReactNode;
  label: string;
  searchValue?: string;
  shortcut?: string;
  onSelect: () => void;
}) {
  return (
    <CommandItem
      value={searchValue || label}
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
