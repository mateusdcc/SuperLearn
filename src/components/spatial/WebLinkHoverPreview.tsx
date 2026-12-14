import { navigateWorkspace } from "@/lib/workspaceNavigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  MessageSquareQuote,
  Plus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  fetchLinkPreview,
  fetchUrlArticle,
  getCachedLinkPreview,
} from "@/services/tauriBridge";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import type { LinkPreviewData } from "@/types/investigation";
import { cn } from "@/lib/utils";

interface HoverTargetState {
  url: string;
  fallbackTitle: string;
  parentSourceId?: string;
  anchorRect: {
    top: number;
    bottom: number;
    left: number;
    right: number;
    width: number;
    height: number;
  };
}

const POPUP_MARGIN = 12;

function computePopupPosition(
  rect: HoverTargetState["anchorRect"],
  width: number,
  estimatedHeight: number
) {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;

  let left = rect.left;
  if (left + width > vw - POPUP_MARGIN) {
    left = vw - width - POPUP_MARGIN;
  }
  if (left < POPUP_MARGIN) {
    left = POPUP_MARGIN;
  }

  const spaceBelow = vh - rect.bottom - POPUP_MARGIN;
  const spaceAbove = rect.top - POPUP_MARGIN;

  let top: number;
  if (spaceBelow >= estimatedHeight || spaceBelow >= spaceAbove) {
    top = Math.min(rect.bottom + 8, vh - estimatedHeight - POPUP_MARGIN);
  } else {
    top = Math.max(POPUP_MARGIN, rect.top - estimatedHeight - 8);
  }

  return { left: Math.round(left), top: Math.round(top) };
}

function findPreviewAnchor(node: EventTarget | null): HTMLElement | null {
  if (!(node instanceof Element)) return null;
  if (node.closest("[data-link-preview-popup]")) return null;
  if (node.closest("[data-no-link-preview]")) return null;

  const anchor = node.closest(
    '[data-preview-url], a[href^="http://"], a[href^="https://"]'
  ) as HTMLElement | null;
  if (!anchor) return null;
  if (anchor.hasAttribute("data-no-link-preview")) return null;

  const url =
    anchor.getAttribute("data-preview-url") || anchor.getAttribute("href") || "";
  if (!url.startsWith("http://") && !url.startsWith("https://")) return null;

  return anchor;
}

