import type { CardColor, EvidenceEdgeKind } from "./graph";

export interface CliProviderInfo {
  id: string;
  name: string;
  binary: string;
  resolved_path: string | null;
  available: boolean;
  version: string | null;
  models: string[];
  description: string;
  invocation_hint: string;
}

export interface CliSettings {
  mode: "auto" | "offline" | "custom" | "endpoint" | string;
  modelOverride: string;
  customCommand: string;
  endpoint?: string;
  apiKeyEnv?: string;
}

export interface AiOrganizeEdgeDelete {
  edgeId: string;
  reason: string;
}

export interface AiOrganizeEdgeMove {
  edgeId: string;
  source?: string;
  target?: string;
  sourceHandle?: string;
  targetHandle?: string;
  kind?: EvidenceEdgeKind;
  label?: string;
  reason: string;
}

export interface AiOrganizeEdgeCreate {
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  sourceOutputIndex?: number;
  sourceOutputLabel?: string;
  kind: EvidenceEdgeKind;
  label: string;
  reason: string;
}

export type AiOrganizeMode =
  | "balanced"
  | "archive-distill"
  | "structure-sections"
  | "links-only"
  | "study-map";

export interface AiOrganizeGroupPlan {
  id?: string;
  title: string;
  color: CardColor;
  memberIds: string[];
}

export interface AiOrganizeArchivePlan {
  id?: string;
  title: string;
  summary: string;
  outputs: string[];
  memberIds: string[];
  cloneSourceIds?: string[];
  dependsOnArchiveIds?: string[];
  reason: string;
}

export interface AiCanvasOrganizePlan {
  summary: string;
  readingFlow: string;
  engineLabel: string;
  mode?: AiOrganizeMode;
  chainArchives?: boolean;
  cardsReadCount: number;
  linksReadCount: number;
  deleteEdges: AiOrganizeEdgeDelete[];
  moveEdges: AiOrganizeEdgeMove[];
  createEdges: AiOrganizeEdgeCreate[];
  groups: AiOrganizeGroupPlan[];
  archives: AiOrganizeArchivePlan[];
  columns: string[][];
}

export interface AiOrganizeApplyResult {
  deletedEdges: number;
  movedEdges: number;
  createdEdges: number;
  groupsApplied: number;
  archivesCreated: number;
  repositionedCards: number;
}
