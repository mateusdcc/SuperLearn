# SuperLearn Frontend Component & Primitive Catalog

Consult this catalog before creating any new component. Prefer reusing or extending an existing primitive with a variant over creating a parallel one.

## Core UI Primitives (`src/components/ui/`)

| Component(s) | File | Purpose / Variants |
|---|---|---|
| `Button`, `buttonVariants` | `src/components/ui/button.tsx` | All buttons (`variant`: `default`, `destructive`, `outline`, `secondary`, `ghost`, `link`; `size`: `default`, `sm`, `lg`, `icon`) |
| `Badge`, `badgeVariants` | `src/components/ui/badge.tsx` | Inline status/category pills (`default`, `secondary`, `destructive`, `success`, `outline`, `info`, `lavender`) |
| `Dialog`, `DialogContent`, `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogTrigger`, `DialogClose` | `src/components/ui/dialog.tsx` | All modal dialogs (includes centered overlay, backdrop blur, close `X` button) |
| `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent` | `src/components/ui/primitives.tsx` | Segmented tab navigation |
| `TooltipProvider`, `Tooltip`, `TooltipTrigger`, `TooltipContent` | `src/components/ui/primitives.tsx` | Accessible hover tooltips |
| `Popover`, `PopoverTrigger`, `PopoverAnchor`, `PopoverContent` | `src/components/ui/primitives.tsx` | Anchored floating panels |
| `DropdownMenu*` / `ContextMenu*` | `src/components/ui/primitives.tsx` | Standard dropdowns and Radix right-click menus |
| `Select`, `SelectTrigger`, `SelectValue`, `SelectContent`, `SelectItem` | `src/components/ui/primitives.tsx` | Dropdown selects |
| `SwitchToggle`, `Slider`, `ProgressBar` | `src/components/ui/primitives.tsx` | Boolean switches, numeric range sliders, progress bars |
| `TextInput`, `TextArea`, `ScrollArea` | `src/components/ui/primitives.tsx` | Styled inputs and custom scroll areas |
| `MobileDrawer*` | `src/components/ui/primitives.tsx` | Vaul bottom sheet drawer for narrow viewports |
| `CommandRoot`, `CommandSearchInput`, `CommandList`, `CommandEmpty`, `CommandGroup`, `CommandItem`, `CommandSeparator` | `src/components/ui/primitives.tsx` | `cmdk` command palette / quick-switcher primitives |

## Spatial Canvas & Node Primitives

| Component / Helper | File | When to Reuse |
|---|---|---|
| `CARD_PALETTES` | `src/components/spatial/nodes/shared.tsx` | Canonical 6-color palette styles (`bg`, `header`, `border`, `badge`) for every canvas node |
| `NodeAction` | `src/components/spatial/nodes/shared.tsx` | Node header icon button with automatic tooltip suppression in `"overview"` zoom mode |
| `DebouncedInlineInput` | `src/components/spatial/nodes/shared.tsx` | Zero-lag inline title/text input inside canvas nodes (flushes on blur/Enter) |
| `CanvasReaderDetail` | `src/components/spatial/nodes/shared.tsx` | React context (`"full" \| "visible" \| "overview"`) for LOD rendering |
| `MenuItem`, `MenuDivider`, `ColorRow` | `src/components/spatial/context-menu/primitives.tsx` | Building canvas right-click menu entries and color pickers |
| `COLOR_SWATCHES`, `EDGE_KINDS` | `src/components/spatial/context-menu/types.ts` | Canonical card color swatches and semantic edge kind definitions |
| `KeyHint`, `ShortcutRow`, `EDGE_COLORS`, `isTypingTarget` | `src/components/spatial/canvas/constants.tsx` | Canvas toolbar key hints, shortcut modals, edge stroke colors |

## Settings, Sidebar & Inspector Primitives

| Component / Helper | File | When to Reuse |
|---|---|---|
| `SectionHeader`, `SettingRow`, `ToolbarOptions` | `src/components/settings/primitives.tsx` | Every Settings dialog row, section header, and checkbox grid |
| `COLOR_OPTIONS`, `WIKIPEDIA_LANGUAGE_PRESETS` | `src/components/settings/types.tsx` | Shared Settings pickers |
| `ExplorerFileRow`, `ExplorerFilePage`, `SidebarContextMenu`, `SidebarMenuItem`, `SidebarMenuSeparator` | `src/components/research/sidebar/ExplorerPrimitives.tsx` | Virtualized/windowed sidebar rows and portal context menus |
| `indexFolder`, `CLUSTER_TONES`, `DRAG_MIME` | `src/components/research/sidebar/folderIndex.ts` | Folder/file clustering and drag-to-move MIME protocol |

## Rich Content & Media Viewers

| Component | File | Purpose |
|---|---|---|
| `RichMarkdown` | `src/components/markdown/RichMarkdown.tsx` | Markdown + GFM + KaTeX math + syntax highlighting + clickable wiki links |
| `FieldNoteEditor` / `ArchiveNoteEditor` | `src/components/editor/` | TipTap rich editor with checklists, vault image support, and `@mentions` |
| `PdfDocumentViewer` | `src/components/pdf/PdfDocumentViewer.tsx` | Full PDF.js viewer with highlights, text selection, cropping, and reading tints |
| `LiveWebFrame` / `WebLinkHoverPreview` | `src/components/spatial/` | Embedded live web iframe with stack scroll & hover preview cards |

## Microkernel & Platform Utilities

| Module | File | Purpose |
|---|---|---|
| `kernel` | `src/kernel/index.ts` | Registries (`commands`, `nodes`, `search`, `settings`, `sidebar`, `views`) & typed `events` |
| `getPlatform()` | `src/kernel/platform/index.ts` | Segregated `cli`, `search`, `vault`, `assets`, `system` adapters (Tauri vs Web) |
| `cn`, `uid`, `escapeHtml`, `stripHtml` | `src/lib/utils.ts` | Tailwind class merging & HTML/ID utilities |
| `navigateWorkspace`, `queueWorkspaceNavigation` | `src/lib/workspaceNavigation.ts` | Shared transition overlay when switching folders, archives, or workspace modes |
