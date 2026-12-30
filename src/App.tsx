import { runCommandAction } from "@/lib/commandActions";
import { PassageLibrary } from "@/plugins/passages/PassageLibrary";
import React, { Component, useCallback, useEffect } from "react";
import {
  Command,
  Compass,
  FolderKanban,
  HardDrive,
  Highlighter,
  MoreHorizontal,
  PanelLeft,
  PanelRight,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  SquarePen,
  Terminal,
} from "lucide-react";
import { Toaster, toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import {
  detectCliProviders,
  exportDossierMarkdown,
  isTauriRuntime,
  listenMenuActions,
  pickDirectoryDialog,
  revealInFinder,
} from "@/services/tauriBridge";
import { resolveActiveCliProvider } from "@/services/cliProvider";
import { useAppHotkeys } from "@/hooks/useAppHotkeys";
import { WorkspaceNavigationOverlay } from "@/components/WorkspaceLoading";
import { navigateWorkspace } from "@/lib/workspaceNavigation";
import { ResearchSidebar } from "@/components/research/ResearchSidebar";
import { RightInspector } from "@/components/research/RightInspector";
import { SpatialResearchCanvas } from "@/components/spatial/SpatialResearchCanvas";
import { FlashcardsView } from "@/components/flashcards/FlashcardsView";
import { WebLinkHoverPreview } from "@/components/spatial/WebLinkHoverPreview";
import { CommandPalette } from "@/components/command/CommandPalette";
import { QuickSwitcherModal } from "@/components/command/QuickSwitcherModal";
import { SettingsDialog } from "@/components/settings/SettingsDialog";
import { CliEngineDialog } from "@/components/settings/CliEngineDialog";
import { CaseHubModal } from "@/components/cases/CaseHubModal";
import { VaultManagerModal } from "@/components/vault/VaultManagerModal";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  MobileDrawer,
  MobileDrawerContent,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

class AppErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: "" };
  static getDerivedStateFromError(err: Error) {
    return { hasError: true, message: err?.message || "Unexpected UI error" };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-screen w-screen flex-col items-center justify-center gap-3 bg-white p-6 text-center">
          <p className="text-sm font-semibold text-zinc-900">
            SuperLearn recovered from an unexpected error
          </p>
          <p className="max-w-md font-mono text-xs text-zinc-500">
            {this.state.message}
          </p>
          <Button
            size="sm"
            onClick={() => this.setState({ hasError: false, message: "" })}
          >
            Recover workspace
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const activeVault = useInvestigationStore((s) => s.activeVault);
  const activeFolder = useInvestigationStore((s) => s.getActiveCase());
  const workspaceMode = useInvestigationStore(
    (s) => s.getActiveSession().workspaceMode
  );
  const activeCaseId = useInvestigationStore((s) => s.activeCaseId);
  const activeArchiveId = useInvestigationStore((s) => s.activeArchiveId);
  const activeArchiveTitle = useInvestigationStore((s) => {
    if (!s.activeArchiveId) return null;
    return (
      (s.getActiveSession().archives || []).find(
        (a) => a.id === s.activeArchiveId
      )?.title || null
    );
  });
  const flashcardCount = useInvestigationStore((s) =>
    (s.getActiveSession().flashcards || []).reduce(
      (sum, d) => sum + d.cards.length,
      0
    )
  );
  const cliProviders = useInvestigationStore((s) => s.cliProviders);
  const cliSettings = useInvestigationStore((s) => s.cliSettings);
  const leftSidebarOpen = useInvestigationStore((s) => s.leftSidebarOpen);
  const leftSidebarWidth = useInvestigationStore((s) => s.leftSidebarWidth);
  const rightPanelOpen = useInvestigationStore((s) => s.rightPanelOpen);
  const rightPanelWidth = useInvestigationStore((s) => s.rightPanelWidth);
  const setLeftSidebarOpen = useInvestigationStore((s) => s.setLeftSidebarOpen);
  const setLeftSidebarWidth = useInvestigationStore(
    (s) => s.setLeftSidebarWidth
  );
  const setRightPanelOpen = useInvestigationStore((s) => s.setRightPanelOpen);
  const setRightPanelWidth = useInvestigationStore((s) => s.setRightPanelWidth);
  const setOmnibarOpen = useInvestigationStore((s) => s.setOmnibarOpen);
  const setCliProviders = useInvestigationStore((s) => s.setCliProviders);
  const setSelectedItem = useInvestigationStore((s) => s.setSelectedItem);
  const setCommandOpen = useInvestigationStore((s) => s.setCommandOpen);
  const setQuickSwitcherOpen = useInvestigationStore(
    (s) => s.setQuickSwitcherOpen
  );
  const setSettingsOpen = useInvestigationStore((s) => s.setSettingsOpen);
  const setCliSettingsOpen = useInvestigationStore((s) => s.setCliSettingsOpen);
  const setVaultManagerOpen = useInvestigationStore(
    (s) => s.setVaultManagerOpen
  );
  const initializeVaultSystem = useInvestigationStore(
    (s) => s.initializeVaultSystem
  );
  const uiScale = useInvestigationStore((s) => s.appSettings.uiScale);
  const reduceMotion = useInvestigationStore((s) => s.appSettings.reduceMotion);
  const setCaseHubOpen = useInvestigationStore((s) => s.setCaseHubOpen);
  const mobileInspectorOpen = useInvestigationStore(
    (s) => s.mobileInspectorOpen
  );
  const setMobileInspectorOpen = useInvestigationStore(
    (s) => s.setMobileInspectorOpen
  );
  const createFieldNote = useInvestigationStore((s) => s.createFieldNote);
  const resetActiveCase = useInvestigationStore((s) => s.resetActiveCase);

  useAppHotkeys();

  useEffect(() => {
    void initializeVaultSystem();
  }, [initializeVaultSystem]);

  useEffect(() => {
    document.documentElement.style.fontSize = `${uiScale}%`;
  }, [uiScale]);

  useEffect(() => {
    document.documentElement.classList.toggle("reduce-motion", reduceMotion);
  }, [reduceMotion]);

  useEffect(() => {
    let active = true;
    detectCliProviders().then((found) => {
      if (!active) return;
      setCliProviders(found);
    });
    return () => {
      active = false;
    };
  }, [setCliProviders]);

  // Wire native macOS top menu bar events to workspace actions
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listenMenuActions(async (actionId) => {
      const store = useInvestigationStore.getState();
      switch (actionId) {
        case "open-settings":
          store.setSettingsOpen(true);
          break;
        case "manage-vaults":
          store.setVaultManagerOpen(true, "home");
          break;
        case "new-vault":
          store.setVaultManagerOpen(true, "create");
          break;
        case "open-vault": {
          if (isTauriRuntime()) {
            const picked = await pickDirectoryDialog(
              "Open existing folder as SuperLearn vault"
            );
            if (picked) {
              const ok = await store.switchToVault(picked);
              if (ok) toast.success(`Opened vault at ${picked}`);
              else toast.error("Could not open selected folder as vault");
            }
          } else {
            store.setVaultManagerOpen(true, "home");
          }
          break;
        }
        case "new-note": {
          const note = store.createFieldNote();
          store.setRightPanelOpen(true);
          toast.success(`Created "${note.title}"`);
          break;
        }
        case "new-folder":
          store.setCaseHubOpen(true);
          break;
        case "add-image":
          navigateWorkspace({ mode: "canvas" }, () => {
            window.dispatchEvent(new CustomEvent("superlearn:add-image"));
          });
          break;
        case "add-pdf":
          navigateWorkspace({ mode: "canvas" }, () => {
            window.dispatchEvent(new CustomEvent("superlearn:add-pdf"));
          });
          break;
        case "reveal-vault": {
          const vp = store.activeVault?.path;
          if (vp) {
            void revealInFinder(vp).catch(() =>
              toast.error("Could not open vault folder in Finder")
            );
          }
          break;
        }
        case "export-markdown": {
          const c = store.getActiveCase();
          const sess = store.getActiveSession();
          const md = [
            `# ${c.title}`,
            "",
            sess.folderMetadata?.description || c.thesisQuestion || "",
            "",
            "## Notes",
            ...sess.notes.flatMap((n) => [
              `### ${n.title}`,
              "",
              n.plainText,
              "",
            ]),
            "## Web Clips",
            ...sess.sources.flatMap((src) => [
              `### ${src.title}`,
              `Source: ${src.url}`,
              "",
              src.markdown,
              "",
            ]),
          ].join("\n");
          try {
            const saved = await exportDossierMarkdown(`${c.title}.md`, md);
            toast.success(`Exported to ${saved}`);
          } catch (e) {
            toast.error((e as Error).message || "Export failed");
          }
          break;
        }
        case "view-canvas":
          navigateWorkspace({ mode: "canvas" });
          break;
        case "view-flashcards":
          navigateWorkspace({ mode: "flashcards" });
          break;
        case "toggle-sidebar":
          store.setLeftSidebarOpen(!store.leftSidebarOpen);
          break;
        case "toggle-inspector":
          store.setRightPanelOpen(!store.rightPanelOpen);
          break;
        case "command-palette":
          store.setCommandOpen(!store.commandOpen);
          break;
        case "quick-switcher":
          store.setQuickSwitcherOpen(!store.quickSwitcherOpen);
          break;
        case "fit-canvas":
          navigateWorkspace({ mode: "canvas" }, () => {
            window.dispatchEvent(new CustomEvent("superlearn:fit-canvas"));
          });
          break;
        case "append-web":
          navigateWorkspace({ mode: "canvas" }, () => {
            store.setOmnibarOpen(true);
          });
          break;
        case "new-goal":
          navigateWorkspace({ mode: "canvas" }, () => {
            window.dispatchEvent(new CustomEvent("superlearn:new-goal"));
          });
          break;
        case "new-flashcard":
          navigateWorkspace({ mode: "canvas" }, () => {
            window.dispatchEvent(new CustomEvent("superlearn:new-flashcard"));
          });
          break;
        case "ai-organize":
          navigateWorkspace({ mode: "canvas" }, () => {
            store.setAiOrganizeOpen(true);
          });
          break;
        case "arrange-tree":
          navigateWorkspace({ mode: "canvas" }, () => {
            store.forceArrangeCanvas();
            window.dispatchEvent(new CustomEvent("superlearn:fit-canvas"));
            toast.success("Arranged reading tree (L→R)");
          });
          break;
        case "show-shortcuts":
          navigateWorkspace({ mode: "canvas" }, () => {
            store.setShortcutsOpen(!store.shortcutsOpen);
          });
          break;
        case "open-cli-settings":
          store.setCliSettingsOpen(true);
          break;
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  const handleStartResizeLeft = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = useInvestigationStore.getState().leftSidebarWidth;
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";

      const onMove = (ev: MouseEvent) => {
        const delta = ev.clientX - startX;
        setLeftSidebarWidth(startW + delta);
      };
      const onUp = () => {
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [setLeftSidebarWidth]
  );

  const handleStartResizeRight = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = useInvestigationStore.getState().rightPanelWidth;
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";

      const onMove = (ev: MouseEvent) => {
        const delta = startX - ev.clientX;
        setRightPanelWidth(startW + delta);
      };
      const onUp = () => {
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [setRightPanelWidth]
  );

  const openCurrentFolderMetadata = () => {
    if (activeArchiveId) {
      setSelectedItem({ type: "archive", id: activeArchiveId });
    } else {
      setSelectedItem({ type: "folder", id: activeFolder.id });
    }
    setRightPanelOpen(true);
    if (window.innerWidth < 1100) {
      setMobileInspectorOpen(true);
    }
  };

  const activeEngine = resolveActiveCliProvider(cliProviders, cliSettings);
  const canvasScopeKey = `${activeCaseId}::${activeArchiveId ?? "root"}`;

  return (
    <AppErrorBoundary>
      <TooltipProvider delayDuration={300}>
        <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
          {/* Minimalist Obsidian / Heptabase Vault Top Bar */}
          <header className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border bg-white px-2.5">
            {/* Left: File Explorer Toggle + Vault & Folder Breadcrumb */}
            <div className="flex min-w-0 items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Toggle left sidebar"
                    onClick={() => setLeftSidebarOpen(!leftSidebarOpen)}
                    className={cn(
                      leftSidebarOpen && "bg-zinc-100 text-zinc-900"
                    )}
                  >
                    <PanelLeft className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>File Explorer (⌘\)</TooltipContent>
              </Tooltip>

              <button
                type="button"
                onClick={() => setVaultManagerOpen(true, "home")}
                title={
                  activeVault
                    ? `Vault: ${activeVault.name} (${activeVault.path}) — click to switch or create`
                    : "Manage local vaults"
                }
                className="max-w-[140px] truncate rounded px-1.5 py-1 text-xs text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700"
              >
                {activeVault?.name || "Vault"}
              </button>
              <span className="text-xs text-zinc-300">/</span>

              <button
                type="button"
                onClick={() => {
                  if (activeArchiveId) {
                    navigateWorkspace({ archiveId: null, mode: "canvas" });
                  } else {
                    openCurrentFolderMetadata();
                  }
                }}
                title="Folder metadata & subgoals"
                className="max-w-[200px] truncate rounded px-1.5 py-1 text-xs font-medium text-zinc-800 transition-colors hover:bg-zinc-100 sm:max-w-[260px]"
              >
                {activeFolder.title}
              </button>

              {activeArchiveTitle && (
                <>
                  <span className="text-xs text-zinc-300">/</span>
                  <button
                    type="button"
                    onClick={openCurrentFolderMetadata}
                    className="max-w-[160px] truncate rounded bg-[#f3ead8] px-1.5 py-0.5 text-xs font-medium text-[#5e4726] hover:bg-[#eadcc0]"
                  >
                    {activeArchiveTitle}
                  </button>
                </>
              )}
            </div>

            {/* Center: Clean 2-mode switcher (Canvas | Flashcards) — instant cached switching */}
            <nav className="flex items-center gap-0.5 rounded-lg bg-zinc-100/90 p-0.5">
              <ModeTab
                active={workspaceMode === "canvas"}
                onClick={() => navigateWorkspace({ mode: "canvas" })}
                label="Canvas"
              />
              <ModeTab
                active={workspaceMode === "flashcards"}
                onClick={() => navigateWorkspace({ mode: "flashcards" })}
                label={
                  flashcardCount > 0
                    ? `Flashcards ${flashcardCount}`
                    : "Flashcards"
                }
              />
            </nav>

            {/* Right: Quiet Vault Utilities */}
            <div className="flex items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => {
                      navigateWorkspace({ mode: "canvas" }, () =>
                        setOmnibarOpen(true)
                      );
                    }}
                  >
                    <Search className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Append Wikipedia / web page (/)</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => {
                      createFieldNote();
                      setRightPanelOpen(true);
                    }}
                  >
                    <SquarePen className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>New note (N)</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Folder metadata"
                    onClick={openCurrentFolderMetadata}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {activeArchiveTitle
                    ? `Subfolder "${activeArchiveTitle}" metadata`
                    : `Folder "${activeFolder.title}" metadata & subgoals`}
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    className={cn(
                      rightPanelOpen && "bg-zinc-100 text-zinc-900"
                    )}
                    onClick={() => {
                      if (window.innerWidth < 1100) {
                        setMobileInspectorOpen(true);
                      } else {
                        setRightPanelOpen(!rightPanelOpen);
                      }
                    }}
                  >
                    <PanelRight className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Note / Metadata panel</TooltipContent>
              </Tooltip>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="icon" variant="ghost" title="More">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setCommandOpen(true)}>
                    <span className="flex items-center gap-2">
                      <Command className="h-3.5 w-3.5 text-zinc-500" />
                      Command palette
                    </span>
                    <span className="font-mono text-[10px] text-zinc-400">
                      ⌘K
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setQuickSwitcherOpen(true)}>
                    <span className="flex items-center gap-2">
                      <Compass className="h-3.5 w-3.5 text-indigo-600" />
                      Universal Quick Switcher
                    </span>
                    <span className="font-mono text-[10px] text-zinc-400">
                      ⌘O
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => runCommandAction("highlightLibrary")}>
                    <span className="flex items-center gap-2"><Highlighter className="h-3.5 w-3.5 text-amber-600" />Highlight library</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => setVaultManagerOpen(true, "home")}
                  >
                    <span className="flex items-center gap-2">
                      <HardDrive className="h-3.5 w-3.5 text-zinc-500" />
                      Manage / Switch Vaults
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setSettingsOpen(true)}>
                    <span className="flex items-center gap-2">
                      <Settings className="h-3.5 w-3.5 text-zinc-500" />
                      Settings
                    </span>
                    <span className="font-mono text-[10px] text-zinc-400">
                      ⌘,
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setCliSettingsOpen(true)}>
                    <span className="flex items-center gap-2">
                      <Terminal className="h-3.5 w-3.5 text-zinc-500" />
                      AI CLI engine
                    </span>
                    <span className="font-mono text-[10px] text-zinc-400">
                      {activeEngine.providerId || "offline"}
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setCaseHubOpen(true)}>
                    <span className="flex items-center gap-2">
                      <FolderKanban className="h-3.5 w-3.5 text-zinc-500" />
                      Vault folders
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-red-600 focus:text-red-700"
                    onSelect={() => {
                      resetActiveCase();
                      toast.info("Folder reset");
                    }}
                  >
                    <span className="flex items-center gap-2">
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset folder
                    </span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          {/* Main Vault Workspace with Resizable Left & Right Panels */}
          <main className="relative min-h-0 flex-1 overflow-hidden">
            <div className="flex h-full w-full overflow-hidden">
              {/* Resizable Collapsible Left Vault Navigator Panel */}
              {leftSidebarOpen && (
                <div
                  data-testid="left-sidebar-panel"
                  style={{ width: `${leftSidebarWidth}px` }}
                  className="relative shrink-0 bg-[#fbfbfc]"
                >
                  <ResearchSidebar />
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Resize left navigator panel"
                    onMouseDown={handleStartResizeLeft}
                    onDoubleClick={() => setLeftSidebarWidth(256)}
                    className="absolute -right-1 top-0 bottom-0 z-30 w-2 cursor-col-resize transition-colors hover:bg-zinc-400/35 active:bg-zinc-500/45"
                  />
                </div>
              )}

              {/* Cached Workspace Tabs: Canvas & Flashcards stay mounted while inside a canvas for instant switching */}
              <div className="relative min-w-0 flex-1 overflow-hidden">
                <div
                  ref={(element) => {
                    if (element) element.inert = workspaceMode !== "canvas";
                  }}
                  aria-hidden={workspaceMode !== "canvas"}
                  className={cn(
                    "absolute inset-0 z-10",
                    workspaceMode !== "canvas" &&
                      "invisible pointer-events-none opacity-0 z-0"
                  )}
                >
                  <SpatialResearchCanvas active={workspaceMode === "canvas"} />
                </div>

                <div
                  key={canvasScopeKey}
                  ref={(element) => {
                    if (element) element.inert = workspaceMode !== "flashcards";
                  }}
                  aria-hidden={workspaceMode !== "flashcards"}
                  className={cn(
                    "absolute inset-0 z-10",
                    workspaceMode !== "flashcards" &&
                      "invisible pointer-events-none opacity-0 z-0"
                  )}
                >
                  <FlashcardsView active={workspaceMode === "flashcards"} />
                </div>

                <WorkspaceNavigationOverlay />
              </div>

              {/* Resizable Collapsible Right Note / Reader / Folder Metadata Panel */}
              {rightPanelOpen && (
                <div
                  data-testid="right-inspector-panel"
                  style={{ width: `${rightPanelWidth}px` }}
                  className="relative hidden shrink-0 border-l border-border bg-white lg:block"
                >
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Resize note panel"
                    onMouseDown={handleStartResizeRight}
                    onDoubleClick={() => setRightPanelWidth(420)}
                    className="absolute -left-1 top-0 bottom-0 z-30 w-2 cursor-col-resize transition-colors hover:bg-zinc-400/35 active:bg-zinc-500/45"
                  />
                  <RightInspector />
                </div>
              )}
            </div>
          </main>

          <MobileDrawer
            open={mobileInspectorOpen}
            onOpenChange={setMobileInspectorOpen}
          >
            <MobileDrawerContent
              title="Note / Metadata"
              className="h-[82vh]"
            >
              <RightInspector />
            </MobileDrawerContent>
          </MobileDrawer>

          <CommandPalette />
          <QuickSwitcherModal />
          <PassageLibrary />
          <SettingsDialog />
          <CliEngineDialog />
          <CaseHubModal />
          <VaultManagerModal />
          <WebLinkHoverPreview />

          <Toaster
            theme="light"
            position="top-center"
            offset={48}
            toastOptions={{ className: "text-xs" }}
          />
        </div>
      </TooltipProvider>
    </AppErrorBoundary>
  );
}

function ModeTab({
  active,
  onClick,
  label,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-md px-2.5 py-1 text-xs font-medium transition-all",
        active
          ? "bg-white text-zinc-900 shadow-2xs"
          : "text-zinc-500 hover:text-zinc-800"
      )}
    >
      {label}
    </button>
  );
}

export default App;
