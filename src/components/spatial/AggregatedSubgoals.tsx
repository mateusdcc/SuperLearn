import { ArrowUpRight } from "lucide-react";
import type { NoteTask, SubgoalGroup } from "@/lib/noteSubgoals";

export function AggregatedSubgoals({
  group,
  activeCaseId,
  onJump,
  onToggleTask,
  onToggleManual,
  onJumpGroup,
}: {
  group: SubgoalGroup;
  activeCaseId?: string;
  onJump: (noteId: string, sourceCaseId?: string) => void;
  onToggleTask: (noteId: string, taskId: number, sourceCaseId?: string) => void;
  onToggleManual: (id: string, archiveId: string | null) => void;
  onJumpGroup: (archiveId: string) => void;
}) {
  function tasks(
    noteId: string,
    noteTitle: string,
    items: NoteTask[],
    collapsible: boolean,
    sourceCaseId?: string
  ) {
    return (
      <ul className="space-y-1">
        {items.map((task) => {
          const row = (
            <div
              className="flex items-start gap-1.5 text-[11.5px] leading-4"
              title={task.motivation || undefined}
            >
              <input
                type="checkbox"
                className="mt-0.5 size-3 shrink-0 accent-zinc-900"
                aria-label={task.title}
                checked={task.completed}
                onChange={() => onToggleTask(noteId, task.id, sourceCaseId)}
              />
              <span
                className={
                  task.completed
                    ? "min-w-0 flex-1 line-through text-zinc-400"
                    : "min-w-0 flex-1"
                }
              >
                {task.title}
              </span>
              <button
                type="button"
                className="shrink-0 text-zinc-500 hover:text-zinc-900"
                aria-label={`Jump to ${noteTitle}`}
                onClick={() => onJump(noteId, sourceCaseId)}
              >
                <ArrowUpRight className="size-3.5" />
              </button>
            </div>
          );
          return (
            <li key={task.id}>
              {task.children.length > 0 && collapsible ? (
                <details open>
                  <summary className="cursor-pointer marker:text-zinc-400">
                    <div className="inline-block w-[calc(100%-16px)] align-top">
                      {row}
                    </div>
                  </summary>
                  <div className="ml-4 mt-1">
                    {tasks(noteId, noteTitle, task.children, collapsible, sourceCaseId)}
                  </div>
                </details>
              ) : (
                <>
                  {row}
                  {task.children.length > 0 && (
                    <div className="ml-4 mt-1">
                      {tasks(noteId, noteTitle, task.children, collapsible, sourceCaseId)}
                    </div>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  function renderGroup(current: SubgoalGroup) {
    return (
      <div className="space-y-2">
        {current.manual.map((sg) => (
          <div
            key={sg.id}
            className="flex items-start gap-1.5 text-[11.5px] leading-4"
            title={sg.description}
          >
            <input
              type="checkbox"
              className="mt-0.5 size-3 shrink-0 accent-zinc-900"
              aria-label={sg.title}
              checked={sg.completed}
              onChange={() => onToggleManual(sg.id, current.id)}
            />
            <span className="min-w-0 flex-1">{sg.title}</span>
            {current.id && (
              <button
                type="button"
                aria-label={`Open ${current.title}`}
                onClick={() => onJumpGroup(current.id!)}
              >
                <ArrowUpRight className="size-3.5" />
              </button>
            )}
          </div>
        ))}
        {current.notes.map(({ note, tasks: noteTasks, sourceCaseId, sourceCaseTitle, collapsible }) => {
          const isExternal =
            Boolean(sourceCaseId && activeCaseId && sourceCaseId !== activeCaseId);
          const allowCollapse =
            collapsible !== undefined
              ? collapsible
              : note.subgoalAggregator?.collapsible !== false;
          return (
            <div key={`${sourceCaseId ?? ""}:${note.id}`} className="px-1">
              {!allowCollapse ? (
                tasks(note.id, note.title, noteTasks, false, sourceCaseId)
              ) : (
                <details open>
                  <summary className="mb-1 flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-zinc-600">
                    <span className="truncate">{note.title}</span>
                    {isExternal && sourceCaseTitle && (
                      <span className="shrink-0 rounded bg-zinc-100 px-1 py-0 font-mono text-[9px] text-zinc-500">
                        from {sourceCaseTitle}
                      </span>
                    )}
                  </summary>
                  {tasks(note.id, note.title, noteTasks, true, sourceCaseId)}
                </details>
              )}
            </div>
          );
        })}
        {current.children.map((child) => (
          <details
            key={child.id}
            className="rounded-md border border-zinc-200 px-2 py-1"
          >
            <summary className="cursor-pointer text-[11.5px] font-semibold text-zinc-700">
              {child.title}
            </summary>
            <div className="mt-2">{renderGroup(child)}</div>
          </details>
        ))}
      </div>
    );
  }

  return renderGroup(group);
}

export function countAggregatedSubgoals(group: SubgoalGroup): [number, number] {
  const checklist = (tasks: NoteTask[]): [number, number] =>
    tasks.reduce<[number, number]>(
      ([total, done], task) => {
        const [nested, completed] = checklist(task.children);
        return [total + 1 + nested, done + Number(task.completed) + completed];
      },
      [0, 0]
    );
  const own = checklist(group.notes.flatMap(({ tasks }) => tasks));
  return group.children.map(countAggregatedSubgoals).reduce<[number, number]>(
    ([total, done], [count, completed]) => [total + count, done + completed],
    [
      own[0] + group.manual.length,
      own[1] + group.manual.filter((sg) => sg.completed).length,
    ]
  );
}
