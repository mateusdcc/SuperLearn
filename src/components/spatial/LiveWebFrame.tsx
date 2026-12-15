import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { canScrollHorizontally, getHorizontalWheelDelta } from "@/lib/stackScroll";
import { ingestImageBlobToVault } from "@/lib/imageAssets";
import { isTauriRuntime } from "@/services/tauriBridge";
import { useInvestigationStore } from "@/store/useInvestigationStore";

interface Point { x: number; y: number }
interface Region extends Point { width: number; height: number }

function bounds(a: Point, b: Point): Region {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

type DisplayCapture = DisplayMediaStreamOptions & { preferCurrentTab?: boolean; selfBrowserSurface?: "include" };
type RegionCaptureWindow = Window & {
  CropTarget?: { fromElement(element: Element): Promise<object> };
};
type RegionTrack = MediaStreamTrack & { cropTo?(target: object): Promise<void> };

async function captureBrowserRegion(frame: HTMLElement, region: Region) {
  if (!navigator.mediaDevices?.getDisplayMedia) throw new Error("Tab capture is unavailable in this browser.");
  const stream = await navigator.mediaDevices.getDisplayMedia(
    { video: { displaySurface: "browser" }, audio: false, preferCurrentTab: true, selfBrowserSurface: "include" } as DisplayCapture,
  );
  const video = document.createElement("video");
  video.muted = true;
  try {
    const track = stream.getVideoTracks()[0] as RegionTrack | undefined;
    if (!track || track.getSettings().displaySurface !== "browser") throw new Error("Share this browser tab to capture the web frame.");
    const cropTarget = (window as RegionCaptureWindow).CropTarget;
    if (!cropTarget || !track.cropTo) throw new Error("This browser cannot crop a shared tab to a specific frame.");
    await track.cropTo(await cropTarget.fromElement(frame));
    video.srcObject = stream;
    await video.play();
    const box = frame.getBoundingClientRect();
    const scaleX = video.videoWidth / box.width;
    const scaleY = video.videoHeight / box.height;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(region.width * scaleX));
    canvas.height = Math.max(1, Math.round(region.height * scaleY));
    const painter = canvas.getContext("2d");
    if (!painter) throw new Error("The crop could not be drawn.");
    painter.drawImage(video,
      (region.x - box.left) * scaleX, (region.y - box.top) * scaleY,
      region.width * scaleX, region.height * scaleY, 0, 0, canvas.width, canvas.height);
    return new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not encode the crop.")), "image/png"),
    );
  } finally {
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  }
}

async function captureVisibleRegion(frame: HTMLElement, region: Region) {
  const mac = /Mac/.test(navigator.platform);
  if (isTauriRuntime() && mac) {
    const { invoke } = await import("@tauri-apps/api/core");
    const bytes = await invoke<ArrayBuffer>("capture_web_region", {
      region: { ...region, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight },
    });
    return new Blob([bytes], { type: "image/png" });
  }
  return captureBrowserRegion(frame, region);
}

