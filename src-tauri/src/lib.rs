mod cli_engine;
mod research;
mod storage;

use cli_engine::{CliPromptRequest, CliPromptResponse, CliProviderInfo};
use research::{ClippedArticle, LinkPreviewData, SearchResultItem, SentenceMatchItem};
use std::sync::Mutex;
use storage::{ActiveVaultState, VaultLoadResult, VaultRegistry};
use tauri::http::{header::CONTENT_TYPE, Response, StatusCode};
use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager};

#[tauri::command]
async fn detect_cli_providers() -> Vec<CliProviderInfo> {
    cli_engine::detect_cli_providers().await
}

#[tauri::command]
async fn run_cli_prompt(request: CliPromptRequest) -> CliPromptResponse {
    cli_engine::run_cli_prompt(request).await
}

#[tauri::command]
async fn search_web_sources(
    query: String,
    source_filter: String,
    wikipedia_languages: Option<Vec<String>>,
    max_results: Option<usize>,
    enabled_providers: Option<research::EnabledWebProviders>,
) -> Result<Vec<SearchResultItem>, String> {
    research::search_web_sources(
        query,
        source_filter,
        wikipedia_languages,
        max_results,
        enabled_providers,
    )
    .await
}

#[tauri::command]
async fn search_sentences_in_context(
    query: String,
    wikipedia_languages: Option<Vec<String>>,
    max_results: Option<usize>,
    sources: Option<research::SentenceSourceConfig>,
) -> Result<Vec<SentenceMatchItem>, String> {
    research::search_sentences_in_context(query, wikipedia_languages, max_results, sources).await
}

#[tauri::command]
async fn fetch_url_article(url: String) -> Result<ClippedArticle, String> {
    research::fetch_url_article(url).await
}

#[tauri::command]
async fn fetch_link_preview(url: String) -> Result<LinkPreviewData, String> {
    research::fetch_link_preview(url).await
}

#[tauri::command]
fn save_workspace_state(app: AppHandle, payload: String) -> Result<String, String> {
    storage::save_workspace_state(&app, payload)
}

#[tauri::command]
fn load_workspace_state(app: AppHandle) -> Result<Option<String>, String> {
    storage::load_workspace_state(&app)
}

#[tauri::command]
fn export_dossier_markdown(
    app: AppHandle,
    filename: String,
    markdown: String,
) -> Result<String, String> {
    storage::export_dossier_markdown(&app, filename, markdown)
}

#[tauri::command]
fn list_vaults(app: AppHandle) -> Result<VaultRegistry, String> {
    storage::list_vaults(&app)
}

#[tauri::command]
fn get_default_vaults_dir(app: AppHandle) -> Result<String, String> {
    storage::get_default_vaults_dir(&app)
}

#[tauri::command]
fn create_vault(
    app: AppHandle,
    name: String,
    parent_dir: String,
) -> Result<VaultLoadResult, String> {
    storage::create_vault(&app, name, parent_dir)
}

#[tauri::command]
fn open_vault(app: AppHandle, path: String) -> Result<VaultLoadResult, String> {
    storage::open_vault(&app, path)
}

#[tauri::command]
fn remove_vault_from_list(app: AppHandle, vault_id: String) -> Result<VaultRegistry, String> {
    storage::remove_vault_from_list(&app, vault_id)
}

#[tauri::command]
fn sync_vault_to_disk(
    app: AppHandle,
    vault_path: String,
    workspace_payload: String,
    config_payload: Option<String>,
) -> Result<String, String> {
    storage::sync_vault_to_disk(&app, vault_path, workspace_payload, config_payload)
}

#[tauri::command]
fn save_vault_image(
    vault_path: String,
    filename: String,
    base64_data: String,
) -> Result<String, String> {
    storage::save_vault_image(vault_path, filename, base64_data)
}

#[tauri::command]
async fn pick_directory_dialog(prompt: Option<String>) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || storage::pick_directory_dialog(prompt))
        .await
        .map_err(|e| format!("Dialog task failed: {}", e))?
}

