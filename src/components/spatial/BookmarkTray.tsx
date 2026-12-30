import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Bookmark, BookmarkMinus, ChevronDown, ChevronUp, GripVertical, Link2 } from "lucide-react";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import { dispatchResearchCanvasAction } from "@/lib/commandActions";
import { listBookmarks, type BookmarkTarget } from "@/lib/bookmarks";

type Point = { x: number; y: number };
type Drag = { target: BookmarkTarget; start: Point; point: Point };

export function BookmarkTray({ onPlace }: {
  onPlace: (target: BookmarkTarget, screenPosition?: Point) => void;
}) {
  const sessions = useInvestigationStore((s) => s.sessions);
  const cases = useInvestigationStore((s) => s.cases);
  const setting = useInvestigationStore((s) => s.appSettings.bookmarkTray);
  const bookmarks = useMemo(() => listBookmarks(sessions), [sessions]);
  const tray = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<Point | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const moveRef = useRef<{ start: Point; position: Point } | null>(null);
  const collapsed = setting?.collapsed ?? bookmarks.length === 0;

  const clamp = (point: Point) => {
    const el = tray.current;
    const parent = el?.parentElement;
    if (!el || !parent) return point;
    return {
      x: Math.max(8, Math.min(point.x, parent.clientWidth - el.offsetWidth - 8)),
      y: Math.max(8, Math.min(point.y, parent.clientHeight - el.offsetHeight - 8)),
    };
  };

  useEffect(() => {
    const el = tray.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const update = () => {
      if (!moveRef.current) setPosition(clamp({ x: setting?.x ?? parent.clientWidth - el.offsetWidth - 16, y: setting?.y ?? 62 }));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(parent);
    observer.observe(el);
    return () => observer.disconnect();
  }, [setting]);

  function startMove(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !tray.current || (event.target as HTMLElement).closest("button")) return;
    event.preventDefault();
    const el = tray.current;
    moveRef.current = { start: { x: event.clientX, y: event.clientY }, position: { x: el.offsetLeft, y: el.offsetTop } };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const start = moveRef.current;
    if (!start) return;
    const parent = tray.current?.parentElement;
    const scale = parent?.clientWidth ? parent.getBoundingClientRect().width / parent.clientWidth || 1 : 1;
    setPosition(clamp({ x: start.position.x + (event.clientX - start.start.x) / scale, y: start.position.y + (event.clientY - start.start.y) / scale }));
  }
  function endMove() {
    if (!moveRef.current) return;
    moveRef.current = null;
    if (tray.current) useInvestigationStore.getState().updateAppSettings({ bookmarkTray: { x: tray.current.offsetLeft, y: tray.current.offsetTop, collapsed } });
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>, target: BookmarkTarget) {
    if (event.button !== 0) return;
    const point = { x: event.clientX, y: event.clientY };
    dragRef.current = { target, start: point, point };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const current = dragRef.current;
    if (!current) return;
    const point = { x: event.clientX, y: event.clientY };
    if (!drag && Math.hypot(point.x - current.start.x, point.y - current.start.y) < 5) return;
    dragRef.current = { ...current, point };
    setDrag(dragRef.current);
  }
  function endDrag(event: PointerEvent<HTMLButtonElement>) {
    const current = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!current) return;
    const point = { x: event.clientX, y: event.clientY };
    if (Math.hypot(point.x - current.start.x, point.y - current.start.y) < 5 && !drag) {
      onPlace(current.target);
      return;
    }
    const bounds = tray.current?.parentElement?.getBoundingClientRect();
    const shelf = tray.current?.getBoundingClientRect();
    const inside = (rect?: DOMRect) => rect && point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
    if (inside(bounds) && !inside(shelf)) onPlace(current.target, point);
  }

  return (
    <div ref={tray} data-testid="bookmark-tray" className="absolute z-30 w-[224px] select-none rounded-xl border border-zinc-200 bg-white/95 text-zinc-800 shadow-lg backdrop-blur-md"
      style={position ? { left: position.x, top: position.y } : { right: 16, top: 62 }}
      onDoubleClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); }}>
      <div data-testid="bookmark-tray-handle" className="flex cursor-grab touch-none items-center gap-1.5 rounded-t-xl px-2.5 py-2 active:cursor-grabbing" onPointerDown={startMove} onPointerMove={move} onPointerUp={endMove} onPointerCancel={endMove} onLostPointerCapture={endMove}>
        <GripVertical className="h-3.5 w-3.5 text-zinc-400" />
        <Bookmark className="h-3.5 w-3.5 text-amber-600" />
        <span className="flex-1 text-xs font-semibold">Bookmarks</span>
        <span className="text-[10px] tabular-nums text-zinc-400">{bookmarks.length}</span>
        <button type="button" title={collapsed ? "Expand bookmarks" : "Collapse bookmarks"} aria-label={collapsed ? "Expand bookmarks" : "Collapse bookmarks"} aria-expanded={!collapsed}
          className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
          onClick={() => dispatchResearchCanvasAction("bookmarkToggleTray")}>{collapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}</button>
      </div>
      {!collapsed && <div className="max-h-[min(320px,45vh)] space-y-0.5 overflow-y-auto border-t border-zinc-100 p-1.5">
        {!bookmarks.length && <p className="px-2 py-2 text-[11px] leading-relaxed text-zinc-500">Right-click a node to bookmark it.</p>}
        {bookmarks.map((target) => <div key={target.id} className="group flex items-center gap-1 rounded-lg hover:bg-amber-50 focus-within:bg-amber-50">
          <button type="button" data-testid="bookmark-item" data-bookmark-id={target.id} title={`Drag to canvas or click to add a reference to ${target.title}`}
            aria-label={`Place bookmark: ${target.title}`} className="flex min-w-0 flex-1 cursor-grab touch-none items-center gap-2 px-2 py-1.5 text-left active:cursor-grabbing"
            onPointerDown={(event) => startDrag(event, target)} onPointerMove={moveDrag} onPointerUp={endDrag}
            onPointerCancel={() => { dragRef.current = null; setDrag(null); }}
            onLostPointerCapture={() => { dragRef.current = null; setDrag(null); }}
            onClick={(event) => { if (event.detail === 0) onPlace(target); }}>
            <Link2 className="h-3.5 w-3.5 shrink-0 text-amber-600" />
            <span className="min-w-0"><span className="block truncate text-xs font-medium">{target.title || "Untitled node"}</span><span className="block truncate text-[10px] capitalize text-zinc-500">{target.kind} · {cases.find((c) => c.id === target.caseId)?.title || "Canvas"}</span></span>
          </button>
          <button type="button" aria-label={`Unbookmark ${target.title}`} title="Unbookmark (keeps placed references)" className="mr-1 shrink-0 rounded p-1.5 text-zinc-400 opacity-0 hover:bg-amber-100 hover:text-amber-800 group-hover:opacity-100 focus:opacity-100"
            onClick={() => dispatchResearchCanvasAction("bookmarkRemove", target.id, undefined, target.caseId)}><BookmarkMinus size={14} /></button>
        </div>)}
      </div>}
      {drag && createPortal(<div className="pointer-events-none fixed z-[80] flex max-w-[220px] items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 shadow-lg"
        style={{ left: drag.point.x + 12, top: drag.point.y + 12 }}><Bookmark size={14} /><span className="truncate">{drag.target.title}</span></div>, document.body)}
    </div>
  );
}
