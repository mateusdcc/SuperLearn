import { navigateWorkspace, queueWorkspaceNavigation } from "@/lib/workspaceNavigation";
import { useState } from "react";
import { Folder, FolderPlus, Plus } from "lucide-react";
import { toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  ScrollArea,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  TextInput,
} from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export function CaseHubModal() {
  const open = useInvestigationStore((s) => s.caseHubOpen);
  if (!open) return null;
  return <VaultFoldersModalBody />;
}

function VaultFoldersModalBody() {
  const open = useInvestigationStore((s) => s.caseHubOpen);
  const setOpen = useInvestigationStore((s) => s.setCaseHubOpen);
  const cases = useInvestigationStore((s) => s.cases);
  const sessions = useInvestigationStore((s) => s.sessions);
  const activeCaseId = useInvestigationStore((s) => s.activeCaseId);
  const createVaultFolder = useInvestigationStore((s) => s.createVaultFolder);
  const updateFolderMetadata = useInvestigationStore(
    (s) => s.updateFolderMetadata
  );
  const setWorkspaceMode = useInvestigationStore((s) => s.setWorkspaceMode);

  const [folderName, setFolderName] = useState("");
  const [description, setDescription] = useState("");
  const [tagsRaw, setTagsRaw] = useState("");

  const handleCreateFolder = (e: React.FormEvent) => {
    e.preventDefault();
    if (folderName.trim().length < 2) {
      toast.warning("Enter a folder name.");
      return;
    }
    const cleanName = folderName.trim();
    const parsedTags = tagsRaw
      .split(/[,\s]+/)
      .map((tag) => tag.trim().replace(/^#/, ""))
      .filter(Boolean);
    setOpen(false);
    queueWorkspaceNavigation(`Creating ${cleanName}…`, () => {
      createVaultFolder(cleanName, null);
      if (description.trim() || parsedTags.length > 0) {
        updateFolderMetadata({ description: description.trim(), tags: parsedTags }, null);
      }
      setWorkspaceMode("canvas");
      toast.success(`Created folder "${cleanName}"`);
    });
    setFolderName("");
    setDescription("");
    setTagsRaw("");
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <div className="flex items-center justify-between pr-6">
            <DialogTitle>Vault Folders</DialogTitle>
            <span className="font-mono text-xs text-muted-foreground">
              {cases.length} root folder{cases.length === 1 ? "" : "s"}
            </span>
          </div>
          <DialogDescription>
            Each folder is an infinite spatial canvas with its own notes, web
            sources, nested subfolders, and metadata.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="library" className="w-full">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="library">Folders</TabsTrigger>
            <TabsTrigger value="create">
              <Plus className="h-3.5 w-3.5" />
              New folder
            </TabsTrigger>
          </TabsList>

          <TabsContent value="library" className="mt-3">
            <ScrollArea className="max-h-[380px] pr-1">
              <div className="space-y-2">
                {cases.map((c) => {
                  const isActive = c.id === activeCaseId;
                  const sess = sessions[c.id];
                  const subgoals = sess ? sess.subgoals : c.subgoals;
                  const answered = subgoals.filter(
                    (sg) => sg.answer && sg.answer.trim().length > 0
                  ).length;
                  const notesCount = sess
                    ? sess.notes.length
                    : c.starterNotes.length;
                  const sourcesCount = sess
                    ? sess.sources.length
                    : c.starterSources.length;
                  const desc =
                    sess?.folderMetadata?.description || c.thesisQuestion;

                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        navigateWorkspace({ caseId: c.id, archiveId: null, mode: "canvas" });
                      }}
                      className={cn(
                        "w-full rounded-xl border p-3.5 text-left transition-colors",
                        isActive
                          ? "border-zinc-900 bg-zinc-50"
                          : "border-border hover:bg-zinc-50/70"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-sm font-semibold text-zinc-900">
                          <Folder className="h-4 w-4 text-zinc-500" />
                          {c.title}
                        </span>
                        <span className="font-mono text-[11px] text-zinc-400">
                          {notesCount} notes · {sourcesCount} web
                        </span>
                      </div>
                      {desc && (
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-zinc-500">
                          {desc}
                        </p>
                      )}
                      <p className="mt-2 text-[11px] text-zinc-400">
                        {subgoals.length} subgoals
                        {answered > 0 ? ` · ${answered} answered` : ""}
                      </p>
                    </button>
                  );
                })}
              </div>
            </ScrollArea>
          </TabsContent>

          <TabsContent value="create" className="mt-3">
            <form onSubmit={handleCreateFolder} className="space-y-3.5">
              <div className="space-y-1">
                <label htmlFor="new-vault-folder-title" className="text-xs font-medium">
                  Folder name
                </label>
                <TextInput
                  id="new-vault-folder-title"
                  value={folderName}
                  onChange={(e) => setFolderName(e.target.value)}
                  placeholder="e.g. Neuroplasticity & Sleep, or Category Theory"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">
                  Description (optional metadata)
                </label>
                <TextInput
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Core question or purpose of this folder..."
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">
                  Tags (optional, comma-separated)
                </label>
                <TextInput
                  value={tagsRaw}
                  onChange={(e) => setTagsRaw(e.target.value)}
                  placeholder="neuroscience, sleep, reading"
                />
              </div>

              <div className="flex items-center justify-end pt-1">
                <Button type="submit">
                  <FolderPlus className="h-3.5 w-3.5" />
                  Create folder
                </Button>
              </div>
            </form>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
