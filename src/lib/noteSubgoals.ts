import type {
  CaseDefinition,
  CaseSessionState,
  FieldNote,
  ResearchSubgoal,
} from "@/types/investigation";
import {
  SUBGOALS_AGGREGATOR_KIND,
  getNoteAggregator,
  listAllVaultCanvases,
  resolveAggregatorDestination,
} from "./aggregators";

export interface NoteTask {
  id: number;
  title: string;
  motivation: string;
  completed: boolean;
  children: NoteTask[];
}

const TASK = /^([ \t]*)(?:[-*+]\s+)?\[([ xX])\](?:\s+(.*))?$/;
const TASK_ITEM = 'li[data-type="taskItem"], li[data-checked]';

function readTaskList(container: Element) {
  return Array.from(container.querySelectorAll<HTMLElement>(TASK_ITEM));
}

function parseTaskDocument(html: string) {
  const body = new DOMParser().parseFromString(html, "text/html").body;
  // Older editors sometimes saved Markdown checkboxes as ordinary bullets.
  for (const list of Array.from(body.querySelectorAll("ul:not([data-type='taskList'])")).reverse()) {
    let target: Element | undefined;
    let taskRun: boolean | undefined;
    for (const item of Array.from(list.children)) {
      const block = item.firstElementChild?.tagName === "P" ? item.firstElementChild : item;
      const match = block.innerHTML.match(/^\s*\[([ xX])\](?:\s|&nbsp;|$)*/);
      const isTask = Boolean(match);
      if (!target || taskRun !== isTask) {
        target = list.cloneNode() as Element;
        if (isTask) target.setAttribute("data-type", "taskList");
        list.before(target);
        taskRun = isTask;
      }
      if (match) {
        block.innerHTML = block.innerHTML.slice(match[0].length);
        if (block === item) {
          const paragraph = body.ownerDocument.createElement("p");
          for (const child of Array.from(item.childNodes)) {
            if (child instanceof Element && child.matches("ul, ol, blockquote")) break;
            paragraph.append(child);
          }
          item.prepend(paragraph);
        }
        item.setAttribute("data-type", "taskItem");
        item.setAttribute("data-checked", String(match[1] !== " "));
      }
      target.append(item);
    }
    list.remove();
  }
  // Notes imported as plain text can still contain Markdown checklist lines.
  for (const paragraph of Array.from(body.querySelectorAll("p"))) {
    if (paragraph.closest(TASK_ITEM)) continue;
    const lines = paragraph.innerHTML.replace(/<br\s*\/?\s*>/gi, "\n");
    if (!lines.split("\n").some((line) => TASK.test(line))) continue;
    const replacement = body.ownerDocument.createElement("div");
    replacement.innerHTML = markdownTasksToHtml(lines, (line) => line);
    paragraph.replaceWith(...replacement.childNodes);
  }
  return body;
}

export function normalizeMarkdownChecklists(html: string) {
  return /\[[ xX]\]/.test(html) ? parseTaskDocument(html).innerHTML : html;
}

export function markdownTasksToHtml(text: string, escape: (line: string) => string) {
  const lines = text.split(/\r?\n/);
  if (!lines.some((line) => TASK.test(line))) return "";
  const root: { indent: number; html: string; children: typeof root[] } = {
    indent: -1, html: "", children: [],
  };
  const blocks: (string | typeof root)[] = [];
  let parents = [root];
  for (const line of lines) {
    const task = line.match(TASK);
    if (task) {
      const indent = task[1].replace(/\t/g, "    ").length;
      while (parents.length > 1 && parents[parents.length - 1].indent >= indent) parents.pop();
      const parent = parents[parents.length - 1];
      const item = { indent, html: `<p>${escape(task[3] ?? "")}</p>`, children: [] as typeof root[],
        checked: task[2] !== " " };
      if (parent === root) blocks.push(item);
      else parent.children.push(item);
      parents.push(item);
    } else if (line.trim() && !/^\s*[-*_]{1,3}\s*$/.test(line)) {
      if (parents.length > 1 && /^\s{2,}/.test(line)) {
        parents[parents.length - 1].html += `<p>${escape(line.trim())}</p>`;
      } else {
        blocks.push(`<p>${escape(line)}</p>`);
        parents = [root];
      }
    }
  }
  const list = (items: typeof root[]): string => items.length
    ? `<ul data-type="taskList">${items.map((item) =>
        `<li data-type="taskItem" data-checked="${"checked" in item && item.checked}">${item.html}${list(item.children)}</li>`).join("")}</ul>`
    : "";
  return blocks.map((block) => typeof block === "string" ? block : list([block])).join("");
}