export function WebLinkHoverPreview() {
  const [target, setTarget] = useState<HoverTargetState | null>(null);
  const [preview, setPreview] = useState<LinkPreviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<"summary" | "live">("summary");
  const [appending, setAppending] = useState(false);

  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeAnchorRef = useRef<HTMLElement | null>(null);
  const pointerOverPopupRef = useRef(false);
  const targetUrlRef = useRef<string | null>(null);
  targetUrlRef.current = target?.url || null;

  const clearTimers = useCallback(() => {
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const dismiss = useCallback(() => {
    clearTimers();
    activeAnchorRef.current = null;
    pointerOverPopupRef.current = false;
    setTarget(null);
    setPreview(null);
    setLoading(false);
    setMode("summary");
  }, [clearTimers]);

  const scheduleClose = useCallback(
    (delayMs = 210) => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      closeTimerRef.current = setTimeout(() => {
        if (!pointerOverPopupRef.current) {
          dismiss();
        }
      }, delayMs);
    },
    [dismiss]
  );

  // Fetch preview whenever target URL changes
  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    setMode("summary");

    const cached = getCachedLinkPreview(target.url);
    if (cached) {
      setPreview(cached);
      setLoading(false);
      return;
    }

    setPreview(null);
    setLoading(true);

    fetchLinkPreview(target.url, target.fallbackTitle)
      .then((data) => {
        if (!cancelled) {
          setPreview(data);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [target]);

  // Global delegated hover listeners — zero per-link React overhead!
  useEffect(() => {
    const handleMouseOver = (e: MouseEvent) => {
      const anchor = findPreviewAnchor(e.target);
      if (!anchor) return;

      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }

      if (activeAnchorRef.current === anchor && targetUrlRef.current) {
        return;
      }

      activeAnchorRef.current = anchor;
      const url =
        anchor.getAttribute("data-preview-url") ||
        anchor.getAttribute("href") ||
        "";
      const fallbackTitle =
        anchor.getAttribute("data-preview-title") ||
        anchor.textContent?.replace(/^\+\s*/, "").trim() ||
        "";
      const parentSourceId =
        anchor.getAttribute("data-preview-source-id") ||
        anchor
          .closest("[data-source-node-id]")
          ?.getAttribute("data-source-node-id") ||
        undefined;

      if (openTimerRef.current) clearTimeout(openTimerRef.current);
      const delay = targetUrlRef.current ? 110 : 210;

      openTimerRef.current = setTimeout(() => {
        if (!anchor.isConnected) return;
        const r = anchor.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return;
        setTarget({
          url,
          fallbackTitle,
          parentSourceId,
          anchorRect: {
            top: r.top,
            bottom: r.bottom,
            left: r.left,
            right: r.right,
            width: r.width,
            height: r.height,
          },
        });
      }, delay);
    };

    const handleMouseOut = (e: MouseEvent) => {
      const anchor = findPreviewAnchor(e.target);
      if (!anchor) return;
      const related = e.relatedTarget as Node | null;
      if (related && anchor.contains(related)) return;
      if (
        related instanceof Element &&
        related.closest("[data-link-preview-popup]")
      ) {
        return;
      }

      if (openTimerRef.current) {
        clearTimeout(openTimerRef.current);
        openTimerRef.current = null;
      }
      if (activeAnchorRef.current === anchor) {
        activeAnchorRef.current = null;
      }
      if (targetUrlRef.current) {
        scheduleClose(220);
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (
        e.target instanceof Element &&
        e.target.closest("[data-link-preview-popup]")
      ) {
        return;
      }
      if (targetUrlRef.current || openTimerRef.current) {
        dismiss();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && targetUrlRef.current) {
        dismiss();
      }
    };

    const handleWheel = (e: WheelEvent) => {
      if (
        e.target instanceof Element &&
        e.target.closest("[data-link-preview-popup]")
      ) {
        return;
      }
      if (targetUrlRef.current) {
        dismiss();
      }
    };

    document.addEventListener("mouseover", handleMouseOver, true);
    document.addEventListener("mouseout", handleMouseOut, true);
    document.addEventListener("mousedown", handleMouseDown, true);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("wheel", handleWheel, { passive: true });

    return () => {
      clearTimers();
      document.removeEventListener("mouseover", handleMouseOver, true);
      document.removeEventListener("mouseout", handleMouseOut, true);
      document.removeEventListener("mousedown", handleMouseDown, true);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("wheel", handleWheel);
    };
  }, [clearTimers, dismiss, scheduleClose]);

  const handleAppendToCanvas = async () => {
    if (!target || appending) return;
    setAppending(true);
    const label = preview?.title || target.fallbackTitle || target.url;
    const tid = toast.loading(`Loading "${label}" onto canvas...`);
    try {
      const article = await fetchUrlArticle(target.url);
      const store = useInvestigationStore.getState();
      const created = store.spawnBrowserCardFromArticle(
        article,
        target.parentSourceId
      );
      navigateWorkspace({ mode: "canvas" });
      toast.success(`Appended "${created.title}" to canvas`, { id: tid });
      dismiss();
    } catch (err) {
      toast.error((err as Error).message || "Could not append page", {
        id: tid,
      });
    } finally {
      setAppending(false);
    }
  };

  if (!target || typeof document === "undefined") return null;

  const width = mode === "live" ? 440 : 368;
  const estHeight = mode === "live" ? 340 : 280;
  const pos = computePopupPosition(target.anchorRect, width, estHeight);

  const displayDomain =
    preview?.domain ||
    (() => {
      try {
        return new URL(target.url).hostname.replace(/^www\./, "");
      } catch {
        return "web";
      }
    })();

  const isWiki =
    preview?.source_kind === "wikipedia" ||
    target.url.includes("wikipedia.org/wiki/");
  const isDiscussion =
    preview?.source_kind === "discussion" ||
    target.url.includes("news.ycombinator.com");

  return createPortal(
    <div
      role="dialog"
      aria-label="Web link quick view"
      data-testid="web-link-hover-preview"
      data-link-preview-popup="true"
      style={{ left: pos.left, top: pos.top, width }}
      onMouseEnter={() => {
        pointerOverPopupRef.current = true;
        if (closeTimerRef.current) {
          clearTimeout(closeTimerRef.current);
          closeTimerRef.current = null;
        }
      }}
      onMouseLeave={() => {
        pointerOverPopupRef.current = false;
        scheduleClose(180);
      }}
      className="fixed z-[90] overflow-hidden rounded-xl border border-zinc-200/95 bg-white/98 text-zinc-900 shadow-xl backdrop-blur-md"
    >
      {/* Minimal Header */}
      <div className="flex h-8 items-center justify-between gap-2 border-b border-zinc-100 bg-zinc-50/85 px-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          {isWiki ? (
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded bg-zinc-900 font-serif text-[10px] font-bold text-white">
              W
            </span>
          ) : isDiscussion ? (
            <MessageSquareQuote className="h-3.5 w-3.5 shrink-0 text-sky-600" />
          ) : (
            <Globe className="h-3.5 w-3.5 shrink-0 text-blue-600" />
          )}
          <span className="truncate font-mono text-[10.5px] text-zinc-500">
            {displayDomain}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            aria-label={
              mode === "live"
                ? "Switch quick view to summary"
                : "Switch quick view to live web frame"
            }
            onClick={() =>
              setMode((m) => (m === "summary" ? "live" : "summary"))
            }
            className={cn(
              "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors",
              mode === "live"
                ? "bg-zinc-900 text-white"
                : "text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900"
            )}
          >
            {mode === "live" ? (
              <>
                <FileText className="h-2.5 w-2.5" />
                Summary
              </>
            ) : (
              <>
                <Globe className="h-2.5 w-2.5" />
                Live
              </>
            )}
          </button>
          <button
            type="button"
            aria-label="Close quick view"
            onClick={dismiss}
            className="rounded p-0.5 text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-800"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Quick-View Body (genuinely scrollable, isolated from canvas wheel zoom/pan) */}
      {mode === "live" ? (
        <div
          className="h-[268px] w-full bg-white"
          onWheel={(e) => e.stopPropagation()}
        >
          <iframe
            src={target.url}
            title={preview?.title || target.fallbackTitle || displayDomain}
            className="h-full w-full border-0"
            sandbox="allow-same-origin allow-scripts allow-popups allow-forms"
          />
        </div>
      ) : (
        <div
          data-testid="link-preview-scroll-body"
          onWheel={(e) => e.stopPropagation()}
          className="nowheel max-h-[260px] overflow-y-auto overscroll-contain px-3.5 py-2.5"
        >
          {loading && !preview ? (
            <div className="space-y-2 py-1" data-testid="link-preview-loading">
              <div className="h-3.5 w-2/3 animate-pulse rounded bg-zinc-200/80" />
              <div className="h-2.5 w-full animate-pulse rounded bg-zinc-100" />
              <div className="h-2.5 w-11/12 animate-pulse rounded bg-zinc-100" />
              <div className="h-2.5 w-3/4 animate-pulse rounded bg-zinc-100" />
            </div>
          ) : (
            <div>
              <div className="flex items-start gap-2.5">
                <div className="min-w-0 flex-1">
                  <h4 className="text-[13.5px] font-semibold leading-snug text-zinc-950">
                    {preview?.title || target.fallbackTitle || displayDomain}
                  </h4>
                  {preview?.description && (
                    <p className="mt-0.5 text-[11px] font-medium text-zinc-400">
                      {preview.description}
                    </p>
                  )}
                </div>
                {preview?.thumbnail && (
                  <img
                    src={preview.thumbnail}
                    alt={preview.title}
                    className="h-14 w-14 shrink-0 rounded-lg border border-zinc-200/80 object-cover"
                  />
                )}
              </div>

              <div className="mt-2 space-y-2 text-[12px] leading-relaxed text-zinc-700">
                {(
                  preview?.extract ||
                  `Quick view for ${target.fallbackTitle || displayDomain}.`
                )
                  .split(/\n{2,}|\n/)
                  .map((block) => block.trim())
                  .filter(Boolean)
                  .map((block, idx) => {
                    const headingMatch = block.match(/^(={2,4})\s*(.+?)\s*\1$/);
                    if (headingMatch) {
                      const level = headingMatch[1].length;
                      return (
                        <h5
                          key={idx}
                          className={cn(
                            "pt-1 font-semibold tracking-tight text-zinc-900",
                            level <= 2 ? "text-[12px]" : "text-[11.5px] text-zinc-700"
                          )}
                        >
                          {headingMatch[2]}
                        </h5>
                      );
                    }
                    return <p key={idx}>{block}</p>;
                  })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Minimal Footer Actions */}
      <div className="flex items-center justify-between gap-2 border-t border-zinc-100 bg-zinc-50/75 px-2.5 py-1.5">
        <button
          type="button"
          disabled={appending}
          onClick={handleAppendToCanvas}
          className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-2 py-1 text-[10.5px] font-medium text-white transition-colors hover:bg-zinc-800 disabled:opacity-50"
        >
          {appending ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Plus className="h-3 w-3" />
          )}
          Append to canvas
        </button>

        <a
          href={target.url}
          target="_blank"
          rel="noreferrer"
          data-no-link-preview="true"
          className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10.5px] font-medium text-zinc-500 transition-colors hover:bg-zinc-200/70 hover:text-zinc-900"
        >
          Open
          <ExternalLink className="h-2.5 w-2.5" />
        </a>
      </div>
    </div>,
    document.body
  );
}
