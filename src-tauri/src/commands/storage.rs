use crate::domain::models::{VaultLoadResult, VaultRegistry};
use crate::plugins::storage;
use tauri::AppHandle;

#[tauri::command]
pub fn save_workspace_state(app: AppHandle, payload: String) -> Result<String, String> {
    storage::save_workspace_state(&app, payload)
}

#[tauri::command]
pub fn load_workspace_state(app: AppHandle) -> Result<Option<String>, String> {
    storage::load_workspace_state(&app)
}

#[tauri::command]
pub fn export_dossier_markdown(
    app: AppHandle,
    filename: String,
    markdown: String,
) -> Result<String, String> {
    storage::export_dossier_markdown(&app, filename, markdown)
}

#[tauri::command]
pub fn list_vaults(app: AppHandle) -> Result<VaultRegistry, String> {
    storage::list_vaults(&app)
}

#[tauri::command]
pub fn get_default_vaults_dir(app: AppHandle) -> Result<String, String> {
    storage::get_default_vaults_dir(&app)
}

#[tauri::command]
pub fn create_vault(
    app: AppHandle,
    name: String,
    parent_dir: String,
) -> Result<VaultLoadResult, String> {
    storage::create_vault(&app, name, parent_dir)
}

#[tauri::command]
pub fn open_vault(app: AppHandle, path: String) -> Result<VaultLoadResult, String> {
    storage::open_vault(&app, path)
}

#[tauri::command]
pub fn remove_vault_from_list(app: AppHandle, vault_id: String) -> Result<VaultRegistry, String> {
    storage::remove_vault_from_list(&app, vault_id)
}

#[tauri::command]
pub fn sync_vault_to_disk(
    app: AppHandle,
    vault_path: String,
    workspace_payload: String,
    config_payload: Option<String>,
) -> Result<String, String> {
    storage::sync_vault_to_disk(&app, vault_path, workspace_payload, config_payload)
}

#[tauri::command]
pub async fn read_dropped_pdf(path: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let file = std::path::Path::new(&path);
        if !file.is_absolute()
            || !file.is_file()
            || !file
                .extension()
                .and_then(|ext| ext.to_str())
                .is_some_and(|ext| ext.eq_ignore_ascii_case("pdf"))
        {
            return Err("The dropped item is not a PDF file".to_string());
        }
        std::fs::read(file)
            .map(tauri::ipc::Response::new)
            .map_err(|err| err.to_string())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub fn save_vault_image(
    vault_path: String,
    filename: String,
    base64_data: String,
) -> Result<String, String> {
    storage::save_vault_image(vault_path, filename, base64_data)
}

#[tauri::command]
pub async fn pick_directory_dialog(prompt: Option<String>) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || storage::pick_directory_dialog(prompt))
        .await
        .map_err(|e| format!("Dialog task failed: {}", e))?
}

#[tauri::command]
pub fn reveal_in_finder(path: String) -> Result<(), String> {
    storage::reveal_in_finder(path)
}
