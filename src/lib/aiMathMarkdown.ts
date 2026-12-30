import type { Root, RootContent } from "mdast";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkMath from "remark-math";

export interface Equation {
  source: string;
  display: boolean;
}

interface DelimitedEquation extends Equation {
  from: number;
  to: number;
}

export function walkMarkdown(node: Root | RootContent, visit: (node: Root | RootContent) => boolean | void) {
  if (visit(node) === false || !("children" in node)) return;
  for (const child of node.children) walkMarkdown(child as RootContent, visit);
}

export function readTexDelimitedEquations(markdown: string, original: Root): DelimitedEquation[] {
  const protectedRanges: { start: number; end: number }[] = [];
  walkMarkdown(original, (node) => {
    if (!["code", "inlineCode", "html", "link", "image", "definition", "math", "inlineMath"].includes(node.type)) return;
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start !== undefined && end !== undefined) protectedRanges.push({ start, end });
    return false;
  });

  const tokens = markdown.matchAll(/\\[()[\]]/g);
  const matches: DelimitedEquation[] = [];
  let rangeIndex = 0;
  let opening: { index: number; delimiter: string } | undefined;
  for (const token of tokens) {
    const index = token.index ?? 0;
    while (protectedRanges[rangeIndex]?.end <= index) rangeIndex++;
    const range = protectedRanges[rangeIndex];
    if (range && range.start <= index) continue;
    // An odd number of preceding slashes escapes the opener or closer.
    let slashes = 0;
    while (markdown[index - slashes - 1] === "\\") slashes++;
    if (slashes % 2) continue;
    const delimiter = token[0][1];
    if (delimiter === "(" || delimiter === "[") {
      opening = { index, delimiter };
      continue;
    }
    if (!opening || (opening.delimiter === "(" ? delimiter !== ")" : delimiter !== "]")) continue;
    const source = markdown.slice(opening.index + 2, index).trim();
    const crossedCode = Boolean(protectedRanges[rangeIndex - 1]?.start > opening.index);
    if (source && !crossedCode && (delimiter === "]" || !source.includes("\n\n"))) {
      matches.push({ from: opening.index, to: index + 2, source, display: delimiter === "]" });
    }
    opening = undefined;
  }
  return matches;
}

const parser = unified().use(remarkParse).use(remarkMath);

export function prepareAiNoteMath(markdown: string) {
  const tree = parser.parse(markdown);
  const equations = readTexDelimitedEquations(markdown, tree);
  let hasMath = equations.length > 0;
  walkMarkdown(tree, (node) => {
    if (node.type === "inlineMath" || node.type === "math") hasMath = true;
  });

  let result = "";
  let consumed = 0;
  for (const { from, to, source, display } of equations) {
    result += markdown.slice(consumed, from);
    result += display ? `\n\n$$\n${source}\n$$\n\n` : `$${source.replace(/\s*\n\s*/g, " ")}$`;
    consumed = to;
  }
  return { markdown: result + markdown.slice(consumed), hasMath };
}