export function LiveWebFrame({ id, url, title }: { id: string; url: string; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const start = useRef<Point | null>(null);
  const frameWheelCleanup = useRef<(() => void) | undefined>();
  const [cropping, setCropping] = useState(false);
  const [selection, setSelection] = useState<Region | null>(null);
  const [saving, setSaving] = useState(false);

  const undoSelection = useCallback(() => {
    start.current = null;
    setSelection(null);
    setCropping(false);
  }, []);

  useEffect(() => {
    function onCrop(event: Event) {
      if ((event as CustomEvent<string>).detail === id) setCropping(true);
    }
    function escape(event: KeyboardEvent) {
      if (cropping && event.key === "Escape") {
        event.stopPropagation();
        undoSelection();
      }
    }
    function onFrameMessage(event: MessageEvent) {
      if (event.source !== frame.current?.contentWindow || event.data?.type !== "superlearn:frame-scroll-edge") return;
      const direction = event.data.direction;
      if (direction === 1 || direction === -1) {
        frame.current?.dispatchEvent(new CustomEvent("superlearn:frame-scroll-edge", { bubbles: true, detail: direction }));
      }
    }
    window.addEventListener("superlearn:crop-web", onCrop);
    window.addEventListener("keydown", escape, true);
    window.addEventListener("message", onFrameMessage);
    return () => {
      window.removeEventListener("superlearn:crop-web", onCrop);
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("message", onFrameMessage);
    };
  }, [id, cropping, undoSelection]);
  useEffect(() => () => frameWheelCleanup.current?.(), []);

  function listenToFrameWheel() {
    frameWheelCleanup.current?.();
    if (isTauriRuntime() && /Mac/.test(navigator.platform)) return;
    // Browsers allow this listener only for same-origin frames.
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    const onWheel = (event: WheelEvent) => {
      const delta = getHorizontalWheelDelta(event);
      const target = event.target as Element | null;
      if (!delta || target?.nodeType !== 1 || canScrollHorizontally(target, null, delta)) return;
      frame.current?.dispatchEvent(new CustomEvent("superlearn:frame-scroll-edge", {
        bubbles: true, detail: Math.sign(delta),
      }));
    };
    doc.addEventListener("wheel", onWheel, { passive: true, capture: true });
    frameWheelCleanup.current = () => doc.removeEventListener("wheel", onWheel, true);
  }

  async function save(region: Region) {
    const target = wrapper.current;
    if (!target) return;
    const state = useInvestigationStore.getState();
    const { activeCaseId, activeArchiveId, activeVault } = state;
    if (overlay.current) overlay.current.style.visibility = "hidden";
    setSaving(true);
    try {
      const blob = await captureVisibleRegion(target, region);
      const saved = await ingestImageBlobToVault(blob, activeVault?.path ?? null, `${title} · Web crop.png`);
      const current = useInvestigationStore.getState();
      if (current.activeVault?.id !== activeVault?.id || current.activeCaseId !== activeCaseId ||
          current.activeArchiveId !== activeArchiveId) return;
      const image = current.spawnImageFromWeb(id, saved.title, saved.src, saved);
      if (image) {
        window.dispatchEvent(new CustomEvent("superlearn:focus-node", { detail: { nodeId: image.id } }));
        toast.success("Added web crop to the canvas.");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      undoSelection();
      setSaving(false);
    }
  }

  function clamp(clientX: number, clientY: number): Point {
    const rect = wrapper.current!.getBoundingClientRect();
    return {
      x: Math.max(Math.max(0, rect.left), Math.min(rect.right, innerWidth, clientX)),
      y: Math.max(Math.max(0, rect.top), Math.min(rect.bottom, innerHeight, clientY)),
    };
  }

  const rect = wrapper.current?.getBoundingClientRect();
  return (
    <div ref={wrapper} className="nodrag nowheel relative flex-1 bg-white">
      <iframe ref={frame} src={url} title={title} onLoad={listenToFrameWheel}
        className="h-full w-full border-0" sandbox="allow-same-origin allow-scripts allow-popups allow-forms" />
      {cropping && !saving && (
        <div ref={overlay} data-testid="web-crop-overlay" aria-label="Drag a region to crop"
          className="nodrag nopan nowheel absolute inset-0 cursor-crosshair touch-none select-none"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            start.current = clamp(event.clientX, event.clientY);
          }}
          onPointerMove={(event) => {
            if (start.current) setSelection(bounds(start.current, clamp(event.clientX, event.clientY)));
          }}
          onPointerCancel={undoSelection}
          onPointerUp={(event) => {
            if (!start.current) return;
            const region = bounds(start.current, clamp(event.clientX, event.clientY));
            start.current = null;
            if (region.width >= 8 && region.height >= 8) void save(region);
            else setSelection(null);
          }}>
          {selection && rect && (
            <div className="pointer-events-none absolute border border-violet-600 bg-violet-200/20"
              style={{ left: `${(selection.x - rect.left) / rect.width * 100}%`, top: `${(selection.y - rect.top) / rect.height * 100}%`,
                width: `${selection.width / rect.width * 100}%`, height: `${selection.height / rect.height * 100}%` }} />
          )}
        </div>
      )}
    </div>
  );
}
