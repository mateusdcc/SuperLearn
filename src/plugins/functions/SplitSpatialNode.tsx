import { kernel, emitBridgedCanvasEvent } from "@/kernel";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Handle, NodeResizer, Position, type Node, type NodeProps } from "@xyflow/react";
import { ArrowDownRight, FileText, Layers, Loader2, Play, Scissors, ScanLine, Trash2, ChevronDown, CheckCircle2, Circle } from "lucide-react";
import { toast } from "sonner";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { dispatchResearchCanvasAction } from "@/lib/commandActions";
import type { CardColor, FunctionNodeModel, SplitRule } from "@/types/investigation";
import { cn } from "@/lib/utils";
import { CARD_PALETTES, NodeAction } from "@/components/spatial/nodes/shared";
import { Button } from "@/components/ui/button";
import { TextInput } from "@/components/ui/primitives";
import { availableSplitRules, buildSplitPlan, describeSplitPart, selectPartKey, effectiveRule, getSplitInput, isHeadingRule, SPLIT_RULES, type PdfStructure } from "./splitRules";
import { getPdfBounds } from "@/lib/sourceViews";
import { detectPdfHeadings, readPdfStructure } from "./pdfStructure";

export interface SplitNodeData extends Record<string, unknown> {
  model: FunctionNodeModel;
  color: CardColor;
  isConnectSource?: boolean;
}

