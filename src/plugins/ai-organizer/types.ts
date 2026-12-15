import type {
  AiOrganizeMode,
  CaseDefinition,
  CaseSessionState,
  CliProviderInfo,
  CliSettings,
} from "@/types/investigation";

export interface AiOrganizeCapabilities {
  readLinks: boolean;
  allowDeleteEdges: boolean;
  allowMoveEdges: boolean;
  allowCreateEdges: boolean;
  allowRegroup: boolean;
  allowArchive: boolean;
  /** Arrange created archives as a left-to-right output-linked chain (Archive 1 -> Archive 2 -> Archive 3) */
  chainArchives: boolean;
}

export interface AiOrganizeModeMeta {
  id: AiOrganizeMode;
  label: string;
  shortDesc: string;
  guidance: string;
  preset: Partial<AiOrganizeCapabilities>;
}

export const AI_ORGANIZE_MODES: AiOrganizeModeMeta[] = [
  {
    id: "balanced",
    label: "Balanced",
    shortDesc: "Clean arrows, group sections, L→R flow, optional archiving",
    guidance:
      "Balance clarity and structure: curate semantic arrows, form clean topical sections, arrange left-to-right, and archive only cohesive dense sub-clusters when archiving is enabled.",
    preset: {
      allowDeleteEdges: true,
      allowMoveEdges: true,
      allowCreateEdges: true,
      allowRegroup: true,
    },
  },
  {
    id: "archive-distill",
    label: "Archive & Distill",
    shortDesc: "First archive sequentially by topic, then organize into an Archive → Archive chain",
    guidance:
      "ALWAYS execute in strict 2-phase order: (1) FIRST sequentially archive distinct domain subtopics (Archive 1, then Archive 2 checking if it needs outputs/cloned sources from Archive 1, then Archive 3, etc., leaving unarchived cards on the root; NEVER symlink anything; NEVER use generic stage names like 'Personal Synthesis' or 'Active Recall'). (2) SECOND organize the post-archive root canvas cleanly left-to-right as an output-linked Archive → Archive → Archive chain plus remaining root cards.",
    preset: {
      allowDeleteEdges: true,
      allowMoveEdges: true,
      allowCreateEdges: true,
      allowRegroup: true,
      allowArchive: true,
      chainArchives: true,
    },
  },
  {
    id: "structure-sections",
    label: "Sections",
    shortDesc: "Organize into clear thematic sections without archiving",
    guidance:
      "Keep all cards visible at the top level, group them into clear thematic sections, and arrange columns into a clean left-to-right reading progression.",
    preset: {
      allowDeleteEdges: true,
      allowMoveEdges: true,
      allowCreateEdges: true,
      allowRegroup: true,
      allowArchive: false,
    },
  },
  {
    id: "links-only",
    label: "Links Only",
    shortDesc: "Audit, fix, and discover semantic arrows only",
    guidance:
      "Focus exclusively on auditing existing arrows (deleting noise, fixing directions/labels) and discovering missing high-confidence semantic connections without regrouping or archiving cards.",
    preset: {
      allowDeleteEdges: true,
      allowMoveEdges: true,
      allowCreateEdges: true,
      allowRegroup: false,
      allowArchive: false,
    },
  },
  {
    id: "study-map",
    label: "Study Map",
    shortDesc: "Order Foundations → Mechanisms → Evidence → Synthesis → Recall",
    guidance:
      "Structure the board as a progressive mastery roadmap from foundational definitions on the left, through mechanisms and primary evidence, to personal synthesis notes and active recall flashcards on the right.",
    preset: {
      allowDeleteEdges: true,
      allowMoveEdges: true,
      allowCreateEdges: true,
      allowRegroup: true,
    },
  },
];

export interface AiOrganizeRequest {
  caseDef: CaseDefinition;
  session: CaseSessionState;
  mode?: AiOrganizeMode;
  prependPrompt?: string;
  instruction?: string;
  capabilities: AiOrganizeCapabilities;
  providers: CliProviderInfo[];
  cliSettings: CliSettings;
  onProgress?: (status: string) => void;
}

export interface CardDigest {
  id: string;
  kind: "browser" | "stacked-web" | "note" | "goal" | "flashcard";
  title: string;
  bodyText: string;
  urls: string[];
  tokens: Set<string>;
  termFreq: Map<string, number>;
  goalItems?: { id: string; text: string; tokens: Set<string> }[];
}

