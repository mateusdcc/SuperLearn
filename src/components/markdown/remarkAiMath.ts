import type { Root } from "mdast";
import type { Plugin } from "unified";

import { readTexDelimitedEquations, walkMarkdown, type Equation } from "@/lib/aiMathMarkdown";

function mathCode(equation: Equation) {
  return {
    hName: "code",
    hProperties: { className: ["language-math", equation.display ? "math-display" : "math-inline"] },
    hChildren: [{ type: "text" as const, value: equation.source }],
  };
}

/** Convert TeX delimiters before CommonMark interprets them as punctuation escapes. */
export const remarkAiMath: Plugin<[], Root> = function () {
  const parse = this.parser;
  if (!parse) return;
  this.parser = (markdown, file) => {
    if (!/\\[([]|\$\$/.test(markdown)) return parse(markdown, file);

    const original = parse(markdown, file) as Root;
    const replacements = new Map<number, Equation>();
    let result = "";
    let consumed = 0;
    for (const { from, to, ...equation } of readTexDelimitedEquations(markdown, original)) {
      result += markdown.slice(consumed, from);
      replacements.set(result.length, equation);
      result += "`superlearn-equation`";
      consumed = to;
    }
    const normalized = result + markdown.slice(consumed);
    const tree = replacements.size ? parse(normalized, file) as Root : original;
    walkMarkdown(tree, (node) => {
      const start = node.position?.start.offset;
      if (start === undefined) return;
      const replacement = replacements.get(start);
      if (node.type === "inlineCode" && replacement) {
        node.data = { ...node.data, ...mathCode(replacement) };
      } else if (node.type === "inlineMath" && normalized.startsWith("$$", start)) {
        node.data = { ...node.data, ...mathCode({ source: node.value, display: true }) };
      }
    });
    return tree;
  };
};
