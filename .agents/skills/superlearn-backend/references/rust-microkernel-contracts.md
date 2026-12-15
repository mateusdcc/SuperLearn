# SuperLearn Rust Microkernel Contracts Reference

Quick reference for the traits, registries, modules, and IPC contracts in `src-tauri/src/`.

## Module Map

| Layer | Path | Responsibility |
|---|---|---|
| Kernel | `src-tauri/src/kernel/mod.rs` | `KernelState`, `ActiveVaultState`, `BoxFuture<'a, T>` |
| Kernel | `src-tauri/src/kernel/http.rs` | `http_client()`, `extract_domain()`, `extract_origin()`, `resolve_href()` |
| Domain | `src-tauri/src/domain/models.rs` | All IPC DTOs (`SearchResultItem`, `ClippedArticle`, `SentenceMatchItem`, `LinkPreviewData`, `CliProviderInfo`, `CliPromptRequest/Response`, `VaultRegistry`, `VaultLoadResult`, etc.) |
| Domain | `src-tauri/src/domain/markdown.rs` | `sanitize_fs_name`, `unique_fs_name`, `parse_frontmatter`, `html_to_markdown_simple` |
| Commands | `src-tauri/src/commands/*.rs` | Thin `#[tauri::command]` adapters (`research.rs`, `cli.rs`, `storage.rs`, `chat.rs`, `web_capture.rs`, `menu.rs`) |
| Research Plugin | `src-tauri/src/plugins/research/` | `ResearchRegistry` + `wikipedia.rs`, `arxiv.rs`, `duckduckgo.rs`, `community.rs`, `generic_web.rs`, `html.rs` |
| CLI Plugin | `src-tauri/src/plugins/cli/` | `CliRegistry` + `providers.rs` (`Agy`, `Codex`, `Claude`, `Gemini`, `Ollama`, `OpenCode`, `Custom`) + `process.rs` |
| Storage Plugin | `src-tauri/src/plugins/storage/` | `registry.rs`, `sync.rs`, `assets.rs`, `os_dialogs.rs` |
| Chat Plugin | `src-tauri/src/plugins/chat/mod.rs` | OpenAI-compatible SSE streaming via `tauri::ipc::Channel<String>` |
| Capture Plugin | `src-tauri/src/plugins/web_capture/mod.rs` | Region capture & macOS `WKWebView` live-frame stack scroll script (`../../../../src/lib/live-frame-stack-scroll.js`) |

## Core Trait Signatures

### Research Traits (`src-tauri/src/plugins/research/mod.rs`)

```rust
pub trait SearchProvider: Send + Sync {
    fn id(&self) -> &'static str;
    fn search<'a>(&'a self, client: &'a Client, ctx: &'a SearchContext) -> BoxFuture<'a, Vec<SearchResultItem>>;
}

pub trait SentenceProvider: Send + Sync {
    fn id(&self) -> &'static str;
    fn search_sentences<'a>(&'a self, client: &'a Client, ctx: &'a SentenceContext) -> BoxFuture<'a, Vec<SentenceMatchItem>>;
}

pub trait ArticleFetcher: Send + Sync {
    fn can_handle(&self, url: &str) -> bool;
    fn fetch<'a>(&'a self, client: &'a Client, url: &'a str) -> BoxFuture<'a, Option<ClippedArticle>>;
}
```

### CLI Provider Trait (`src-tauri/src/plugins/cli/providers.rs`)

```rust
pub trait CliProviderAdapter: Send + Sync {
    fn id(&self) -> &'static str;
    fn name(&self) -> &'static str;
    fn binary(&self) -> &'static str;
    fn description(&self) -> &'static str;
    fn invocation_hint(&self) -> &'static str;
    fn version_args(&self) -> &'static [&'static str] { &["--version"] }
    fn include_in_detection(&self) -> bool { true }
    fn detect(&self) -> BoxFuture<'_, CliProviderInfo>;
    fn prepare_command<'a>(
        &'a self,
        req: &'a CliPromptRequest,
        full_prompt: &'a str,
        model: Option<&'a str>,
    ) -> BoxFuture<'a, Result<PreparedCliCommand, String>>;
}
```

## Security & Persistence Checklist

- **Path Traversal Guard (`plugins/storage/assets.rs`)**: Every `slvault://` request and `read_vault_pdf_range` / `read_vault_asset_bytes` call must sanitize relative path components (no `..`, no absolute prefixes).
- **Atomic / Clean Temp Files (`plugins/cli/mod.rs`)**: Any temporary output file (e.g., Codex `-o`) must be cleaned up on success, error, and timeout paths.
- **Vault Compatibility (`plugins/storage/sync.rs`)**:
  - Per-vault config lives in `<vault>/.superlearn/config.json`.
  - Canvas state lives in `<vault>/_canvas.superlearn.json` plus human-readable `.md` notes with YAML frontmatter.
  - Adding fields must always deserialize cleanly with `#[serde(default)]` or `.get(...)` fallbacks for older vaults.
- **macOS `include_str!` Path**: `plugins/web_capture/mod.rs` is nested 3 levels inside `src-tauri/src/` — keep relative asset includes pointing to `../../../../src/lib/live-frame-stack-scroll.js`.
