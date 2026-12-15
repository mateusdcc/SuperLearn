import { getVisibleCardIdSet } from "@/lib/archiveUtils";
import { computeShortestHandles } from "@/lib/shortestHandles";
import { escapeHtml, uid } from "@/lib/utils";
import type {
  AiOrganizeApplyResult,
  ArchiveNodeModel,
  ArchiveOutputPort,
  CanvasCardLayout,
  CanvasGroup,
  CardColor,
  EvidenceEdge,
  EvidenceSource,
} from "@/types/investigation";
import {
  getAbsolutePos,
  optimizeEdgesForShortestPaths,
} from "@/kernel/store/sessionHelpers";
import type { AiOrganizeSlice, StoreSliceCreator } from "@/kernel/store/types";

export const createAiOrganizeSlice: StoreSliceCreator<AiOrganizeSlice> = (
  set,
  get,
  { pushCheckpointInternal, triggerVaultSync, updateActiveSession }
) => {
  return {
  applyAiOrganizePlan: (plan, options) => {
    const applyLayout = options?.applyLayout !== false;
    const applyGroups = options?.applyGroups !== false;
    const applyArchives = options?.applyArchives !== false;

    pushCheckpointInternal("AI organize canvas");

    const result: AiOrganizeApplyResult = {
      deletedEdges: 0,
      movedEdges: 0,
      createdEdges: 0,
      groupsApplied: 0,
      archivesCreated: 0,
      repositionedCards: 0,
    };

    const archiveId = get().activeArchiveId;
    updateActiveSession((session) => {
      const visibleIds = getVisibleCardIdSet(session, archiveId);
      const allIds = [
        ...session.sources.map((s) => s.id),
        ...session.notes.map((n) => n.id),
        ...session.goals.map((g) => g.id),
        ...session.flashcards.map((f) => f.id),
        ...(session.images || []).map((i) => i.id),
        ...(session.pdfs || []).map((p) => p.id),
        ...(session.symlinks || []).map((sy) => sy.id),
      ].filter((id) => visibleIds.has(id));
      const validCardIds = new Set(allIds);
      const isCanvasGroup = (group: CanvasGroup) => (group.archiveId ?? null) === archiveId;
      const validHandles = new Set(["left", "right", "top", "bottom"]);
      const isValidHandle = (h?: string) =>
        Boolean(
          h &&
            (validHandles.has(h) ||
              h.startsWith("item-left-") ||
              h.startsWith("item-right-") ||
              h.startsWith("out-right-") ||
              h.startsWith("out-left-"))
        );

      // Capture original absolute positions of all visible cards before Phase 1
      const origAbsLayouts: Record<string, CanvasCardLayout> = {};
      for (const id of allIds) {
        const base = session.cardLayouts[id] || {
          x: 100,
          y: 100,
          width: 340,
          height: 280,
          color: "white" as CardColor,
        };
        const abs = getAbsolutePos(id, session.cardLayouts, session.groups);
        origAbsLayouts[id] = { ...base, x: abs.x, y: abs.y };
      }

      let nextEdges: EvidenceEdge[] = [...session.edges];
      let nextArchives: ArchiveNodeModel[] = [...(session.archives || [])];
      const nextSources: EvidenceSource[] = [...session.sources];
      const nextLayouts: Record<string, CanvasCardLayout> = {
        ...session.cardLayouts,
      };

      // =================================================================
      // PHASE 1: SEQUENTIAL ARCHIVE FIRST (Archive 1 -> Archive 2 -> ...)
      // Never symlinks anything. Clones sources only when requested.
      // =================================================================
      const archivedMemberIds = new Set<string>();
      const createdArchiveIds: string[] = [];
      const planArchMap = new Map<
        string,
        { id: string; outputs: ArchiveOutputPort[] }
      >();
      const sourceMap = new Map(session.sources.map((s) => [s.id, s]));

      if (
        applyArchives &&
        Array.isArray(plan.archives) &&
        plan.archives.length > 0
      ) {
        const now = new Date().toISOString();
        for (let idx = 0; idx < plan.archives.length; idx++) {
          const archPlan = plan.archives[idx];
          const members = (archPlan.memberIds || []).filter(
            (id) => validCardIds.has(id) && !archivedMemberIds.has(id)
          );
          const memberSet = new Set(members);
          const cloneSrcIds = (archPlan.cloneSourceIds || []).filter(
            (id) =>
              validCardIds.has(id) &&
              !memberSet.has(id) &&
              sourceMap.has(id)
          );

          const totalContained = members.length + cloneSrcIds.length;
          if (totalContained < 2 || members.length === 0) continue;

          const savedCards: Record<string, CanvasCardLayout> = {};
          for (const mid of members) {
            archivedMemberIds.add(mid);
            const orig = origAbsLayouts[mid];
            if (orig) savedCards[mid] = { ...orig, groupId: undefined };
          }

          // Clone any sources needed from an earlier archive (zero symlinks!)
          const clonedMemberIds: string[] = [];
          for (const srcId of cloneSrcIds) {
            const orig = sourceMap.get(srcId);
            if (!orig) continue;
            const cloned: EvidenceSource = {
              ...JSON.parse(JSON.stringify(orig)),
              id: uid("src"),
              clippedAt: now,
            };
            nextSources.push(cloned);
            clonedMemberIds.push(cloned.id);
          }

          const archiveMemberIds = [...members, ...clonedMemberIds];

          // Arrange the inside of this archive neatly: sources on the left, notes/other on the right
          const innerSources: string[] = [];
          const innerOthers: string[] = [];
          for (const mid of archiveMemberIds) {
            if (sourceMap.has(mid) || clonedMemberIds.includes(mid)) {
              innerSources.push(mid);
            } else {
              innerOthers.push(mid);
            }
          }
          let srcY = 64;
          for (const sid of innerSources) {
            const base = origAbsLayouts[sid] || {
              x: 64,
              y: srcY,
              width: 400,
              height: 360,
              color: "white" as CardColor,
            };
            nextLayouts[sid] = {
              ...base,
              groupId: undefined,
              x: 64,
              y: srcY,
              manuallyMoved: false,
            };
            srcY += (base.collapsed ? 86 : base.height) + 42;
          }
          let othY = 64;
          const rightColX = innerSources.length > 0 ? 540 : 64;
          for (const oid of innerOthers) {
            const base = origAbsLayouts[oid] || {
              x: rightColX,
              y: othY,
              width: 340,
              height: 280,
              color: "sage" as CardColor,
            };
            nextLayouts[oid] = {
              ...base,
              groupId: undefined,
              x: rightColX,
              y: othY,
              manuallyMoved: false,
            };
            othY += (base.collapsed ? 86 : base.height) + 42;
          }

          const newArchId = uid("arch");
          const outputs: ArchiveOutputPort[] = (
            archPlan.outputs && archPlan.outputs.length > 0
              ? archPlan.outputs
              : ["Key synthesis"]
          )
            .slice(0, 5)
            .map((label) => ({
              id: uid("out"),
              label: label.trim().slice(0, 48) || "Key takeaway",
            }));

          const cleanSummary = (archPlan.summary || archPlan.reason || "")
            .trim()
            .slice(0, 1200);
          const summaryHtml = cleanSummary
            ? `<p>${escapeHtml(cleanSummary)}</p>`
            : `<p>Summary of ${escapeHtml(archPlan.title || "topic")} (${archiveMemberIds.length} items).</p>`;

          const boundaryEdges = nextEdges.filter(
            (e) =>
              (memberSet.has(e.source) && !memberSet.has(e.target)) ||
              (!memberSet.has(e.source) && memberSet.has(e.target))
          );

          const newArch: ArchiveNodeModel = {
            id: newArchId,
            title: (archPlan.title || "Archived Topic").trim().slice(0, 56),
            html: summaryHtml,
            plainText:
              cleanSummary ||
              `Summary of ${archPlan.title || "topic"} (${archiveMemberIds.length} items).`,
            outputs,
            showInheritedOutputs: true,
            memberIds: archiveMemberIds,
            parentArchiveId: archiveId,
            subgoals: [],
            metadata: {
              description: cleanSummary,
              tags: ["ai-archived"],
              properties: [],
            },
            originalLayout: {
              cards: savedCards,
              groups: [],
              connections: boundaryEdges,
            },
            createdAt: now,
            updatedAt: now,
          };

          const archHeight = Math.max(260, 220 + outputs.length * 34);
          const archLayout: CanvasCardLayout = {
            x: 64 + createdArchiveIds.length * 520,
            y: 88,
            width: 380,
            height: archHeight,
            color: "white",
            manuallyMoved: false,
          };
          nextLayouts[newArchId] = archLayout;
          origAbsLayouts[newArchId] = archLayout;

          // Rewire boundary edges to the newly created archive node
          const rewiredEdges: EvidenceEdge[] = [];
          const seenBoundaryPairs = new Set<string>();
          for (const e of nextEdges) {
            const srcIn = memberSet.has(e.source);
            const tgtIn = memberSet.has(e.target);
            if (srcIn && !tgtIn) {
              const key = `${newArchId}->${e.target}`;
              if (newArchId !== e.target && !seenBoundaryPairs.has(key)) {
                seenBoundaryPairs.add(key);
                rewiredEdges.push({
                  ...e,
                  source: newArchId,
                  sourceHandle: outputs[0]
                    ? `out-right-${outputs[0].id}`
                    : "right",
                  manualHandles: false,
                });
              }
            } else if (!srcIn && tgtIn) {
              const key = `${e.source}->${newArchId}`;
              if (e.source !== newArchId && !seenBoundaryPairs.has(key)) {
                seenBoundaryPairs.add(key);
                rewiredEdges.push({
                  ...e,
                  target: newArchId,
                  targetHandle: "left",
                  manualHandles: false,
                });
              }
            } else {
              rewiredEdges.push(e);
            }
          }
          nextEdges = rewiredEdges;

          if (archiveId) {
            nextArchives = nextArchives.map((a) =>
              a.id === archiveId
                ? {
                    ...a,
                    memberIds: [
                      ...a.memberIds.filter((mid) => !memberSet.has(mid)),
                      newArchId,
                    ],
                  }
                : a
            );
          }

          nextArchives.push(newArch);
          createdArchiveIds.push(newArchId);
          if (archPlan.id) {
            planArchMap.set(archPlan.id, { id: newArchId, outputs });
          }
          planArchMap.set(`plan-arch-${idx + 1}`, { id: newArchId, outputs });
          result.archivesCreated++;
        }
      }

      // =================================================================
      // PHASE 2: ORGANIZE THE POST-ARCHIVE ROOT CANVAS (SECOND!)
      // Root items = [...createdArchives, ...remainingUnarchivedCards]
      // =================================================================
      const existingVisibleArchiveIds = (session.archives || [])
        .filter((a) => visibleIds.has(a.id) && !archivedMemberIds.has(a.id))
        .map((a) => a.id);
      for (const aid of existingVisibleArchiveIds) {
        if (!origAbsLayouts[aid]) {
          const base = session.cardLayouts[aid] || {
            x: 160,
            y: 120,
            width: 380,
            height: 280,
            color: "white" as CardColor,
          };
          const abs = getAbsolutePos(aid, session.cardLayouts, session.groups);
          origAbsLayouts[aid] = { ...base, x: abs.x, y: abs.y };
        }
      }

      const postArchiveRootIds = [
        ...createdArchiveIds,
        ...existingVisibleArchiveIds,
        ...allIds.filter((id) => !archivedMemberIds.has(id)),
      ];
      const postArchiveRootSet = new Set(postArchiveRootIds);
      const createdArchiveSet = new Set(createdArchiveIds);

      const resolveId = (id: string) => planArchMap.get(id)?.id ?? id;
      const isPostArchiveRootEdge = ({ source, target }: EvidenceEdge) =>
        postArchiveRootSet.has(source) && postArchiveRootSet.has(target);

      // 2A. Delete AI-selected arrows on the root canvas
      const deleteSet = new Set(plan.deleteEdges.map((d) => d.edgeId));
      const afterDeleteEdges: EvidenceEdge[] = [];
      for (const edge of nextEdges) {
        if (isPostArchiveRootEdge(edge) && deleteSet.has(edge.id)) {
          result.deletedEdges++;
        } else {
          afterDeleteEdges.push(edge);
        }
      }
      nextEdges = afterDeleteEdges;

      // 2B. Move / retarget / re-side / relabel AI-selected arrows
      const moveById = new Map(plan.moveEdges.map((m) => [m.edgeId, m]));
      const aiExplicitHandleEdgeIds = new Set<string>();
      nextEdges = nextEdges.map((edge) => {
        const mv = moveById.get(edge.id);
        if (!mv || !isPostArchiveRootEdge(edge)) return edge;
        const resolvedSrc = mv.source ? resolveId(mv.source) : edge.source;
        const resolvedTgt = mv.target ? resolveId(mv.target) : edge.target;
        const nextSource = postArchiveRootSet.has(resolvedSrc)
          ? resolvedSrc
          : edge.source;
        const nextTarget = postArchiveRootSet.has(resolvedTgt)
          ? resolvedTgt
          : edge.target;
        if (nextSource === nextTarget) return edge;

        const explicitSH = isValidHandle(mv.sourceHandle)
          ? mv.sourceHandle
          : undefined;
        const explicitTH = isValidHandle(mv.targetHandle)
          ? mv.targetHandle
          : undefined;
        if (explicitSH || explicitTH) {
          aiExplicitHandleEdgeIds.add(edge.id);
        }

        result.movedEdges++;
        return {
          ...edge,
          source: nextSource,
          target: nextTarget,
          sourceHandle: explicitSH ?? edge.sourceHandle,
          targetHandle: explicitTH ?? edge.targetHandle,
          manualHandles:
            explicitSH || explicitTH ? true : edge.manualHandles,
          kind: mv.kind ?? edge.kind,
          label: mv.label !== undefined ? mv.label : edge.label,
        };
      });

      // 2C. Create AI-proposed Archive Output -> Archive & Semantic arrows
      for (const cr of plan.createEdges) {
        const planArchInfo = planArchMap.get(cr.source);
        const resolvedSrc = resolveId(cr.source);
        const resolvedTgt = resolveId(cr.target);
        if (
          !postArchiveRootSet.has(resolvedSrc) ||
          !postArchiveRootSet.has(resolvedTgt) ||
          resolvedSrc === resolvedTgt
        ) {
          continue;
        }

        // Resolve exact archive output handle if source is a newly created archive
        let resolvedSourceHandle: string | undefined = isValidHandle(cr.sourceHandle)
          ? cr.sourceHandle
          : undefined;
        if (planArchInfo && planArchInfo.outputs.length > 0) {
          let matchedOut: ArchiveOutputPort | undefined;
          if (cr.sourceOutputLabel) {
            const want = cr.sourceOutputLabel.trim().toLowerCase();
            matchedOut = planArchInfo.outputs.find(
              (o) => o.label.trim().toLowerCase() === want
            );
          }
          if (!matchedOut && typeof cr.sourceOutputIndex === "number") {
            matchedOut =
              planArchInfo.outputs[
                Math.max(
                  0,
                  Math.min(planArchInfo.outputs.length - 1, cr.sourceOutputIndex)
                )
              ];
          }
          matchedOut = matchedOut || planArchInfo.outputs[0];
          resolvedSourceHandle = `out-right-${matchedOut.id}`;
        }

        const explicitTH = isValidHandle(cr.targetHandle)
          ? cr.targetHandle
          : undefined;

        const existingIdx = nextEdges.findIndex(
          (e) => e.source === resolvedSrc && e.target === resolvedTgt
        );
        if (existingIdx !== -1) {
          // Upgrade existing rewired boundary edge with the AI's matched output handle & label
          if (planArchInfo && resolvedSourceHandle) {
            nextEdges[existingIdx] = {
              ...nextEdges[existingIdx],
              sourceHandle: resolvedSourceHandle,
              targetHandle: explicitTH ?? "left",
              kind: cr.kind,
              label: cr.label || nextEdges[existingIdx].label,
            };
          }
          continue;
        }

        const newId = uid("edge");
        if (
          (resolvedSourceHandle && !resolvedSourceHandle.startsWith("out-")) ||
          explicitTH
        ) {
          aiExplicitHandleEdgeIds.add(newId);
        }

        nextEdges.push({
          id: newId,
          source: resolvedSrc,
          target: resolvedTgt,
          sourceHandle: resolvedSourceHandle ?? "right",
          targetHandle: explicitTH ?? "left",
          manualHandles: Boolean(
            !resolvedSourceHandle?.startsWith("out-") &&
              (resolvedSourceHandle || explicitTH)
          ),
          kind: cr.kind,
          label: cr.label,
        });
        result.createdEdges++;
      }

      // 2D. Arrange ALL post-archive root items (Archives + Remaining Root Cards) cleanly L -> R!
      const absLayouts: Record<string, CanvasCardLayout> = {};
      for (const id of postArchiveRootIds) {
        absLayouts[id] = origAbsLayouts[id] || {
          x: 100,
          y: 100,
          width: createdArchiveSet.has(id) ? 380 : 340,
          height: createdArchiveSet.has(id) ? 280 : 280,
          color: "white" as CardColor,
        };
      }

      if (applyLayout) {
        const placed = new Set<string>();
        const cleanCols: string[][] = [];
        for (const col of plan.columns) {
          const filtered = col
            .map((id) => resolveId(id))
            .filter(
              (id) => postArchiveRootSet.has(id) && !placed.has(id)
            );
          if (filtered.length > 0) {
            filtered.forEach((id) => placed.add(id));
            cleanCols.push(filtered);
          }
        }
        // Ensure any created archives not listed in plan.columns still get clean L->R columns
        for (const aid of createdArchiveIds) {
          if (!placed.has(aid)) {
            placed.add(aid);
            cleanCols.push([aid]);
          }
        }
        const leftovers = postArchiveRootIds.filter((id) => !placed.has(id));
        if (leftovers.length > 0) {
          cleanCols.push(leftovers);
        }

        const COL_GAP = createdArchiveIds.length > 0 ? 156 : 128;
        const ROW_GAP = 54;
        const BASE_X = 64;
        const BASE_Y = 88;

        const colHeights = cleanCols.map((col) =>
          col.reduce((acc, id, idx) => {
            const l = absLayouts[id];
            const h = l.collapsed ? 86 : l.height;
            return acc + h + (idx > 0 ? ROW_GAP : 0);
          }, 0)
        );
        const maxColH = Math.max(360, ...colHeights);

        let cursorX = BASE_X;
        for (let c = 0; c < cleanCols.length; c++) {
          const col = cleanCols[c];
          const colWidth = Math.max(
            300,
            ...col.map((id) => absLayouts[id].width)
          );
          let cursorY = BASE_Y + Math.round((maxColH - colHeights[c]) / 2);

          for (const id of col) {
            const l = absLayouts[id];
            const h = l.collapsed ? 86 : l.height;
            absLayouts[id] = {
              ...l,
              x: Math.round(cursorX),
              y: Math.round(cursorY),
              manuallyMoved: false,
            };
            cursorY += h + ROW_GAP;
            result.repositionedCards++;
          }
          cursorX += colWidth + COL_GAP;
        }
      }

      // 2E. Apply thematic groups to post-archive root items (never wrapping newly created archives!)
      let nextGroups: CanvasGroup[] = session.groups;

      if (applyGroups && plan.groups.length > 0) {
        const assignedCards = new Set<string>();
        const builtGroups: CanvasGroup[] = [];

        for (const gPlan of plan.groups) {
          const members = gPlan.memberIds
            .map((id) => resolveId(id))
            .filter(
              (id) =>
                postArchiveRootSet.has(id) &&
                !createdArchiveSet.has(id) &&
                !assignedCards.has(id)
            );
          if (members.length === 0) continue;
          members.forEach((id) => assignedCards.add(id));

          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          for (const id of members) {
            const l = absLayouts[id];
            const h = l.collapsed ? 86 : l.height;
            minX = Math.min(minX, l.x);
            minY = Math.min(minY, l.y);
            maxX = Math.max(maxX, l.x + l.width);
            maxY = Math.max(maxY, l.y + h);
          }

          const existingGrp = gPlan.id
            ? session.groups.find((g) => g.id === gPlan.id && isCanvasGroup(g))
            : undefined;
          const grpId = existingGrp?.id || uid("grp");
          const gx = Math.round(minX - 24);
          const gy = Math.round(minY - 52);

          builtGroups.push({
            id: grpId,
            archiveId,
            title: gPlan.title.trim() || existingGrp?.title || "Section",
            color: gPlan.color || existingGrp?.color || "lavender",
            x: gx,
            y: gy,
            width: Math.max(360, Math.round(maxX - minX + 48)),
            height: Math.max(240, Math.round(maxY - minY + 78)),
          });

          for (const id of members) {
            const l = absLayouts[id];
            nextLayouts[id] = {
              ...l,
              groupId: grpId,
              x: Math.round(l.x - gx),
              y: Math.round(l.y - gy),
            };
          }
          result.groupsApplied++;
        }

        // Unassigned post-archive root items (including ALL created Archives) sit cleanly in top-level absolute coordinates!
        for (const id of postArchiveRootIds) {
          if (!assignedCards.has(id)) {
            const l = absLayouts[id];
            nextLayouts[id] = {
              ...l,
              groupId: undefined,
              x: Math.round(l.x),
              y: Math.round(l.y),
            };
          }
        }

        nextGroups = [
          ...session.groups.filter((group) => !isCanvasGroup(group)),
          ...builtGroups,
        ];
      } else {
        // Refit existing groups around surviving non-archived members, and drop emptied sections
        const survivingGroups: CanvasGroup[] = [];
        for (const grp of session.groups) {
          if (!isCanvasGroup(grp)) {
            survivingGroups.push(grp);
            continue;
          }
          const members = postArchiveRootIds.filter(
            (id) =>
              !createdArchiveSet.has(id) &&
              session.cardLayouts[id]?.groupId === grp.id
          );
          if (members.length === 0) continue;
          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          for (const id of members) {
            const l = absLayouts[id];
            const h = l.collapsed ? 86 : l.height;
            minX = Math.min(minX, l.x);
            minY = Math.min(minY, l.y);
            maxX = Math.max(maxX, l.x + l.width);
            maxY = Math.max(maxY, l.y + h);
          }
          const gx = Math.round(minX - 24);
          const gy = Math.round(minY - 52);
          for (const id of members) {
            const l = absLayouts[id];
            nextLayouts[id] = {
              ...l,
              groupId: grp.id,
              x: Math.round(l.x - gx),
              y: Math.round(l.y - gy),
            };
          }
          survivingGroups.push({
            ...grp,
            x: gx,
            y: gy,
            width: Math.max(360, Math.round(maxX - minX + 48)),
            height: Math.max(240, Math.round(maxY - minY + 78)),
          });
        }

        for (const id of postArchiveRootIds) {
          if (createdArchiveSet.has(id) || !session.cardLayouts[id]?.groupId) {
            const l = absLayouts[id];
            nextLayouts[id] = {
              ...l,
              groupId: undefined,
              x: Math.round(l.x),
              y: Math.round(l.y),
            };
          }
        }

        nextGroups = survivingGroups;
      }

      // 2F. Optimize non-manual, non-AI-explicit, non-output-port edges to cleanest shortest sides
      const finalEdges = nextEdges.map((edge) => {
        if (
          !isPostArchiveRootEdge(edge) ||
          edge.manualHandles ||
          aiExplicitHandleEdgeIds.has(edge.id)
        ) {
          return edge;
        }
        if (
          edge.sourceHandle?.startsWith("item-") ||
          edge.targetHandle?.startsWith("item-") ||
          edge.sourceHandle?.startsWith("out-")
        ) {
          return edge;
        }
        const sRect = getAbsolutePos(edge.source, nextLayouts, nextGroups);
        const tRect = getAbsolutePos(edge.target, nextLayouts, nextGroups);
        const best = computeShortestHandles(sRect, tRect);
        return {
          ...edge,
          sourceHandle: best.sourceHandle,
          targetHandle: best.targetHandle,
        };
      });

      return {
        ...session,
        sources: nextSources,
        groups: nextGroups,
        archives: nextArchives,
        cardLayouts: nextLayouts,
        edges: finalEdges,
      };
    });

    return result;
  },
  };
};
