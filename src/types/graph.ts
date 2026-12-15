export type CardColor =
  | "white"
  | "sage"
  | "lavender"
  | "sky"
  | "yellow"
  | "rose";

export type EvidenceEdgeKind =
  | "PROVES"
  | "SUPPORTS"
  | "CONTRADICTS"
  | "DERIVES"
  | "CITES";

export interface CanvasGroup {
  id: string;
  title: string;
  color: CardColor;
  x: number;
  y: number;
  width: number;
  height: number;
  subgoalId?: string;
  archiveId?: string | null;
}

export interface CanvasCardLayout {
  hideStackOutput?: boolean;
  hidden?: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  color: CardColor;
  groupId?: string;
  collapsed?: boolean;
  viewMode?: "reader" | "live";
  notePanelOpen?: boolean;
  spawnedFromId?: string;
  spawnedSide?: "left";
  manuallyMoved?: boolean;
}

export interface EvidenceEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  manualHandles?: boolean;
  kind: EvidenceEdgeKind;
  label?: string;
}