export const SplitSpatialNode = memo(function SplitSpatialNode({ id, data, selected }: NodeProps<Node<SplitNodeData>>) {
  const model = data.model;
  const selecting = model.kind === "select";
  const Icon = selecting ? ScanLine : Scissors;
  const PartElement = selecting ? "button" : "div";
  const session = useInvestigationStore((state) => state.getActiveSession());
  const sessions = useInvestigationStore((state) => state.sessions);
  const update = useInvestigationStore((state) => state.updateSplitFunction);
  const inputResult = useMemo(() => getSplitInput(session, sessions, id), [session, sessions, id]);
  const input = inputResult.input;
  const src = input?.kind === "pdf" ? input.node.src : "";
  const rangeKey = input?.kind === "pdf" && !input.node.showFullDocument && input.node.pageRange ? `${input.node.pageRange.start}:${input.node.pageRange.end}` : "full";
  const [structure, setStructure] = useState<{ src: string; rangeKey?: string; value?: PdfStructure; error?: string }>();
  const outline = src && structure?.src === src && (!structure.value?.inferred || structure.rangeKey === rangeKey) ? structure : undefined;
  const loading = Boolean(src && !outline);
  const scanRef = useRef<{ cancelled: boolean }>();
  const [scan, setScan] = useState<{ done: number; total: number }>();
  const [partQuery, setPartQuery] = useState("");
  useEffect(() => { setScan(undefined); return () => { if (scanRef.current) scanRef.current.cancelled = true; scanRef.current = undefined; }; }, [src, rangeKey]);

  useEffect(() => {
    if (!src) return;
    let cancelled = false;
    void readPdfStructure(src).then((value) => {
      if (!cancelled) setStructure({ src, value });
    }).catch(() => {
      if (!cancelled) setStructure({ src, error: "Could not read the PDF outline. You can still use page rules if the page count is known." });
    });
    return () => { cancelled = true; };
  }, [src, rangeKey]);

  const rules = availableSplitRules(input);
  const rule = effectiveRule(model, input);
  const plan = useMemo(() => input ? buildSplitPlan(model, input, outline?.value) : undefined, [model, input, outline?.value]);
  const error = inputResult.error || (outline?.error && isHeadingRule(rule) ? outline.error : plan?.error);
  const partChoices = useMemo(() => input && plan ? plan.parts.map(part => ({ part, key: selectPartKey(input, rule, part) })) : [], [input, plan, rule]);
  const filteredParts = selecting && partQuery.trim() ? partChoices.filter(({ part }) => `${part.title} ${describeSplitPart(part)}`.toLowerCase().includes(partQuery.trim().toLowerCase())) : partChoices;
  const selectedPart = selecting
    ? partChoices.find(choice => choice.key === model.selectedPartKey) || (partChoices.length === 1 ? partChoices[0] : undefined)
    : undefined;
  const ready = !!input && !!plan && !error && (selecting ? !!selectedPart : plan.parts.length > 1);

  useEffect(() => {
    function detect(event: Event) {
      if ((event as CustomEvent<string>).detail !== id || input?.kind !== "pdf" || !src || scanRef.current && !scanRef.current.cancelled) return;
      const bounds = getPdfBounds(input.node, outline?.value?.pageCount || input.node.pageCount);
      const request = { cancelled: false };
      scanRef.current = request;
      setScan({ done: 0, total: bounds.end - bounds.start + 1 });
      void detectPdfHeadings(src, bounds, (done, total) => {
        if (!request.cancelled) setScan({ done, total });
      }, () => request.cancelled).then((value) => {
        if (!request.cancelled) setStructure({ src, rangeKey, value });
      }).catch(() => {
        if (!request.cancelled) toast.error("Could not scan text headings in this PDF.");
      }).finally(() => {
        if (scanRef.current === request) {
          scanRef.current = undefined;
          if (!request.cancelled) setScan(undefined);
        }
      });
    }
    function cancel(event: Event) {
      if ((event as CustomEvent<string>).detail !== id) return;
      if (scanRef.current) scanRef.current.cancelled = true;
      scanRef.current = undefined;
      setScan(undefined);
    }
    window.addEventListener("superlearn:detect-split-headings", detect);
    window.addEventListener("superlearn:cancel-split-scan", cancel);
    return () => {
      window.removeEventListener("superlearn:detect-split-headings", detect);
      window.removeEventListener("superlearn:cancel-split-scan", cancel);
    };
  }, [id, input, outline, src, rangeKey]);

  useEffect(() => {
    function run(event: Event) {
      if ((event as CustomEvent<string>).detail !== id) return;
      const current = useInvestigationStore.getState();
      const fresh = current.getActiveSession().functions?.find((fn) => fn.id === id);
      if (!ready || !input || !plan || fresh !== model) {
        toast.info(error || "Review a valid split preview first");
        return;
      }
      const output = current.runSplitFunction(id, input, selecting && selectedPart ? [selectedPart.part] : plan.parts);
      if (output) {
        toast.success(selecting ? "Created selected part" : `Created stack with ${plan.parts.length} parts`);
        emitBridgedCanvasEvent(kernel.events, "canvas:focus-card", { cardId: output.id });
      } else toast.error("The input changed. Review the refreshed preview.");
    }
    const stop = kernel.events.on("meta:run", ({ nodeId }) => {
      if (nodeId === id) run(new CustomEvent("run", { detail: id }));
    });
    const stopSelect = kernel.events.on("meta:select-part", ({ nodeId, key }) => {
      if (!selecting || nodeId !== id || !partChoices.length) return;
      const currentIndex = partChoices.findIndex(choice => choice.key === selectedPart?.key);
      const choice = key ? partChoices.find(choice => choice.key === key) : partChoices[(currentIndex + 1) % partChoices.length];
      if (choice) update(id, { selectedPartKey: choice.key });
    });
    return () => { stop(); stopSelect(); };
  }, [id, ready, input, plan, model, error, selecting, selectedPart, partChoices, update]);

  const palette = CARD_PALETTES[data.color] || CARD_PALETTES.white;
  const fieldClass = "w-full rounded-md border border-zinc-200 bg-white px-2 py-1.5 text-xs text-zinc-800 outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-200";

  return (
    <div data-testid={selecting ? "select-function-node" : "split-function-node"} data-function-id={id} className={cn(
      "group flex h-full w-full flex-col rounded-xl border shadow-xs transition-shadow", palette.card,
      selected && "ring-2 ring-zinc-900/20 shadow-md", data.isConnectSource && "ring-2 ring-blue-500"
    )}>
      <NodeResizer isVisible={selected} minWidth={320} minHeight={365} lineClassName="!border-zinc-400"
        handleClassName="!h-2.5 !w-2.5 !rounded-xs !border !border-white !bg-zinc-700" />
      <Handle type="target" id="left" position={Position.Left} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-indigo-500" aria-label={selecting ? "Select input" : "Split input"} />
      <Handle type="source" id="right" position={Position.Right} className="!h-2.5 !w-2.5 !border-2 !border-white !bg-indigo-500" aria-label={selecting ? "Select output" : "Split output"} />
      <header data-node-header className="flex h-9 shrink-0 cursor-grab items-center gap-2 rounded-t-xl border-b border-zinc-200/80 px-3 active:cursor-grabbing">
        <Icon className="h-4 w-4 shrink-0 text-zinc-500" />
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-zinc-900">{selecting ? "Select" : "Split"}</span>
        <NodeAction type="button" className="nodrag rounded p-1 text-zinc-400 hover:bg-rose-50 hover:text-rose-600" aria-label={selecting ? "Delete Select meta node" : "Delete Split function"} title="Delete meta node" onClick={() => dispatchResearchCanvasAction(selecting ? "deleteSelectFunction" : "deleteSplitFunction", id)}><Trash2 className="h-3.5 w-3.5" /></NodeAction>
      </header>
      <div className="nodrag nowheel flex min-h-0 flex-1 flex-col overflow-y-auto bg-white">
        {input ? <>
          <div className="flex shrink-0 items-center gap-2.5 border-b border-zinc-100 px-3 py-2.5">
            <FileText className="h-4 w-4 shrink-0 text-zinc-400" />
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-medium text-zinc-500">Input · {input.kind === "pdf" ? "PDF" : input.kind === "note" ? "Note" : "Source text"}</div>
              <div className="truncate text-xs font-medium text-zinc-800" title={input.node.title}>{input.node.title}</div>
            </div>
          </div>
          <div className="shrink-0 space-y-1.5 border-b border-zinc-100 px-3 py-2.5">
            <label className="block text-[11px] font-medium text-zinc-700" htmlFor={`split-rule-${id}`}>{selecting ? "Select from" : "Split by"}</label>
            <div className="relative">
              <select id={`split-rule-${id}`} aria-label={selecting ? "Select rule" : "Split rule"} className={cn(fieldClass, "appearance-none pr-7")} value={rule}
                onChange={(event) => { const choice = SPLIT_RULES.find((item) => item.id === event.target.value as SplitRule); if (choice) dispatchResearchCanvasAction(choice.action, id); }}>
                {SPLIT_RULES.filter((item) => rules.includes(item.id)).map((item) => <option key={item.id} value={item.id}>{selecting && item.id === "currentPage" ? "Current page" : item.label}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            </div>
            {(rule === "pages" || rule === "paragraphs") && <label className="flex items-center justify-between gap-2 text-[11px] text-zinc-600"> {rule === "pages" ? "Pages per card" : "Paragraphs per card"}
              <input aria-label={rule === "pages" ? "Pages per card" : "Paragraphs per card"} type="number" min={1} className={cn(fieldClass, "w-20")} value={model.chunkSize} onChange={(event) => update(id, { chunkSize: event.target.value })} />
            </label>}
            {rule === "custom" && <input aria-label="Custom page ranges" placeholder="1–5, 6–12, 13–20" className={fieldClass} value={model.customRanges || ""} onChange={(event) => update(id, { customRanges: event.target.value })} />}
            <p className="text-[11px] leading-relaxed text-zinc-500">{selecting ? "Choose one part from the options below." : SPLIT_RULES.find((item) => item.id === rule)?.description}</p>
            {input.kind === "pdf" && isHeadingRule(rule) && outline && !outline.value?.headings.length && (
              <Button type="button" size="sm" variant="outline" className="w-full"
                onClick={() => dispatchResearchCanvasAction(scan ? "cancelSplitScan" : "detectSplitHeadings", id)}>
                {scan ? <><Loader2 size={12} className="animate-spin" /> Scanning {scan.done}/{scan.total} · Cancel</> : "Detect text headings (estimated)"}
              </Button>
            )}
          </div>
          <section className="flex min-h-[96px] flex-1 flex-col">
            <div className="flex shrink-0 items-center justify-between px-3 pb-1.5 pt-2.5 text-xs font-medium text-zinc-700">
              <span className="inline-flex items-center gap-1.5"><Layers className="h-3.5 w-3.5 text-zinc-400" /> {selecting ? "Choose a part" : "Output preview"}</span>
              <span data-testid="split-output-count" className="text-[11px] font-normal tabular-nums text-zinc-500">{plan?.parts.length ?? 0} {selecting ? "parts" : "cards"}</span>
            </div>
            {selecting && partChoices.length > 8 && <div className="px-3 pb-1"><TextInput aria-label="Find a part" placeholder="Find a chapter or page…" value={partQuery} onChange={event => setPartQuery(event.target.value)} /></div>}
            <div data-testid="split-preview" className="min-h-0 flex-1 overflow-y-auto px-3">
              {loading && isHeadingRule(rule) ? <div className="flex items-center gap-2 py-2 text-xs text-zinc-500"><Loader2 size={13} className="animate-spin" /> Reading PDF outline…</div>
                : filteredParts.length ? filteredParts.map(({ part, key }, index) => (
                  <PartElement key={key} {...(selecting ? { type: "button" as const, "aria-pressed": selectedPart?.key === key, onClick: () => dispatchResearchCanvasAction("selectMetaPart", id, undefined, key) } : {})}
                    className={cn("flex w-full items-center gap-2 border-b border-zinc-100 py-2 text-left text-xs last:border-b-0",
                      selecting && "rounded px-1 hover:bg-zinc-50", selecting && selectedPart?.key === key && "bg-indigo-50 text-indigo-800")}
                    data-testid={selecting ? "select-preview-item" : "split-preview-item"}>
                    <span className="w-4 shrink-0 text-left font-mono text-[10px] tabular-nums text-zinc-400">{selecting ? (selectedPart?.key === key ? <CheckCircle2 className="h-3.5 w-3.5 text-indigo-600" /> : <Circle className="h-3.5 w-3.5" />) : index+1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-zinc-800" title={part.title}>{part.title}</span>
                      {part.kind !== "pdf" && <span className="block truncate text-[10px] text-zinc-500" title={part.kind === "note" ? part.plainText : part.markdown}>
                        {part.kind === "note" ? part.plainText : part.markdown.replace(/^#+\s*/, "").replace(/\s+/g, " ")}
                      </span>}
                    </span>
                    <span className="shrink-0 text-[10px] tabular-nums text-zinc-500">{describeSplitPart(part)}</span>
                  </PartElement>
                )) : <p className="py-2 text-[11px] leading-relaxed text-zinc-500">{error || (partQuery ? "No matching parts." : "No parts to preview.")}</p>}
            </div>
            {plan?.parts.length ? <p className={cn("shrink-0 px-3 py-2 text-[10px] leading-relaxed", error ? "text-amber-700" : "text-zinc-500")}>{error || (selecting ? "The selected part becomes an ordinary canvas card." : plan.note)}</p> : null}
          </section>
        </> : <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
          <ArrowDownRight className="h-7 w-7 text-zinc-300" strokeWidth={1.5} />
          <p className="text-xs font-medium text-zinc-700">{inputResult.error}</p>
          <p className="text-[11px] leading-relaxed text-zinc-500">Connect from a source's output to the port on the left.</p>
        </div>}
      </div>
      <footer className="nodrag flex shrink-0 items-center justify-end rounded-b-xl border-t border-zinc-200/70 bg-white px-3 py-2">
        <Button size="sm" type="button" disabled={!ready} onClick={() => dispatchResearchCanvasAction(selecting ? "runSelectFunction" : "runSplitFunction", id)}>
          <Play size={12} fill="currentColor" /> {selecting ? "Run select" : "Run split"}{ready && !selecting ? ` · ${plan.parts.length} cards` : ""}
        </Button>
      </footer>
    </div>
  );
});
