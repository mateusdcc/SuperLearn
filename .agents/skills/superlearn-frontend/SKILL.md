---
name: superlearn-frontend
description: >-
  Use whenever creating, modifying, or reviewing any frontend UI component,
  spatial canvas node, inspector view, sidebar panel, settings section, store
  slice, hotkey/command, or platform call in SuperLearn (`src/`). Enforces
  component reuse, consistent Heptabase-inspired Zinc design tokens, and the
  SOLID + Microkernel plugin architecture.
---

# SuperLearn Frontend Design & Microkernel Skill

Keep SuperLearn's UI cohesive, fast, and maintainable by **reusing existing primitives first** and extending the **Microkernel (`src/kernel/`) + Plugin (`src/plugins/`)** boundaries rather than growing monolithic files.

## 1. Reuse Before Creating (Mandatory Lookup Order)

Before writing new JSX, CSS, or utility code, check [the Component & Primitive Catalog](./references/component-catalog.md) in this exact order:

1. **Core UI Primitives (`src/components/ui/`)**:
   - Actions & tags: `Button` (`default | destructive | outline | secondary | ghost | link`, sizes `default | sm | lg | icon`), `Badge`.
   - Overlays & forms: `Dialog*`, `Popover*`, `DropdownMenu*`, `ContextMenu*`, `Tooltip*`, `Tabs*`, `MobileDrawer*`, `Command*`, `Select*`, `SwitchToggle`, `Slider`, `ScrollArea`, `TextInput`, `TextArea`, `ProgressBar`.
   - **Rule**: Never write raw styled modals, dropdowns, switches, sliders, or custom tooltip wrappers when a Radix primitive already exists in `src/components/ui/`.
2. **Spatial Canvas Node Primitives (`src/components/spatial/nodes/shared.tsx`)**:
   - Always reuse `CARD_PALETTES`, `NodeAction`, `DebouncedInlineInput`, and `CanvasReaderDetail`.
   - Never hardcode per-node color maps or raw `<input>` fields that dispatch store updates on every keystroke inside a canvas node.
3. **Context Menu, Settings & Sidebar Primitives**:
   - Context menus: `MenuItem`, `MenuDivider`, `ColorRow`, `COLOR_SWATCHES`, `EDGE_KINDS` from `src/components/spatial/context-menu/`.
   - Settings panels: `SectionHeader`, `SettingRow`, `ToolbarOptions` from `src/components/settings/primitives.tsx`.
   - Explorer rows/menus: `ExplorerFileRow`, `ExplorerFilePage`, `SidebarContextMenu`, `SidebarMenuItem`, `SidebarMenuSeparator` from `src/components/research/sidebar/ExplorerPrimitives.tsx`.
4. **Rich Content Components**:
   - Markdown: `RichMarkdown` (`src/components/markdown/RichMarkdown.tsx`).
   - Rich notes: `FieldNoteEditor` / `ArchiveNoteEditor` (`src/components/editor/`).
   - PDFs: `PdfDocumentViewer` + `src/plugins/pdf/` (`PdfPageSurface`, `PdfPageContextMenu`).
   - Live web: `LiveWebFrame` + `WebLinkHoverPreview`.

## 2. Visual Design System Rules

- **Surface & Palette**: Airy Zinc Light theme backed by CSS variables in `src/index.css` (`bg-background`, `text-foreground`, `border-border`, `text-muted-foreground`, `hover:bg-accent`). Use the 6 canonical `CardColor` tones (`white | sage | lavender | sky | yellow | rose`) via `CARD_PALETTES` — never invent one-off pastel hex values for cards.
- **Typography & Density**: Research-dense hierarchy: `text-xs` (12px) for controls and menus, `text-[11px]` for metadata/captions, `font-mono text-[10px]` for badges, shortcuts (`<kbd>`), and counters.
- **Icons**: Use `lucide-react` exclusively (`h-3 w-3` inline badges, `h-3.5 w-3.5` toolbar/menu items, `h-4 w-4` dialog/header controls).
- **Geometry & Elevation**: `rounded-xl` for cards/dialogs/menus, `rounded-lg` for interactive rows/items, `rounded-md` for compact buttons/inputs, subtle `border-zinc-200` + `shadow-sm` / `shadow-xl`.
- **Detail-Level Performance**: Inside canvas nodes, read `useContext(CanvasReaderDetail)` (`"full" | "visible" | "overview"`) so zoomed-out or large (>100 card) canvases stay 60fps. Wrap spatial node components in `React.memo` and subscribe with narrow Zustand selectors (never select the whole session object when only one field is needed).