#[tauri::command]
fn reveal_in_finder(path: String) -> Result<(), String> {
    storage::reveal_in_finder(path)
}

fn build_app_menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    // 1. App Menu (SuperLearn)
    let settings_item = MenuItemBuilder::with_id("open-settings", "Settings…")
        .accelerator("CmdOrCtrl+,")
        .build(app)?;
    let manage_vaults_app = MenuItemBuilder::with_id("manage-vaults", "Manage Vaults…")
        .accelerator("CmdOrCtrl+Shift+V")
        .build(app)?;

    let app_submenu = SubmenuBuilder::new(app, "SuperLearn")
        .about(None)
        .separator()
        .item(&settings_item)
        .item(&manage_vaults_app)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;

    // 2. File Menu
    let new_vault = MenuItemBuilder::with_id("new-vault", "New Vault…").build(app)?;
    let open_vault_item = MenuItemBuilder::with_id("open-vault", "Open Vault…").build(app)?;
    let switch_vault = MenuItemBuilder::with_id("manage-vaults", "Switch Vault…")
        .accelerator("CmdOrCtrl+Shift+O")
        .build(app)?;
    let new_note = MenuItemBuilder::with_id("new-note", "New Note")
        .accelerator("CmdOrCtrl+Shift+N")
        .build(app)?;
    let new_folder = MenuItemBuilder::with_id("new-folder", "New Folder (Canvas)")
        .accelerator("CmdOrCtrl+Alt+N")
        .build(app)?;
    let add_image = MenuItemBuilder::with_id("add-image", "Add Image to Canvas…").build(app)?;
    let reveal_vault =
        MenuItemBuilder::with_id("reveal-vault", "Reveal Vault in Finder").build(app)?;
    let export_md =
        MenuItemBuilder::with_id("export-markdown", "Export Active Folder as Markdown…")
            .build(app)?;

    let file_submenu = SubmenuBuilder::new(app, "File")
        .item(&new_vault)
        .item(&open_vault_item)
        .item(&switch_vault)
        .separator()
        .item(&new_note)
        .item(&new_folder)
        .item(&add_image)
        .separator()
        .item(&reveal_vault)
        .item(&export_md)
        .separator()
        .close_window()
        .build()?;

    // 3. Edit Menu (native macOS editing + clipboard)
    let edit_submenu = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;

    // 4. View Menu
    let view_canvas = MenuItemBuilder::with_id("view-canvas", "Spatial Canvas")
        .accelerator("CmdOrCtrl+1")
        .build(app)?;
    let view_flashcards = MenuItemBuilder::with_id("view-flashcards", "Flashcards")
        .accelerator("CmdOrCtrl+2")
        .build(app)?;
    let toggle_sidebar = MenuItemBuilder::with_id("toggle-sidebar", "Toggle File Explorer")
        .accelerator("CmdOrCtrl+\\")
        .build(app)?;
    let toggle_inspector = MenuItemBuilder::with_id("toggle-inspector", "Toggle Inspector Panel")
        .accelerator("CmdOrCtrl+Shift+\\")
        .build(app)?;
    let cmd_palette = MenuItemBuilder::with_id("command-palette", "Command Palette…")
        .accelerator("CmdOrCtrl+K")
        .build(app)?;
    let quick_switcher = MenuItemBuilder::with_id("quick-switcher", "Universal Quick Switcher…")
        .accelerator("CmdOrCtrl+O")
        .build(app)?;
    let fit_canvas = MenuItemBuilder::with_id("fit-canvas", "Fit Canvas to Screen").build(app)?;

    let view_submenu = SubmenuBuilder::new(app, "View")
        .item(&view_canvas)
        .item(&view_flashcards)
        .separator()
        .item(&toggle_sidebar)
        .item(&toggle_inspector)
        .item(&quick_switcher)
        .item(&cmd_palette)
        .separator()
        .item(&fit_canvas)
        .separator()
        .item(&PredefinedMenuItem::fullscreen(app, None)?)
        .build()?;

    // 5. Canvas Menu
    let append_web = MenuItemBuilder::with_id("append-web", "Search / Append Web Page…")
        .accelerator("CmdOrCtrl+L")
        .build(app)?;
    let new_goal = MenuItemBuilder::with_id("new-goal", "New Goal / Checklist").build(app)?;
    let new_flashcard =
        MenuItemBuilder::with_id("new-flashcard", "New Flashcard Stack").build(app)?;
    let add_pdf = MenuItemBuilder::with_id("add-pdf", "Add PDF to Canvas…").build(app)?;
    let ai_organize =
        MenuItemBuilder::with_id("ai-organize", "Organize Canvas with AI…").build(app)?;
    let arrange_tree =
        MenuItemBuilder::with_id("arrange-tree", "Arrange Reading Tree (L→R)").build(app)?;

    let canvas_submenu = SubmenuBuilder::new(app, "Canvas")
        .item(&append_web)
        .item(&new_goal)
        .item(&new_flashcard)
        .item(&add_image)
        .item(&add_pdf)
        .separator()
        .item(&ai_organize)
        .item(&arrange_tree)
        .build()?;

    // 6. Window Menu
    let window_submenu = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .separator()
        .close_window()
        .build()?;

    // 7. Help Menu
    let shortcuts_item =
        MenuItemBuilder::with_id("show-shortcuts", "Keyboard Shortcuts").build(app)?;
    let cli_settings =
        MenuItemBuilder::with_id("open-cli-settings", "AI CLI Engine Settings…").build(app)?;

    let help_submenu = SubmenuBuilder::new(app, "Help")
        .item(&shortcuts_item)
        .item(&cli_settings)
        .build()?;

    MenuBuilder::new(app)
        .item(&app_submenu)
        .item(&file_submenu)
        .item(&edit_submenu)
        .item(&view_submenu)
        .item(&canvas_submenu)
        .item(&window_submenu)
        .item(&help_submenu)
        .build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(ActiveVaultState(Mutex::new(None)))
        .register_uri_scheme_protocol("slvault", |ctx, request| {
            let app = ctx.app_handle();
            let vault_dir = app
                .try_state::<ActiveVaultState>()
                .and_then(|s| s.0.lock().ok().and_then(|g| g.clone()));

            if let Some(dir) = vault_dir {
                let rel_path = request.uri().path();
                if let Ok((bytes, mime)) = storage::read_vault_asset_bytes(&dir, rel_path) {
                    if let Ok(resp) = Response::builder()
                        .status(StatusCode::OK)
                        .header(CONTENT_TYPE, mime)
                        .header("Access-Control-Allow-Origin", "*")
                        .body(bytes)
                    {
                        return resp;
                    }
                }
            }

            Response::builder()
                .status(StatusCode::NOT_FOUND)
                .body(Vec::new())
                .unwrap()
        })
        .setup(|app| {
            let _ = storage::ensure_default_vault(app.handle());
            if let Ok(menu) = build_app_menu(app.handle()) {
                let _ = app.set_menu(menu);
            }
            app.on_menu_event(|app_handle, event| {
                let action_id = event.id().as_ref().to_string();
                let _ = app_handle.emit("menu-action", action_id);
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            detect_cli_providers,
            run_cli_prompt,
            search_web_sources,
            search_sentences_in_context,
            fetch_url_article,
            fetch_link_preview,
            save_workspace_state,
            load_workspace_state,
            export_dossier_markdown,
            list_vaults,
            get_default_vaults_dir,
            create_vault,
            open_vault,
            remove_vault_from_list,
            sync_vault_to_disk,
            save_vault_image,
            pick_directory_dialog,
            reveal_in_finder
        ])
        .run(tauri::generate_context!())
        .expect("error while running SuperLearn Tauri application");
}