export function readNoteTasks(html: string): NoteTask[] {
  const body = parseTaskDocument(html);
  const items = readTaskList(body);
  const byElement = new Map<HTMLElement, NoteTask>();
  const roots: NoteTask[] = [];

  items.forEach((item, id) => {
    const content = item.querySelector(":scope > div") ?? item;
    const paragraphs = Array.from(content.children).filter((block) =>
      !block.matches("ul, ol, label"));
    const title = paragraphs.shift()?.textContent?.trim() ?? "";
    if (!title) return;
    const motivation = paragraphs.map((p) => p.textContent?.trim() ?? "");
    if (item === item.parentElement?.lastElementChild && !item.parentElement.closest(TASK_ITEM)) {
      let next = item.parentElement.nextElementSibling;
      while (next?.matches("p, blockquote, hr")) {
        const text = next.textContent?.trim();
        if (text && !/^[-*_]{1,3}$/.test(text)) motivation.push(text);
        next = next.nextElementSibling;
      }
    }
    const task = { id, title, motivation: motivation.filter(Boolean).join("\n"),
      completed: item.dataset.checked === "true", children: [] };
    byElement.set(item, task);
    const parent = item.parentElement?.closest<HTMLElement>(TASK_ITEM);
    (parent && byElement.get(parent)?.children || roots).push(task);
  });
  return roots;
}

export function toggleTaskInNote(html: string, taskId: number) {
  const body = parseTaskDocument(html);
  const task = readTaskList(body)[taskId];
  if (!task) return null;
  const checked = task.dataset.checked !== "true";
  task.dataset.checked = String(checked);
  const input = task.querySelector(":scope > label input");
  if (input) input.toggleAttribute("checked", checked);
  return body.innerHTML;
}

export function getNoteSubgoalTargets(session: CaseSessionState, noteId: string, rootTitle: string) {
  const archives = session.archives;
  const ownerId = archives.find((archive) => archive.memberIds.includes(noteId))?.id;
  let current = archives.find((archive) => archive.id === ownerId);
  const visited = new Set<string>();
  while (current?.stack && !visited.has(current.id)) {
    visited.add(current.id);
    current = archives.find((archive) => archive.id === current?.parentArchiveId);
  }
  const parentId = current?.parentArchiveId ?? null;
  const label = (id: string | null) => id ? archives.find((archive) => archive.id === id)?.title : rootTitle;
  const own = current?.id ?? null;
  const options: { id: string | null; label: string }[] = [{ id: own, label: label(own) ?? rootTitle }];
  if (current) options.push({ id: parentId, label: `Parent · ${label(parentId) ?? rootTitle}` });
  for (const archive of archives.filter((archive) => !archive.stack && archive.id !== own)) {
    const parent = archive.parentArchiveId ?? null;
    if (parent === own) options.push({ id: archive.id, label: `Child · ${archive.title}` });
    else if (current && parent === parentId) options.push({ id: archive.id, label: `Sibling · ${archive.title}` });
  }
  return options;
}

export function countNoteTasks(tasks: NoteTask[]): [number, number] {
  return tasks.reduce<[number, number]>(
    ([total, done], task) => {
      const [nested, completed] = countNoteTasks(task.children);
      return [total + 1 + nested, done + Number(task.completed) + completed];
    },
    [0, 0]
  );
}

export function flattenNoteTaskTitles(tasks: NoteTask[], max = 5): string[] {
  const titles: string[] = [];
  const walk = (list: NoteTask[]) => {
    for (const t of list) {
      if (titles.length >= max) return;
      titles.push(t.title);
      if (t.children.length > 0) walk(t.children);
    }
  };
  walk(tasks);
  return titles;
}

export interface AggregatedNoteSubgoalsEntry {
  note: FieldNote;
  tasks: NoteTask[];
  sourceCaseId?: string;
  sourceCaseTitle?: string;
  collapsible?: boolean;
}

