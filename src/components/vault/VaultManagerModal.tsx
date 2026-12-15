import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Layers,
  MoreVertical,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { getNoteAggregators } from "@/lib/aggregators";
import {
  getDefaultVaultsDir,
  isTauriRuntime,
  pickDirectoryDialog,
  revealInFinder,
} from "@/services/tauriBridge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  TextInput,
} from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export function VaultManagerModal() {
  const open = useInvestigationStore((s) => s.vaultManagerOpen);
  if (!open) return null;
  return <VaultManagerModalBody />;
}

function VaultManagerModalBody() {
  const open = useInvestigationStore((s) => s.vaultManagerOpen);
  const initialMode = useInvestigationStore((s) => s.vaultManagerMode);
  const setOpen = useInvestigationStore((s) => s.setVaultManagerOpen);
  const vaults = useInvestigationStore((s) => s.vaults);
  const activeVault = useInvestigationStore((s) => s.activeVault);
  const cases = useInvestigationStore((s) => s.cases);
  const sessions = useInvestigationStore((s) => s.sessions);
  const switchToVault = useInvestigationStore((s) => s.switchToVault);
  const createNewVault = useInvestigationStore((s) => s.createNewVault);
  const removeVaultEntry = useInvestigationStore((s) => s.removeVaultEntry);

  const [view, setView] = useState<"home" | "create">(initialMode || "home");
  const [vaultName, setVaultName] = useState("");
  const [locationDir, setLocationDir] = useState("");
  const [openPathDraft, setOpenPathDraft] = useState("");
  const [showManualOpen, setShowManualOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmRemoveVault, setConfirmRemoveVault] = useState<{
    id: string;
    name: string;
    path: string;
    isActive: boolean;
  } | null>(null);

  useEffect(() => {
    setView(initialMode || "home");
  }, [initialMode]);

  useEffect(() => {
    let active = true;
    getDefaultVaultsDir().then((dir) => {
      if (active && dir) setLocationDir(dir);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleBrowseLocation = async () => {
    const picked = await pickDirectoryDialog("Choose location for new SuperLearn vault");
    if (picked) {
      setLocationDir(picked);
    } else if (!isTauriRuntime()) {
      toast.info("Type a folder path directly in browser preview mode, or use the desktop app for Finder.");
    }
  };

  const handleOpenExistingFolder = async () => {
    if (isTauriRuntime()) {
      const picked = await pickDirectoryDialog("Open existing folder as SuperLearn vault");
      if (!picked) return;
      setBusy(true);
      const ok = await switchToVault(picked);
      setBusy(false);
      if (ok) {
        toast.success(`Opened vault at ${picked}`);
        setOpen(false);
      } else {
        toast.error("Could not open selected folder as vault");
      }
      return;
    }
    setShowManualOpen((v) => !v);
  };

  const handleCommitManualOpen = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = openPathDraft.trim();
    if (!trimmed) return;
    setBusy(true);
    const ok = await switchToVault(trimmed);
    setBusy(false);
    if (ok) {
      toast.success(`Opened vault "${trimmed.split("/").pop() || trimmed}"`);
      setOpen(false);
    } else {
      toast.error("Could not open vault path");
    }
  };

  const handleCreateVault = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = vaultName.trim();
    if (!cleanName) {
      toast.warning("Enter a name for your new vault.");
      return;
    }
    const cleanLoc = locationDir.trim();
    if (!cleanLoc) {
      toast.warning("Pick a location for your new vault.");
      return;
    }
    setBusy(true);
    const ok = await createNewVault(cleanName, cleanLoc);
    setBusy(false);
    if (ok) {
      toast.success(`Created vault "${cleanName}"`);
      setVaultName("");
      setOpen(false);
    } else {
      toast.error("Failed to create local vault");
    }
  };

  const handleSwitchVault = async (path: string, name: string) => {
    if (activeVault?.path === path) {
      setOpen(false);
      return;
    }
    setBusy(true);
    const ok = await switchToVault(path);
    setBusy(false);
    if (ok) {
      toast.success(`Switched to vault "${name}"`);
      setOpen(false);
    } else {
      toast.error("Could not open vault");
    }
  };

  const previewFullPath =
    locationDir && vaultName.trim()
      ? `${locationDir.replace(/\/+$/, "")}/${vaultName.trim()}`
      : locationDir || "No location selected";

  return (
    <Dialog open={open} onOpenChange={(v) => setOpen(v)}>
      <DialogContent
        className="max-w-3xl gap-0 overflow-hidden p-0"
        aria-describedby={undefined}
      >
        <DialogTitle className="sr-only">SuperLearn Vault Manager</DialogTitle>

        <div className="flex h-[460px] w-full bg-white">
          {/* Left Pane: Known Local Vaults (Obsidian style) */}
          <div className="flex w-[260px] shrink-0 flex-col border-r border-zinc-200 bg-zinc-50/90">
            <div className="flex h-11 shrink-0 items-center justify-between border-b border-zinc-200/80 px-3.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                Local Vaults
              </span>
              <span className="font-mono text-[10px] text-zinc-400">
                {vaults.length}
              </span>
            </div>

            <div className="min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-2">
              <div className="min-w-0 space-y-1">
                {vaults.map((v) => {
                  const isActive = activeVault?.id === v.id || activeVault?.path === v.path;
                  return (
                    <div
                      key={v.id}
                      data-testid={`vault-list-item-${v.id}`}
                      onClick={() => void handleSwitchVault(v.path, v.name)}
                      className={cn(
                        "group flex w-full min-w-0 max-w-full cursor-pointer items-start justify-between gap-1.5 overflow-hidden rounded-lg px-2.5 py-2 transition-colors",
                        isActive
                          ? "bg-zinc-900 text-white"
                          : "text-zinc-800 hover:bg-zinc-200/70"
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold">
                            {v.name}
                          </span>
                          {isActive && (
                            <Check className="h-3 w-3 shrink-0 text-emerald-400" />
                          )}
                        </div>
                        <p
                          className={cn(
                            "mt-0.5 truncate font-mono text-[10px]",
                            isActive ? "text-zinc-300" : "text-zinc-500"
                          )}
                          title={v.path}
                        >
                          {v.path}
                        </p>
                      </div>

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            aria-label={`Vault options for ${v.name}`}
                            onClick={(e) => e.stopPropagation()}
                            className={cn(
                              "rounded p-1 opacity-70 transition-opacity hover:opacity-100",
                              isActive
                                ? "text-zinc-300 hover:bg-white/15 hover:text-white"
                                : "text-zinc-400 hover:bg-black/10 hover:text-zinc-900"
                            )}
                          >
                            <MoreVertical className="h-3.5 w-3.5" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onSelect={() => void handleSwitchVault(v.path, v.name)}
                          >
                            <span className="flex items-center gap-2">
                              <FolderOpen className="h-3.5 w-3.5 text-zinc-500" />
                              Open vault
                            </span>
                          </DropdownMenuItem>
                          {isTauriRuntime() && (
                            <DropdownMenuItem
                              onSelect={() => {
                                void revealInFinder(v.path).catch(() =>
                                  toast.error("Could not reveal folder in Finder")
                                );
                              }}
                            >
                              <span className="flex items-center gap-2">
                                <HardDrive className="h-3.5 w-3.5 text-zinc-500" />
                                Reveal in Finder
                              </span>
                            </DropdownMenuItem>
                          )}
                          {vaults.length > 1 && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-red-600 focus:text-red-700"
                                onSelect={() => {
                                  setConfirmRemoveVault({
                                    id: v.id,
                                    name: v.name,
                                    path: v.path,
                                    isActive,
                                  });
                                }}
                              >
                                <span className="flex items-center gap-2">
                                  <Trash2 className="h-3.5 w-3.5" />
                                  Remove from list
                                </span>
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-zinc-200/80 px-3 py-2 text-[10px] text-zinc-400">
              Each vault stores its local settings in{" "}
              <code className="rounded bg-zinc-200/70 px-1 text-zinc-600">
                .superlearn/
              </code>
            </div>
          </div>

          {/* Right Pane: Branding + Quick Actions / Create Local Vault */}
          <div className="flex min-w-0 flex-1 flex-col justify-between p-7">
            <div className="flex flex-col items-center text-center">
              <div className="mb-2.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-900 text-white shadow-sm">
                <Layers className="h-6 w-6" />
              </div>
              <h2 className="text-xl font-bold tracking-tight text-zinc-950">
                SuperLearn
              </h2>
              <p className="mt-0.5 font-mono text-[11px] text-zinc-400">
                Version 0.1.0 · Local Filesystem Vaults
              </p>
            </div>

            {view === "home" ? (
              <div className="my-auto space-y-4 py-4">
                <div className="flex items-center justify-between gap-4 border-b border-zinc-100 pb-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-zinc-900">
                      Create new vault
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      Create a new physical SuperLearn vault folder with its own{" "}
                      <code className="text-[11px]">.superlearn</code> config.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setView("create")}
                    className="shrink-0"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                    Create
                  </Button>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-zinc-900">
                        Open folder as vault
                      </p>
                      <p className="mt-0.5 text-xs text-zinc-500">
                        Choose an existing folder of Markdown files or an existing SuperLearn vault.
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void handleOpenExistingFolder()}
                      className="shrink-0"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      Open
                    </Button>
                  </div>

                  {showManualOpen && (
                    <form
                      onSubmit={handleCommitManualOpen}
                      className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-2"
                    >
                      <TextInput
                        value={openPathDraft}
                        onChange={(e) => setOpenPathDraft(e.target.value)}
                        placeholder="/Users/you/Documents/MyVault"
                        className="flex-1 bg-white"
                      />
                      <Button type="submit" size="sm" disabled={busy}>
                        Open
                      </Button>
                    </form>
                  )}
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreateVault} className="my-auto space-y-4 py-2">
                <div>
                  <button
                    type="button"
                    onClick={() => setView("home")}
                    className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back
                  </button>
                  <h3 className="text-sm font-semibold text-zinc-950">
                    Create local vault
                  </h3>
                </div>

                <div className="flex items-center justify-between gap-4 border-t border-zinc-100 pt-3.5">
                  <div className="min-w-0">
                    <label
                      htmlFor="create-vault-name-input"
                      className="block text-xs font-semibold text-zinc-900"
                    >
                      Vault name
                    </label>
                    <p className="mt-0.5 text-[11px] text-zinc-500">
                      Pick a name for your new vault.
                    </p>
                  </div>
                  <TextInput
                    id="create-vault-name-input"
                    autoFocus
                    value={vaultName}
                    onChange={(e) => setVaultName(e.target.value)}
                    placeholder="Vault name"
                    className="w-52 shrink-0"
                  />
                </div>

                <div className="flex items-center justify-between gap-4 border-t border-zinc-100 pt-3.5">
                  <div className="min-w-0 flex-1">
                    <label
                      htmlFor="create-vault-location-input"
                      className="block text-xs font-semibold text-zinc-900"
                    >
                      Location
                    </label>
                    <p className="mt-0.5 truncate font-mono text-[10.5px] text-zinc-500" title={previewFullPath}>
                      {previewFullPath}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {!isTauriRuntime() && (
                      <TextInput
                        id="create-vault-location-input"
                        value={locationDir}
                        onChange={(e) => setLocationDir(e.target.value)}
                        placeholder="~/Documents"
                        className="w-36 font-mono text-[11px]"
                      />
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleBrowseLocation()}
                    >
                      Browse
                    </Button>
                  </div>
                </div>

                <div className="flex justify-center pt-2">
                  <Button type="submit" disabled={busy} className="px-6">
                    {busy ? "Creating…" : "Create"}
                  </Button>
                </div>
              </form>
            )}

            <div className="text-center font-mono text-[10px] text-zinc-400">
              {activeVault ? `Active: ${activeVault.path}` : "Ready"}
            </div>
          </div>
        </div>
      </DialogContent>
      {confirmRemoveVault && (
        <Dialog
          open={Boolean(confirmRemoveVault)}
          onOpenChange={(v) => !v && setConfirmRemoveVault(null)}
        >
          <DialogContent className="max-w-md">
            <DialogHeader>
              <div className="flex items-center gap-2 text-amber-700">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <DialogTitle className="text-zinc-950">
                  Remove vault &ldquo;{confirmRemoveVault.name}&rdquo;?
                </DialogTitle>
              </div>
              <DialogDescription className="pt-1 text-xs leading-relaxed text-zinc-600">
                This removes the vault from SuperLearn&apos;s quick list. Your files
                at <code className="text-[11px]">{confirmRemoveVault.path}</code>{" "}
                will stay on disk and can be re-opened later.
              </DialogDescription>
            </DialogHeader>
            {confirmRemoveVault.isActive && (() => {
              const aggNotes = cases.flatMap((c) =>
                (sessions[c.id]?.notes || [])
                  .filter((n) => getNoteAggregators(n).length > 0)
                  .map((n) => ({ title: n.title, folder: c.title }))
              );
              if (aggNotes.length === 0) return null;
              return (
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-[11px] text-amber-950">
                  <p className="font-semibold">
                    Active vault has {aggNotes.length} aggregator note
                    {aggNotes.length === 1 ? "" : "s"}:
                  </p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-amber-900">
                    {aggNotes.slice(0, 5).map((item, idx) => (
                      <li key={idx}>
                        {item.title} ({item.folder})
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })()}
            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setConfirmRemoveVault(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                onClick={() => {
                  const target = confirmRemoveVault;
                  setConfirmRemoveVault(null);
                  void removeVaultEntry(target.id);
                  toast.info(`Removed "${target.name}" from list (files kept on disk)`);
                }}
              >
                Remove from list
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </Dialog>
  );
}
