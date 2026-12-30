import { uid } from "@/lib/utils";
import type { GraphNodesSlice, StoreSliceCreator } from "@/kernel/store/types";
import type { GraphNodeModel } from "@/types/investigation";
import { GRAPH_HEIGHT, GRAPH_WIDTH } from "./chartActions";

const blankRow = () => ({ id: uid("row"), label: "", value: "" });

export const createGraphNodesSlice: StoreSliceCreator<GraphNodesSlice> = (set, get, { updateActiveSession }) => ({
  createGraphNode: (position) => {
    const graph: GraphNodeModel = { id: uid("graph"), title: "Untitled stats", chartType: "bar", rows: [blankRow(), blankRow(), blankRow()] };
    updateActiveSession((session) => ({
      ...session,
      graphs: [...(session.graphs || []), graph],
      archives: session.archives.map((archive) => archive.id === get().activeArchiveId
        ? { ...archive, memberIds: [...archive.memberIds, graph.id] } : archive),
      cardLayouts: { ...session.cardLayouts, [graph.id]: {
        x: position?.x ?? 100, y: position?.y ?? 100,
        width: GRAPH_WIDTH, height: GRAPH_HEIGHT, color: "white",
      } },
    }), { recordHistory: "create Stats node" });
    set({ selectedCanvasIds: [graph.id] });
    return graph;
  },
  updateGraphNode: (id, patch, undo) => updateActiveSession((session) => ({
    ...session, graphs: session.graphs.map((graph) => graph.id === id ? { ...graph, ...patch } : graph),
  }), undo ? { recordHistory: "change Stats visualization" } : undefined),
  addGraphRow: (id) => updateActiveSession((session) => ({
    ...session, graphs: session.graphs.map((graph) => graph.id === id ? { ...graph, rows: [...graph.rows, blankRow()] } : graph),
  }), { recordHistory: "add Stats row" }),
  updateGraphRow: (id, rowId, patch) => updateActiveSession((session) => ({
    ...session, graphs: session.graphs.map((graph) => graph.id === id ? {
      ...graph, rows: graph.rows.map((row) => row.id === rowId ? { ...row, ...patch } : row),
    } : graph),
  })),
  removeGraphRow: (id, rowId) => updateActiveSession((session) => ({
    ...session, graphs: session.graphs.map((graph) => graph.id === id ? {
      ...graph, rows: graph.rows.filter((row) => row.id !== rowId),
    } : graph),
  }), { recordHistory: "remove Stats row" }),
});
