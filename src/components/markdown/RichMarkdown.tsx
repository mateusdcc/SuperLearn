import React, { useLayoutEffect, useMemo, useRef } from "react";
import ReactMarkdown, { Components, defaultUrlTransform } from "react-markdown";
import { parsePassageLink } from "@/plugins/passages/passageModel";
import { openPassage } from "@/plugins/passages/passageNavigation";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { HighlightColor, SourceHighlight } from "@/types/investigation";
import { cn } from "@/lib/utils";
import { remarkAiMath } from "./remarkAiMath";

const REMARK_PLUGINS = [remarkGfm, remarkMath];
const AI_REMARK_PLUGINS = [...REMARK_PLUGINS, remarkAiMath];
const REHYPE_PLUGINS = [rehypeKatex, rehypeHighlight];

const HIGHLIGHT_CLASSES: Record<HighlightColor, string> = {
  yellow: "bg-[#fef08a] text-zinc-900",
  green: "bg-[#bbf7d0] text-zinc-900",
  blue: "bg-[#bae6fd] text-zinc-900",
  rose: "bg-[#fecdd3] text-zinc-900",
};

interface RichMarkdownProps {
  content: string;
  aiMath?: boolean;
  className?: string;
  inverted?: boolean;
  highlights?: SourceHighlight[];
  onLinkClick?: (url: string, label: string) => void;
  onHighlightClick?: (highlight: SourceHighlight) => void;
}

const MemoMarkdownAst = React.memo(
  function MemoMarkdownAst({
    content,
    components,
    aiMath,
  }: {
    content: string;
    components?: Components;
    aiMath: boolean;
  }) {
    return (
      <ReactMarkdown
        remarkPlugins={aiMath ? AI_REMARK_PLUGINS : REMARK_PLUGINS}
        rehypePlugins={REHYPE_PLUGINS}
        components={components}
        urlTransform={url => parsePassageLink(url) ? url : defaultUrlTransform(url)}
      >
        {content}
      </ReactMarkdown>
    );
  },
  (prev, next) =>
    prev.content === next.content && prev.components === next.components && prev.aiMath === next.aiMath
);

function unwrapHighlights(root: HTMLElement) {
  const marks = root.querySelectorAll("mark[data-sl-hl]");
  if (marks.length === 0) return;
  const touchedParents = new Set<Node>();
  marks.forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    while (mark.firstChild) {
      parent.insertBefore(mark.firstChild, mark);
    }
    parent.removeChild(mark);
    touchedParents.add(parent);
  });
  touchedParents.forEach((p) => p.normalize());
}

function applyHighlightsToDom(root: HTMLElement, highlights: SourceHighlight[]) {
  if (!highlights || highlights.length === 0) return;

  for (const hl of highlights) {
    const needle = hl.text.replace(/\s+/g, " ").trim().toLowerCase();
    if (needle.length < 3) continue;

    // Collect text nodes with whitespace-normalized character mapping so highlights
    // work seamlessly across <strong>, <em>, and <a> Wikipedia links!
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        const el = node.parentElement;
        if (!el) return NodeFilter.FILTER_REJECT;
        if (el.closest("pre, code, .katex")) {
          return NodeFilter.FILTER_REJECT;
        }
        return node.nodeValue && node.nodeValue.length > 0
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_REJECT;
      },
    });

    const chars: string[] = [];
    const charNodes: Text[] = [];
    const charOffsets: number[] = [];
    let prevWasSpace = true;

    let current = walker.nextNode() as Text | null;
    while (current) {
      const val = current.nodeValue || "";
      for (let i = 0; i < val.length; i++) {
        const ch = val[i];
        const isWs = /\s/.test(ch);
        if (isWs) {
          if (!prevWasSpace) {
            chars.push(" ");
            charNodes.push(current);
            charOffsets.push(i);
            prevWasSpace = true;
          }
        } else {
          chars.push(ch.toLowerCase());
          charNodes.push(current);
          charOffsets.push(i);
          prevWasSpace = false;
        }
      }
      current = walker.nextNode() as Text | null;
    }

    const haystack = chars.join("");
    let matchIdx = haystack.indexOf(needle);
    for (let i = 0; i < (hl.occurrence ?? 0) && matchIdx !== -1; i++) {
      matchIdx = haystack.indexOf(needle, matchIdx + needle.length);
    }
    if (matchIdx === -1) continue;

    const matchEnd = matchIdx + needle.length - 1;
    // Group contiguous character ranges per Text node
    const segments: { node: Text; start: number; end: number }[] = [];
    for (let p = matchIdx; p <= matchEnd; p++) {
      const node = charNodes[p];
      const off = charOffsets[p];
      const last = segments[segments.length - 1];
      if (last && last.node === node) {
        last.end = off + 1;
      } else {
        segments.push({ node, start: off, end: off + 1 });
      }
    }

    const colorClass = HIGHLIGHT_CLASSES[hl.color] || HIGHLIGHT_CLASSES.yellow;

    // Wrap segments in reverse order so splitText never shifts earlier offsets
    for (let s = segments.length - 1; s >= 0; s--) {
      const seg = segments[s];
      try {
        let targetNode = seg.node;
        const textLen = targetNode.nodeValue?.length ?? 0;
        if (seg.start < 0 || seg.end > textLen || seg.start >= seg.end) {
          continue;
        }
        if (seg.end < textLen) {
          targetNode.splitText(seg.end);
        }
        if (seg.start > 0) {
          targetNode = targetNode.splitText(seg.start);
        }
        const mark = document.createElement("mark");
        mark.setAttribute("data-sl-hl", hl.id);
        mark.setAttribute("data-sl-hl-color", hl.color);
        mark.title = "Click highlight to extract or remove";
        mark.className = `cursor-pointer rounded-[2px] px-[1px] transition-opacity hover:opacity-85 ${colorClass}`;
        targetNode.parentNode?.insertBefore(mark, targetNode);
        mark.appendChild(targetNode);
      } catch {
        // Ignore split edge cases
      }
    }
  }
}