## 3. Microkernel & SOLID Extension Procedures

### A. Adding a New Spatial Node / Feature Plugin
1. **Types**: Add domain interfaces under `src/types/` (re-exported via `src/types/investigation.ts`). Keep node-level view preferences on the node's own metadata model so they persist per-vault in `_canvas.superlearn.json`.
2. **Store Slice**: Create `src/plugins/<feature>/<feature>Slice.ts` typed with `StoreSliceCreator<YourSlice>` from `src/kernel/store/types.ts`, and compose it in `src/store/useInvestigationStore.ts`.
3. **UI Components**: Place `*SpatialNode.tsx` and optional `*InspectorView.tsx` inside `src/plugins/<feature>/`. Reuse `NodeAction`, `CARD_PALETTES`, and `DebouncedInlineInput`.
4. **Register Plugin**: Register the `SuperLearnPlugin` in `src/plugins/index.ts` (`ctx.nodes.register({ flowType, entityKind, label, Component, InspectorComponent })`). `SpatialResearchCanvas` and `RightInspector` automatically pick up registered components — do not add hardcoded `nodeTypes` maps.
5. **Context Menu**: Add menu items in the appropriate module under `src/components/spatial/context-menu/` using `MenuItem` / `MenuDivider` / `ColorRow`.

### B. Adding a User-Facing Action / Shortcut (Mandatory)
- Every new user-facing action (node creation, mode switch, modal, import/upload, layout, search surface) **MUST** be registered in `src/lib/commandActions.ts` (backed by `kernel.commands`).
- This automatically wires the action into **Command Palette (`⌘K`)** and **Settings → Hotkeys**.
- Emit canvas signals via `emitBridgedCanvasEvent(kernel.events, ...)` rather than ad-hoc `window.dispatchEvent` calls.
- Never duplicate global shortcut listeners in canvas components when `useAppHotkeys` already owns the command; respect `e.defaultPrevented`.

### C. Adding a Platform / Desktop Call (DIP)
- Never call `@tauri-apps/api` or branch on `isTauriRuntime()` inside components or store slices.
- Add the typed method to the narrow port in `src/kernel/platform/ports.ts`, implement it in both `tauriAdapter.ts` and `webAdapter.ts`, and consume via `getPlatform()`.

### D. Adding a Settings Option or Search Tab
- **Settings**: Add entries to the owning builder in `src/components/settings/sections/<domain>Settings.tsx` using `SettingRow` and `src/components/ui/primitives.tsx` controls. Global settings search automatically indexes it.
- **Omnibar Search**: Register the tab in `searchPlugin` (`src/plugins/index.ts`) via `ctx.search.registerTab(...)`.

## 4. File-Size & Cleanliness Guardrails

- Keep individual components and modules focused (**target < 400–500 LOC**). Extract hooks (`use*`), pure helpers, or sub-views as soon as a file takes on a second responsibility.
- Never introduce circular imports between `src/kernel/` and `src/plugins/` (`src/kernel/` must stay free of feature-plugin UI imports).

## 5. Verification Checklist

Before finishing any frontend change:
1. Run `npm run build` (`tsc && vite build`) and confirm zero TypeScript or bundler errors.
2. Add or update Playwright E2E tests in `e2e/` covering every new user-facing flow and run `npx playwright test <spec>`.
3. Confirm no temporary dev servers remain running after tests complete.
