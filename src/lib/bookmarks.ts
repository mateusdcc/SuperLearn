import type { CaseSessionState, SymlinkNodeModel, SymlinkTargetKind } from "@/types/investigation";

export const BOOKMARK_WIDTH = 230;
export const BOOKMARK_HEIGHT = 76;

export interface BookmarkTarget {
  caseId: string;
  id: string;
  kind: SymlinkTargetKind;
  title: string;
}

export function getReferenceTarget(session: CaseSessionState | undefined, id: string): BookmarkTarget | undefined {
  if (!session) return undefined;
  const collections = [
    ["note", session.notes], ["source", session.sources], ["pdf", session.pdfs],
    ["graph", session.graphs], ["goal", session.goals], ["flashcard", session.flashcards],
    ["image", session.images], ["archive", session.archives], ["group", session.groups],
  ] as const;
  for (const [kind, items] of collections) {
    const item = items?.find((entry) => entry.id === id);
    if (item) return { caseId: session.caseId, id, kind, title: item.title };
  }
}

type Sessions = Record<string, CaseSessionState>;

/** Bookmark references follow stable node IDs even if the original moves to a different folder. */
export function resolveSymlinkTarget(link: SymlinkNodeModel, sessions: Sessions): BookmarkTarget | undefined {
  const original = getReferenceTarget(sessions[link.targetCaseId], link.targetId);
  if (original?.kind === link.targetKind) return original;
  if (link.bookmark) {
    for (const session of Object.values(sessions)) {
      const target = getReferenceTarget(session, link.targetId);
      if (target?.kind === link.targetKind) return target;
    }
  }
}

export function resolveBookmarkTarget(session: CaseSessionState, id: string, sessions: Sessions): BookmarkTarget | undefined {
  const link = session.symlinks?.find((item) => item.id === id);
  return link ? resolveSymlinkTarget(link, sessions) : getReferenceTarget(session, id);
}

export function listBookmarks(sessions: Sessions): BookmarkTarget[] {
  return Object.values(sessions).flatMap((session) =>
    (session.bookmarks ?? []).flatMap((id) => {
      const target = getReferenceTarget(session, id);
      return target ? [target] : [];
    })
  );
}