export const RichMarkdown = React.memo(
  function RichMarkdown({
    content,
    className,
    aiMath = false,
    inverted = false,
    highlights,
    onLinkClick,
    onHighlightClick,
  }: RichMarkdownProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const linkHandlerRef = useRef(onLinkClick);
    linkHandlerRef.current = onLinkClick;
    const hlClickRef = useRef(onHighlightClick);
    hlClickRef.current = onHighlightClick;
    const hasLinkHandler = Boolean(onLinkClick);

    const components = useMemo<Components | undefined>(() => {
      return {
        a: ({ href, children, ...props }) => {
          const label =
            typeof children === "string"
              ? children
              : React.Children.toArray(children)
                  .map((c) => (typeof c === "string" ? c : ""))
                  .join("")
                  .trim();
          return (
            <a
              {...props}
              href={href}
              data-preview-title={label || undefined}
              onClick={(e) => {
                if (!href) return;
                const ref = parsePassageLink(href);
                if (ref) { e.preventDefault(); e.stopPropagation(); openPassage(ref); return; }
                if (linkHandlerRef.current) {
                  e.preventDefault();
                  e.stopPropagation();
                  linkHandlerRef.current(href, label || href);
                }
              }}
              className="cursor-pointer rounded-xs bg-blue-50/70 px-0.5 font-medium text-blue-700 underline decoration-blue-300 underline-offset-2 transition-colors hover:bg-blue-100 hover:text-blue-900"
            >
              {children}
            </a>
          );
        },
      };
    }, [hasLinkHandler]);

    // Apply persistent DOM highlights after Markdown renders and always cleanly
    // unwrap before React reconciles content changes or unmounts.
    useLayoutEffect(() => {
      const root = containerRef.current;
      if (!root) return;
      unwrapHighlights(root);
      if (highlights && highlights.length > 0) {
        applyHighlightsToDom(root, highlights);
      }
      return () => {
        unwrapHighlights(root);
      };
    }, [content, highlights]);

    const handleContainerClick = (e: React.MouseEvent<HTMLDivElement>) => {
      if (!hlClickRef.current || !highlights || highlights.length === 0) return;
      // Don't intercept if user is dragging a text selection or clicking a Wikipedia link
      const sel = window.getSelection()?.toString().trim() || "";
      if (sel.length > 0) return;
      const target = e.target as HTMLElement | null;
      if (!target || target.closest("a")) return;
      const mark = target.closest("mark[data-sl-hl]");
      if (!mark) return;
      const hlId = mark.getAttribute("data-sl-hl");
      const found = highlights.find((h) => h.id === hlId);
      if (found) {
        e.stopPropagation();
        hlClickRef.current(found);
      }
    };

    return (
      <div
        ref={containerRef}
        data-passage-source-text
        onClick={handleContainerClick}
        className={cn(
          "prose prose-sm max-w-none leading-relaxed",
          inverted
            ? "prose-invert prose-headings:text-[#f4f4ef] prose-p:text-[#d1d0c5] prose-strong:text-[#f4f4ef] prose-code:text-[#e2b714] prose-blockquote:border-l-[#646669] prose-blockquote:text-[#a8a79d]"
            : "prose-zinc prose-headings:font-semibold prose-headings:tracking-tight prose-a:text-blue-600 prose-a:no-underline hover:prose-a:underline prose-pre:border prose-pre:border-zinc-200 prose-pre:bg-zinc-50 prose-code:rounded prose-code:bg-zinc-100 prose-code:px-1 prose-code:py-0.5 prose-code:before:content-none prose-code:after:content-none",
          className
        )}
      >
        <MemoMarkdownAst content={content} components={components} aiMath={aiMath} />
      </div>
    );
  },
  (prev, next) =>
    prev.content === next.content &&
    prev.className === next.className &&
    prev.aiMath === next.aiMath &&
    prev.inverted === next.inverted &&
    prev.highlights === next.highlights &&
    Boolean(prev.onLinkClick) === Boolean(next.onLinkClick) &&
    Boolean(prev.onHighlightClick) === Boolean(next.onHighlightClick)
);
