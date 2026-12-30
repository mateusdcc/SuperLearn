import type { CardColor, EvidenceEdgeKind } from "./graph";

export interface CliProviderInfo {
  id: string;
  name: string;
  binary: string;
  resolved_path: string | null;
  available: boolean;
  version: string | null;
  models: string[];
  model_reasoning?: Record<string, string[]>;
  default_model?: string;
  description: string;
  invocation_hint: string;
}

export const REASONING_LEVELS = {
  none: "Off",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
  ultra: "Ultra",
  persistent: "Persistent",
  enabled: "On",
} as const;
export type ReasoningEffort = keyof typeof REASONING_LEVELS;
export function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(REASONING_LEVELS, value);
}

export interface CliSettings {
  mode: "auto" | "offline" | "custom" | "endpoint" | string;
  modelOverride: string;
  reasoningEffort?: ReasoningEffort;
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
export interface AiPromptImage {
  label: string;
  dataUrl: string;
}

