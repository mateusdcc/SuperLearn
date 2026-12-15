---
name: superlearn-backend
description: >-
  Use whenever adding, modifying, or reviewing Rust code in SuperLearn's Tauri
  backend (`src-tauri/src/`), including Tauri IPC commands, web/academic search
  providers, CLI AI provider adapters, vault disk sync, asset serving
  (`slvault://`), chat streaming, or OS integrations. Enforces the Rust
  Microkernel trait registries, SOLID separation, and vault compatibility.
---

# SuperLearn Backend Microkernel & SOLID Skill

Maintain SuperLearn's Rust/Tauri backend (`src-tauri/src/`) with strict **Microkernel + Trait Plugin** boundaries, zero duplicated parsing/HTTP logic, and 100% vault format compatibility.

See [Rust Microkernel Contracts](./references/rust-microkernel-contracts.md) for exact trait definitions and module inventory.

## 1. Layer Architecture (Strict Dependency Direction)

Every backend change must respect this unidirectional dependency flow:

```text
commands/ (thin Tauri IPC adapters)
    │
    ▼
kernel/ (KernelState, ActiveVaultState, BoxFuture, shared HTTP/URL helpers)
    │
    ▼
plugins/ (trait registries + isolated provider/service implementations)
    │
    ▼
domain/ (shared serde DTOs + pure Markdown/Frontmatter/FS helpers)
```

- **`src-tauri/src/lib.rs`**: Bootstrapper ONLY — initializes `KernelState::bootstrap()`, `ActiveVaultState`, `slvault://` protocol, native menu, and `tauri::generate_handler![...]`. Never put business logic here.
- **`src-tauri/src/commands/`**: Thin `#[tauri::command]` functions ONLY — extract `State<'_, KernelState>` or `AppHandle` and delegate immediately. Zero parsing, HTTP calls, or filesystem manipulation inside command handlers.
- **`src-tauri/src/domain/`**: Shared data contracts (`models.rs`) and pure, unit-tested utilities (`markdown.rs`). Never duplicate DTO structs or HTML/Markdown/path helpers across plugins.
- **`src-tauri/src/kernel/`**: Core runtime state (`KernelState`, `ActiveVaultState`), `BoxFuture<'a, T>` async trait alias (no extra crates needed), and shared HTTP/URL helpers (`kernel/http.rs`).

## 2. Reuse Before Writing (Mandatory Primitives)

Always reuse existing shared modules instead of re-implementing:

1. **HTTP & URL Handling (`src-tauri/src/kernel/http.rs`)**:
   - Always build clients with `http_client()` (consistent 20s timeout & User-Agent).
   - Always use `extract_domain`, `extract_origin`, `resolve_href`.
2. **HTML, XML & Sentence Parsing (`src-tauri/src/plugins/research/html.rs`)**:
   - Reuse `render_inline_markdown`, `strip_html_tags`, `decode_html_entities_plain`, `extract_xml_tag`, `extract_all_xml_tags`, `extract_matching_sentences`, `normalize_wiki_langs`, `extract_wiki_lang_from_url`.
3. **Markdown, Frontmatter & Safe Filenames (`src-tauri/src/domain/markdown.rs`)**:
   - Reuse `sanitize_fs_name`, `unique_fs_name`, `parse_frontmatter`, `html_to_markdown_simple`.
4. **CLI Process & Probing (`src-tauri/src/plugins/cli/process.rs`)**:
   - Reuse `extended_path_env`, `resolve_binary`, `probe_version`, `probe_provider_models`, `strip_ansi`.

## 3. Open/Closed Extension Procedures

### A. Adding a Research Search, Sentence, or Article Provider
1. Create a focused module under `src-tauri/src/plugins/research/<provider>.rs`.
2. Implement one or more traits from `plugins::research`:
   - `SearchProvider` (`id()`, `search()`)
   - `SentenceProvider` (`id()`, `search_sentences()`)
   - `ArticleFetcher` (`can_handle()`, `fetch()`)
3. Register the provider in `ResearchRegistry::with_default_providers()` (`plugins/research/mod.rs`). Do **not** add hardcoded `match` chains to `commands/research.rs` or `lib.rs`.
4. Add unit tests for response parsing/edge cases.

### B. Adding a Local AI CLI Provider
1. Implement `CliProviderAdapter` in `src-tauri/src/plugins/cli/providers.rs` (or a new submodule under `plugins/cli/`).
2. Reuse `process::resolve_binary`, `process::probe_version`, and `process::probe_provider_models`.
3. Register the adapter in `CliRegistry::with_default_providers()` (`plugins/cli/mod.rs`). Never add hardcoded `match provider_id` arms.

### C. Extending Vault Persistence or Asset Serving
1. **Sync Discipline (`AGENTS.md`)**: Any new per-canvas collection or node metadata field must stay backward-compatible with `_canvas.superlearn.json` and `.superlearn/config.json` in `plugins/storage/sync.rs`, and stay synchronized with `src/store/useInvestigationStore.ts` + `src/types/`.
2. **Security Boundary**: Any asset read under `plugins/storage/assets.rs` MUST reject `Component::ParentDir` / `RootDir` / `Prefix` path traversal and verify the resolved path remains inside the active vault directory.
3. **Blocking I/O**: Wrap blocking OS dialogs (`pick_directory_dialog`) or large file reads (`read_dropped_pdf`) in `tokio::task::spawn_blocking` / `tauri::async_runtime::spawn_blocking` so the Tauri async runtime never stalls.

### D. Adding a New Tauri IPC Command (Full-Stack DIP Contract)
Whenever you expose a new `#[tauri::command]`:
1. Add the thin adapter in `src-tauri/src/commands/<domain>.rs` and mount it in `lib.rs`'s `generate_handler![]`.
2. Add the corresponding typed method to the narrow port in `src/kernel/platform/ports.ts`.
3. Implement it in `src/kernel/platform/tauriAdapter.ts` AND provide a graceful fallback or explicit error in `src/kernel/platform/webAdapter.ts`.
4. Keep `serde(rename_all = "camelCase")` consistent with TypeScript DTOs in `src/types/`.

## 4. Error Handling & Testing Discipline

- Return clean, user-actionable `Result<T, String>` errors across IPC boundaries — never `.unwrap()` or `.expect()` on network, filesystem, JSON, or user-supplied inputs inside commands/plugins.
- Keep unit tests close to pure logic (`domain/markdown.rs`, `plugins/research/mod.rs`, `plugins/cli/mod.rs`).

## 5. Verification Checklist

Before finishing any backend change:
1. Run `cd src-tauri && cargo check --message-format=short` — require **zero errors and zero warnings**.
2. Run `cd src-tauri && cargo test` — confirm all unit tests pass (and add tests for new parsers, providers, or path logic).
3. If IPC command names or DTO shapes changed, run `npm run build` at the workspace root to confirm frontend TypeScript compatibility.
