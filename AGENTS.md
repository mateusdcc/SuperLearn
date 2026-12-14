# SuperLearn Workspace Rules

Follow these engineering rules on every feature added to SuperLearn:

## 1. Action & Command Palette Completeness (Mandatory)
- Every user-facing feature that exposes an action (creating a node type, uploading/importing media or PDFs, switching modes, opening a panel/modal, running an AI or layout tool, searching a new surface, vault/canvas operations) **MUST** be registered in the central action registry (`src/lib/commandActions.ts`).
- Because `CommandPalette` (`⌘K`) and `Settings → Hotkeys` both consume `src/lib/commandActions.ts`:
  1. Registering an action automatically adds it to the **Command Palette** (`⌘K`) with its live shortcut badge.
  2. Registering an action automatically makes it bindable/rebindable in **Settings → Hotkeys** (single-key or modifier combos like `⌘⇧P` / `Alt+P`).
  3. Never add a standalone toolbar button, menu item, or keyboard shortcut without registering its action in `src/lib/commandActions.ts`.

## 2. Metadata & Persistence Discipline
- Node-level view/display preferences (such as PDF scroll/pagination settings, note colors, collapse state) belong on the node's own metadata model so they persist per-vault in `_canvas.superlearn.json` and browser storage.
- Keep `src-tauri/src/storage.rs` and `src/store/useInvestigationStore.ts` in sync whenever new per-canvas collections or settings fields are added.

## 3. Verification Before Finishing
- Run `npm run build` (`tsc && vite build`) and `cd src-tauri && cargo check --message-format=short`.
- Add or update Playwright E2E tests covering every new user-facing workflow and run the suite against a local Vite server, shutting down any temporary dev server afterward.
