pub mod commands;
pub mod domain;
pub mod kernel;
pub mod plugins;

use crate::commands::menu::build_app_menu;
use crate::kernel::{ActiveVaultState, KernelState};
use crate::plugins::storage;
#[cfg(target_os = "macos")]
use crate::plugins::web_capture;
use std::sync::Mutex;
use tauri::http::{header::CONTENT_TYPE, Response, StatusCode};
use tauri::{Emitter, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(ActiveVaultState(Mutex::new(None)))
        .manage(KernelState::bootstrap())
        .register_uri_scheme_protocol("slvault", |ctx, request| {
            let app = ctx.app_handle();
            let vault_dir = app
                .try_state::<ActiveVaultState>()
                .and_then(|s| s.0.lock().ok().and_then(|g| g.clone()));

            if let Some(dir) = vault_dir {
                let rel_path = request.uri().path();
                if let Some(range) = request
                    .headers()
                    .get("Range")
                    .and_then(|value| value.to_str().ok())
                {
                    if let Some((bytes, start, end, total)) =
                        storage::read_vault_pdf_range(&dir, rel_path, range)
                    {
                        return Response::builder()
                            .status(StatusCode::PARTIAL_CONTENT)
                            .header(CONTENT_TYPE, "application/pdf")
                            .header("Content-Range", format!("bytes {}-{}/{}", start, end, total))
                            .header("Accept-Ranges", "bytes")
                            .header("Access-Control-Allow-Origin", "*")
                            .header("Access-Control-Expose-Headers", "Content-Range, Accept-Ranges")
                            .body(bytes)
                            .unwrap();
                    }
                    return Response::builder()
                        .status(StatusCode::RANGE_NOT_SATISFIABLE)
                        .header("Access-Control-Allow-Origin", "*")
                        .body(Vec::new())
                        .unwrap();
                }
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
            #[cfg(target_os = "macos")]
            if let Some(window) = app.get_webview_window("main") {
                let _ = web_capture::install_frame_scroll(&window);
            }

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
            commands::cli::detect_cli_providers,
            commands::discord::set_discord_presence,
            commands::cli::run_cli_prompt,
            commands::cli::stream_cli_prompt,
            commands::chat::stream_chat,
            commands::chat::list_ai_endpoint_models,
            commands::web_capture::capture_web_region,
            commands::research::search_web_sources,
            commands::research::search_sentences_in_context,
            commands::research::fetch_url_article,
            commands::research::fetch_remote_pdf,
            commands::research::fetch_paper_citations,
            commands::research::fetch_link_preview,
            commands::storage::save_workspace_state,
            commands::storage::load_workspace_state,
            commands::storage::export_dossier_markdown,
            commands::storage::list_vaults,
            commands::storage::get_default_vaults_dir,
            commands::storage::create_vault,
            commands::storage::open_vault,
            commands::storage::remove_vault_from_list,
            commands::storage::sync_vault_to_disk,
            commands::storage::save_vault_image,
            commands::storage::read_dropped_pdf,
            commands::storage::pick_directory_dialog,
            commands::storage::reveal_in_finder
        ])
        .run(tauri::generate_context!())
        .expect("error while running SuperLearn Tauri application");
}
