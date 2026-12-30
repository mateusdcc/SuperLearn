import { useInvestigationStore } from "@/store/useInvestigationStore";
import { parsePassageLink, resolvePassageText, passageLabel } from "./passageModel";

/** Canvas previews use the same live passage content as the rich editor. */
export function useLivePassageHtml(html: string, enabled = true) {
  return useInvestigationStore(state => {
    if (!enabled || !html.includes("data-passage-link")) return html;
    const root = new DOMParser().parseFromString(html, "text/html").body;
    root.querySelectorAll("[data-passage-link]").forEach(element => {
      const ref = parsePassageLink(element.getAttribute("data-passage-link") || "");
      if (!ref) return;
      const content = resolvePassageText(ref, state.cases, state.sessions);
      const prefix = content === undefined ? "⚠ " : element.getAttribute("data-passage-embed") === "true" ? "" : "↗ ";
      element.textContent = prefix + (content || passageLabel(ref));
    });
    return root.innerHTML;
  });
}
