# SuperLearn — Spatial Research Vault (Tauri v2)

A keyboard-first research vault. Each folder has an infinite canvas for notes, web sources, and nested folders. Use the left file explorer to open a folder or one of its files. The folder metadata panel holds descriptions, tags, custom properties, and subgoals with optional answers.

## Download & Install

Grab the latest installer for your system from the [GitHub Releases](https://github.com/mateusdcc/SuperLearn/releases/latest) page:

- **macOS (Apple Silicon — M1/M2/M3/M4):** Download `*_aarch64.dmg`
- **macOS (Intel):** Download `*_x64.dmg`
- **Windows (64-bit):** Download `*_x64-setup.exe` (recommended) or `*_x64_en-US.msi`

### First-Launch Notes (Unsigned Builds)

- **macOS:** Drag **SuperLearn** into **Applications**. If macOS warns that the app is damaged or from an unidentified developer, open Terminal and run:
  ```bash
  xattr -cr /Applications/SuperLearn.app
  ```
  Then open **SuperLearn** normally.
- **Windows:** If Windows SmartScreen says *"Windows protected your PC"*, click **More info** → **Run anyway**.

## Starter Folders

The vault opens to *The Architecture of Bipolarity*. It also includes starter folders for *The Determinant Paradox*, *The Entropy Deception*, and *The Byzantine Fault Conspiracy*. Use the folder button in the file explorer to start with a blank canvas.

## Keyboard-First Research Controls (Canvas)

- `/` or `⌘L` — Open Research Browser Omnibar (search Wikipedia, arXiv, Web, or paste any URL to append a live Browser Card directly onto the canvas)
- `Click any link inside a Wikipedia/Web card` — Live-fetches the target article and spawns a connected Browser Card right beside it
- `Highlight text` + `E` — Extract the highlighted passage into a linked yellow Field Note card
- `N` — Spawn a new personal Field Note card at viewport center
- `T` — Spawn a new **Goal / TODO Checklist Node** (each bullet has its own left/right handles and a `+ Note` push button)
- `Tab` / `⇧Tab` — Chain a linked follow-up Note forward or a premise Note backwards
- `G` — Group selected cards into a Heptabase titled Section frame
- `E` — Extract highlighted passage / excerpt into a linked yellow Field Note card
- `C` — Cycle pastel card/section tint color
- `L` — Link mode (or drag from any of the 4 bidirectional sides of a card; click any link pill to rename, re-type, reverse `⇄`, or delete)
- `Enter` — Open selected card in the resizable right-hand Reader / TipTap Note sheet
- `M` — Collapse / expand selected card
- `S` — Toggle floating Subgoals HUD (`1`–`4` search subgoal directly)
- `A` / `⇧A` — **Force-Directed Graph Auto-Arrange** / Tidy section grid
- `⌘Z` / `⌘⇧Z` (`Ctrl+Z` / `Ctrl+Y`) — Full Undo / Redo history for canvas actions
- `← ↑ ↓ →` (or `h j k`) / `⇧Arrows` — Jump focus spatially / fast-pan the infinite canvas
- `F` / `Z` — Fit board / Zoom to card
- `⌘1` Folder Canvas · `⌘2` Flashcards · `⌘3` Plait Sketchboard · `⌘K` Command Palette · `?` Keybindings

## Zero-API-Key Local AI CLI Engine

SuperLearn detects locally installed CLIs (`agy`, `codex`, `claude`, `gemini`, `ollama`, and `opencode`) via the Tauri backend. The canvas organizer also runs offline.

## Run Locally

```bash
npm run tauri dev
```

## Discord Rich Presence

Open **Settings → Discord** in the desktop app, then enable Rich Presence with Discord running. SuperLearn's registered Application ID is preconfigured. You can override it using an Application ID from the [Discord Developer Portal](https://discord.com/developers/applications).

Choose whether to share item titles, the full nested canvas path, elapsed time, and custom status text. These preferences are saved on the current installation. To override the default application ID in a desktop build, set `VITE_DISCORD_APPLICATION_ID` before building.
