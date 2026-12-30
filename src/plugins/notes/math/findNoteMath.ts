export interface NoteMathMatch {
  startLine: number;
  endLine: number;
  start: number;
  end: number;
  source: string;
  display: boolean;
  draft?: boolean;
}

/** Lines are contiguous paragraphs; hard breaks can also occur within a paragraph. */
export function findNoteMath(lines: readonly string[], includeDraft = false): NoteMathMatch[] {
  const matches: NoteMathMatch[] = [];
  for (let line = 0; line < lines.length; line++) {
    const text = lines[line];
    const display = text.match(/^\s*\$\$([\s\S]*?)\$\$\s*$/);
    if (display && display[1].trim() && !display[1].includes("\0")) {
      matches.push({ startLine: line, endLine: line, start: 0, end: text.length, source: display[1].trim(), display: true });
      continue;
    }

    if (text.trim() === "$$") {
      let endLine = line + 1;
      while (endLine < lines.length && lines[endLine].trim() !== "$$" && !lines[endLine].includes("\0")) endLine++;
      if (lines[endLine]?.trim() === "$$") {
        const source = lines.slice(line + 1, endLine).join("\n").trim();
        if (source) {
          matches.push({ startLine: line, endLine, start: 0, end: lines[endLine].length, source, display: true });
        }
        line = endLine;
        continue;
      }
      if (includeDraft && endLine === lines.length) {
        const source = lines.slice(line + 1).join("\n").trim();
        if (source) {
          const last = lines.length - 1;
          matches.push({ startLine: line, endLine: last, start: 0, end: lines[last].length, source, display: true, draft: true });
        }
        break;
      }
    }

    if (includeDraft && line === lines.length - 1) {
      const draft = text.match(/^\s*\$\$((?:(?!\$\$|\0)[\s\S])+)$/)?.[1].trim();
      if (draft) {
        matches.push({ startLine: line, endLine: line, start: 0, end: text.length, source: draft, display: true, draft: true });
        continue;
      }
    }

    let start = -1;
    for (let offset = 0; offset < text.length; offset++) {
      const char = text[offset];
      if (char === "\n" || char === "\0") start = -1;
      if (char === "\\") {
        offset++;
        continue;
      }
      if (char !== "$") continue;
      if (text[offset + 1] === "$") {
        start = -1;
        while (text[offset + 1] === "$") offset++;
        continue;
      }
      if (start !== -1 && !/\s/.test(text[offset - 1] ?? " ") && !/\d/.test(text[offset + 1] ?? "")) {
        matches.push({ startLine: line, endLine: line, start, end: offset + 1, source: text.slice(start + 1, offset), display: false });
        start = -1;
      } else {
        start = text[offset + 1] && !/\s/.test(text[offset + 1]) ? offset : -1;
      }
    }
    if (includeDraft && line === lines.length - 1 && start !== -1) {
      const source = text.slice(start + 1).trim();
      if (source) matches.push({ startLine: line, endLine: line, start, end: text.length, source, display: false, draft: true });
    }
  }
  return matches;
}
