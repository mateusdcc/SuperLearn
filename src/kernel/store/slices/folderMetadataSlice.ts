import { uid } from "@/lib/utils";
import type { FolderProperty, ResearchSubgoal } from "@/types/investigation";
import { createDefaultFolderMetadata } from "../sessionHelpers";
import type { FolderMetadataSlice, StoreSliceCreator } from "../types";

export const createFolderMetadataSlice: StoreSliceCreator<FolderMetadataSlice> = (
  set,
  get,
  { pushCheckpointInternal, triggerVaultSync, updateActiveSession }
) => {
  return {
  toggleSubgoal: (subgoalId, archiveId = null) => {
    pushCheckpointInternal("toggle subgoal");
    updateActiveSession((session) => {
      if (archiveId) {
        return {
          ...session,
          archives: (session.archives || []).map((a) =>
            a.id === archiveId
              ? {
                  ...a,
                  subgoals: (a.subgoals || []).map((sg) =>
                    sg.id === subgoalId
                      ? { ...sg, completed: !sg.completed }
                      : sg
                  ),
                  updatedAt: new Date().toISOString(),
                }
              : a
          ),
        };
      }
      return {
        ...session,
        subgoals: session.subgoals.map((sg) =>
          sg.id === subgoalId ? { ...sg, completed: !sg.completed } : sg
        ),
      };
    });
  },

  addFolderSubgoal: (title, opts, archiveId = null) => {
    const clean = title.trim() || "New research subgoal";
    pushCheckpointInternal("add subgoal");
    const session = get().getActiveSession();
    const currentList = archiveId
      ? (session.archives || []).find((a) => a.id === archiveId)
          ?.subgoals || []
      : session.subgoals;
    const sg: ResearchSubgoal = {
      id: uid("sg"),
      code: `SG-${currentList.length + 1}`,
      title: clean,
      description: opts?.description?.trim() || "",
      hintQuery: opts?.hintQuery?.trim() || clean,
      completed: false,
      answer: opts?.answer?.trim() || undefined,
    };
    updateActiveSession((cur) => {
      if (archiveId) {
        return {
          ...cur,
          archives: (cur.archives || []).map((a) =>
            a.id === archiveId
              ? {
                  ...a,
                  subgoals: [...(a.subgoals || []), sg],
                  updatedAt: new Date().toISOString(),
                }
              : a
          ),
        };
      }
      return {
        ...cur,
        subgoals: [...cur.subgoals, sg],
      };
    });
    return sg;
  },

  updateFolderSubgoal: (subgoalId, patch, archiveId = null) => {
    updateActiveSession((cur) => {
      const applyPatch = (sg: ResearchSubgoal): ResearchSubgoal => {
        if (sg.id !== subgoalId) return sg;
        const next: ResearchSubgoal = { ...sg, ...patch };
        if (patch.answer !== undefined) {
          next.answer = patch.answer;
        }
        return next;
      };
      if (archiveId) {
        return {
          ...cur,
          archives: (cur.archives || []).map((a) =>
            a.id === archiveId
              ? {
                  ...a,
                  subgoals: (a.subgoals || []).map(applyPatch),
                  updatedAt: new Date().toISOString(),
                }
              : a
          ),
        };
      }
      return {
        ...cur,
        subgoals: cur.subgoals.map(applyPatch),
      };
    });
  },

  deleteFolderSubgoal: (subgoalId, archiveId = null) => {
    pushCheckpointInternal("delete subgoal");
    updateActiveSession((cur) => {
      if (archiveId) {
        return {
          ...cur,
          archives: (cur.archives || []).map((a) =>
            a.id === archiveId
              ? {
                  ...a,
                  subgoals: (a.subgoals || []).filter(
                    (sg) => sg.id !== subgoalId
                  ),
                  updatedAt: new Date().toISOString(),
                }
              : a
          ),
        };
      }
      return {
        ...cur,
        subgoals: cur.subgoals.filter((sg) => sg.id !== subgoalId),
      };
    });
  },

  updateFolderMetadata: (patch, archiveId = null) => {
    updateActiveSession((cur, caseDef) => {
      if (archiveId) {
        return {
          ...cur,
          archives: (cur.archives || []).map((a) =>
            a.id === archiveId
              ? {
                  ...a,
                  metadata: {
                    description: a.metadata?.description || "",
                    tags: a.metadata?.tags || [],
                    properties: a.metadata?.properties || [],
                    ...patch,
                  },
                  updatedAt: new Date().toISOString(),
                }
              : a
          ),
        };
      }
      const base = cur.folderMetadata || createDefaultFolderMetadata(caseDef);
      return {
        ...cur,
        folderMetadata: { ...base, ...patch },
      };
    });
  },

  addFolderProperty: (key, value, archiveId = null) => {
    const cleanKey = key.trim();
    if (!cleanKey) return;
    const prop: FolderProperty = {
      id: uid("prop"),
      key: cleanKey,
      value: value.trim(),
    };
    updateActiveSession((cur, caseDef) => {
      if (archiveId) {
        return {
          ...cur,
          archives: (cur.archives || []).map((a) => {
            if (a.id !== archiveId) return a;
            const meta = a.metadata || {
              description: "",
              tags: [],
              properties: [],
            };
            return {
              ...a,
              metadata: {
                ...meta,
                properties: [...meta.properties, prop],
              },
              updatedAt: new Date().toISOString(),
            };
          }),
        };
      }
      const base = cur.folderMetadata || createDefaultFolderMetadata(caseDef);
      return {
        ...cur,
        folderMetadata: {
          ...base,
          properties: [...base.properties, prop],
        },
      };
    });
  },

  updateFolderProperty: (propId, patch, archiveId = null) => {
    updateActiveSession((cur, caseDef) => {
      const mapProps = (props: FolderProperty[]) =>
        props.map((p) => (p.id === propId ? { ...p, ...patch } : p));
      if (archiveId) {
        return {
          ...cur,
          archives: (cur.archives || []).map((a) => {
            if (a.id !== archiveId) return a;
            const meta = a.metadata || {
              description: "",
              tags: [],
              properties: [],
            };
            return {
              ...a,
              metadata: { ...meta, properties: mapProps(meta.properties) },
              updatedAt: new Date().toISOString(),
            };
          }),
        };
      }
      const base = cur.folderMetadata || createDefaultFolderMetadata(caseDef);
      return {
        ...cur,
        folderMetadata: {
          ...base,
          properties: mapProps(base.properties),
        },
      };
    });
  },

  deleteFolderProperty: (propId, archiveId = null) => {
    updateActiveSession((cur, caseDef) => {
      if (archiveId) {
        return {
          ...cur,
          archives: (cur.archives || []).map((a) => {
            if (a.id !== archiveId) return a;
            const meta = a.metadata || {
              description: "",
              tags: [],
              properties: [],
            };
            return {
              ...a,
              metadata: {
                ...meta,
                properties: meta.properties.filter((p) => p.id !== propId),
              },
              updatedAt: new Date().toISOString(),
            };
          }),
        };
      }
      const base = cur.folderMetadata || createDefaultFolderMetadata(caseDef);
      return {
        ...cur,
        folderMetadata: {
          ...base,
          properties: base.properties.filter((p) => p.id !== propId),
        },
      };
    });
  },
  };
};
