import React, { useCallback, useLayoutEffect, useMemo, useState } from "react";
import {
  applyNodeChanges,
  Edge,
  Node,
  NodeChange,
  ReactFlow,
  type ReactFlowProps,
  useStore,
} from "@xyflow/react";
import { shallow } from "zustand/shallow";
import { CanvasReaderDetail } from "@/components/spatial/nodes/shared";
import {
  LARGE_CANVAS_SIZE,
  READER_DETAIL_ZOOM,
  seedCardBounds,
} from "./constants";

export function CanvasFlowLayer({
  scope,
  storeNodes,
  getEdges,
  isDraggingRef,
  onNodesChange,
  ...flowProps
}: Omit<ReactFlowProps, "nodes" | "edges"> & {
  scope: string;
  storeNodes: Node[];
  getEdges: (nodes: Node[]) => Edge[];
  isDraggingRef: { current: boolean };
}) {
  const largeCanvas = storeNodes.length > LARGE_CANVAS_SIZE;
  const initialNodes = useMemo(
    () => (largeCanvas ? storeNodes.map(seedCardBounds) : storeNodes),
    [largeCanvas, storeNodes]
  );
  const [flow, setFlow] = useState(() => ({ scope, nodes: initialNodes }));
  const liveNodes = flow.scope === scope ? flow.nodes : initialNodes;

  useLayoutEffect(() => {
    setFlow((previous) => {
      if (previous.scope !== scope) return { scope, nodes: initialNodes };
      if (isDraggingRef.current) return previous;
      const previousById = new Map(previous.nodes.map((node) => [node.id, node]));
      const nodes = initialNodes.map((node) => {
        const old = previousById.get(node.id);
        if (!old) return node;
        const sameStyle = shallow(old.style, node.style);
        const sameData = shallow(old.data, node.data);
        const samePosition = shallow(old.position, node.position);
        const sameDomAttrs = shallow(old.domAttributes, node.domAttributes);
        if (
          sameStyle &&
          sameData &&
          samePosition &&
          sameDomAttrs &&
          old.className === node.className &&
          old.selected === node.selected &&
          old.type === node.type &&
          old.parentId === node.parentId &&
          !old.dragging
        ) {
          return old;
        }
        const sameSize =
          old.style?.width === node.style?.width &&
          old.style?.height === node.style?.height;
        const measured = sameSize ? old.measured : undefined;
        return {
          ...node,
          data: sameData ? old.data : node.data,
          style: sameStyle ? old.style : node.style,
          handles: measured ? undefined : node.handles,
          measured,
        };
      });
      return { scope, nodes };
    });
  }, [initialNodes, isDraggingRef, scope]);

  const onLiveChange = useCallback(
    (changes: NodeChange[]) => {
      setFlow((previous) => {
        const nodes = applyNodeChanges(
          changes,
          previous.scope === scope ? previous.nodes : initialNodes
        );
        if (!largeCanvas || !changes.some((change) => change.type === "dimensions")) {
          return { scope, nodes };
        }
        return {
          scope,
          nodes: nodes.map((node) => {
            if (!node.handles || !node.measured?.width || !node.measured.height) {
              return node;
            }
            return { ...node, handles: undefined };
          }),
        };
      });
      onNodesChange?.(changes);
    },
    [initialNodes, largeCanvas, onNodesChange, scope]
  );

  const edges = useMemo(() => getEdges(liveNodes), [getEdges, liveNodes]);
  const overview = useStore(
    (state) => largeCanvas && state.transform[2] < READER_DETAIL_ZOOM
  );

  return (
    <CanvasReaderDetail.Provider
      value={overview ? "overview" : largeCanvas ? "visible" : "full"}
    >
      <ReactFlow
        {...flowProps}
        nodes={liveNodes}
        edges={edges}
        onNodesChange={onLiveChange}
        onlyRenderVisibleElements={largeCanvas}
      />
    </CanvasReaderDetail.Provider>
  );
}