export interface SubgoalGroup {
  id: string | null;
  title: string;
  manual: ResearchSubgoal[];
  notes: AggregatedNoteSubgoalsEntry[];
  children: SubgoalGroup[];
}

export function collectVaultSubgoalGroups(
  cases: CaseDefinition[],
  sessions: Record<string, CaseSessionState>,
  activeCaseId: string,
  scope: string | null
): SubgoalGroup {
  const activeSession = sessions[activeCaseId];
  const allCanvases = listAllVaultCanvases(cases, sessions);
  // Map destination canvasUid -> aggregated note entries from ANYWHERE in the vault
  const byTargetUid = new Map<string, AggregatedNoteSubgoalsEntry[]>();

  for (const c of cases) {
    const sess = sessions[c.id];
    if (!sess) continue;
    for (const note of sess.notes) {
      const att = getNoteAggregator(note, SUBGOALS_AGGREGATOR_KIND);
      if (!att) continue;
      const resolved = resolveAggregatorDestination(
        att,
        note.id,
        c.id,
        cases,
        sessions,
        allCanvases
      );
      if (resolved.status !== "valid") continue;
      const tasks = readNoteTasks(note.html);
      if (tasks.length === 0) continue;
      const targetUid = resolved.destination.canvasUid;
      const collapsible =
        att.options?.collapsible !== undefined
          ? att.options.collapsible !== false
          : note.subgoalAggregator?.collapsible !== false;
      const existing = byTargetUid.get(targetUid) ?? [];
      existing.push({
        note,
        tasks,
        sourceCaseId: c.id,
        sourceCaseTitle: c.title,
        collapsible,
      });
      byTargetUid.set(targetUid, existing);
    }
  }

  const visited = new Set<string | null>();
  const collect = (
    id: string | null,
    title: string,
    manual: ResearchSubgoal[]
  ): SubgoalGroup => {
    visited.add(id);
    const canvasUid = id ?? activeCaseId;
    const children = (activeSession?.archives || [])
      .filter(
        (archive) =>
          (archive.parentArchiveId ?? null) === id && !visited.has(archive.id)
      )
      .map((archive) =>
        collect(archive.id, archive.title, archive.subgoals ?? [])
      )
      .filter(
        (group) =>
          group.notes.length || group.manual.length || group.children.length
      );
    return {
      id,
      title,
      notes: byTargetUid.get(canvasUid) ?? [],
      children,
      manual,
    };
  };

  return collect(scope, "", []);
}

export function collectSubgoalGroups(session: CaseSessionState, scope: string | null): SubgoalGroup {
  const byTarget = new Map<string | null, AggregatedNoteSubgoalsEntry[]>();
  for (const note of session.notes) {
    const att = getNoteAggregator(note, SUBGOALS_AGGREGATOR_KIND);
    if (!att) continue;
    const configured = note.subgoalAggregator?.targetArchiveId;
    const fallback = getNoteSubgoalTargets(session, note.id, "")[0].id;
    const target =
      configured === null ||
      session.archives.some((archive) => archive.id === configured)
        ? configured ?? null
        : configured === undefined
        ? fallback
        : null;
    if (
      configured !== undefined &&
      configured !== null &&
      !session.archives.some((archive) => archive.id === configured)
    ) {
      continue;
    }
    const tasks = readNoteTasks(note.html);
    if (tasks.length) {
      byTarget.set(target, [
        ...(byTarget.get(target) ?? []),
        {
          note,
          tasks,
          sourceCaseId: session.caseId,
          collapsible: note.subgoalAggregator?.collapsible !== false,
        },
      ]);
    }
  }

  const visited = new Set<string | null>();
  const collect = (id: string | null, title: string, manual: ResearchSubgoal[]): SubgoalGroup => {
    visited.add(id);
    const children = session.archives
      .filter((archive) => (archive.parentArchiveId ?? null) === id && !visited.has(archive.id))
      .map((archive) => collect(archive.id, archive.title, archive.subgoals ?? []))
      .filter((group) => group.notes.length || group.manual.length || group.children.length);
    return { id, title, notes: byTarget.get(id) ?? [], children, manual };
  };
  return collect(scope, "", []);
}
