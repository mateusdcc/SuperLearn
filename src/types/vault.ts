import type { CanvasCardLayout, CanvasGroup, EvidenceEdge } from "./graph";
import type {
  ArchiveNodeModel,
  CanvasImageModel,
  EvidenceSource,
  FieldNote,
  FlashcardDeckNodeModel,
  FolderMetadata,
  GoalNodeModel,
  PdfNodeModel,
  ResearchSubgoal,
  SymlinkNodeModel,
} from "./nodes";
import type { WorkspaceMode } from "./settings";

export interface VaultRegistryEntry {
  id: string;
  name: string;
  path: string;
  lastOpenedAt: string;
}

export interface CaseDefinition {
  id: string;
  title: string;
  subtitle: string;
  discipline: string;
  thesisQuestion: string;
  suggestedQueries: string[];
  subgoals: ResearchSubgoal[];
  starterSources: EvidenceSource[];
  starterNotes: FieldNote[];
  starterGoals?: GoalNodeModel[];
  starterFlashcards?: FlashcardDeckNodeModel[];
  starterImages?: CanvasImageModel[];
  starterPdfs?: PdfNodeModel[];
  starterSymlinks?: SymlinkNodeModel[];
  starterEdges: EvidenceEdge[];
  starterGroups?: CanvasGroup[];
  starterLayouts?: Record<string, CanvasCardLayout>;
}

export interface CaseSessionState {
  caseId: string;
  workspaceMode: WorkspaceMode;
  subgoals: ResearchSubgoal[];
  folderMetadata?: FolderMetadata;
  sources: EvidenceSource[];
  notes: FieldNote[];
  goals: GoalNodeModel[];
  flashcards: FlashcardDeckNodeModel[];
  images: CanvasImageModel[];
  pdfs: PdfNodeModel[];
  symlinks: SymlinkNodeModel[];
  archives: ArchiveNodeModel[];
  edges: EvidenceEdge[];
  groups: CanvasGroup[];
  cardLayouts: Record<string, CanvasCardLayout>;
  lastUpdated: string;
}
