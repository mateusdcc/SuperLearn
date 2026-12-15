use crate::domain::markdown::sanitize_fs_name;
use crate::domain::models::{VaultLoadResult, VaultRegistry, VaultRegistryEntry};
use crate::kernel::ActiveVaultState;
use crate::plugins::storage::sync::load_vault_from_path;
use chrono::Utc;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use uuid::Uuid;

fn registry_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Could not resolve app data dir: {}", e))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create app data dir: {}", e))?;
    Ok(dir.join("vaults.json"))
}

pub(crate) fn legacy_workspace_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Could not resolve app data dir: {}", e))?;
    Ok(dir.join("superlearn_workspace.json"))
}

pub fn get_default_vaults_dir(app: &AppHandle) -> Result<String, String> {
    let base = app
        .path()
        .document_dir()
        .or_else(|_| app.path().home_dir())
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| format!("Could not resolve default vaults directory: {}", e))?;
    Ok(base.to_string_lossy().to_string())
}

fn read_registry(app: &AppHandle) -> Result<VaultRegistry, String> {
    let path = registry_file_path(app)?;
    if !path.exists() {
        return Ok(VaultRegistry::default());
    }
    let raw =
        fs::read_to_string(&path).map_err(|e| format!("Failed to read vault registry: {}", e))?;
    serde_json::from_str(&raw).map_err(|e| format!("Failed to parse vault registry: {}", e))
}

fn write_registry(app: &AppHandle, registry: &VaultRegistry) -> Result<(), String> {
    let path = registry_file_path(app)?;
    let raw = serde_json::to_string_pretty(registry)
        .map_err(|e| format!("Failed to serialize vault registry: {}", e))?;
    fs::write(&path, raw).map_err(|e| format!("Failed to write vault registry: {}", e))
}

pub(crate) fn ensure_vault_structure(vault_path: &Path) -> Result<(), String> {
    fs::create_dir_all(vault_path)
        .map_err(|e| format!("Failed to create vault directory: {}", e))?;
    fs::create_dir_all(vault_path.join(".superlearn"))
        .map_err(|e| format!("Failed to create .superlearn config directory: {}", e))?;
    fs::create_dir_all(vault_path.join("assets"))
        .map_err(|e| format!("Failed to create assets directory: {}", e))?;
    Ok(())
}

pub(crate) fn set_active_vault_path(app: &AppHandle, path: &Path) {
    if let Some(state) = app.try_state::<ActiveVaultState>() {
        if let Ok(mut guard) = state.0.lock() {
            *guard = Some(path.to_path_buf());
        }
    }
}


pub fn ensure_default_vault(app: &AppHandle) -> Result<VaultRegistry, String> {
    let mut reg = read_registry(app)?;
    if !reg.vaults.is_empty() {
        // Ensure active_vault_id points to an existing entry
        let active_valid = reg
            .active_vault_id
            .as_ref()
            .map(|id| reg.vaults.iter().any(|v| &v.id == id))
            .unwrap_or(false);
        if !active_valid {
            reg.active_vault_id = reg.vaults.first().map(|v| v.id.clone());
            write_registry(app, &reg)?;
        }
        if let Some(active_id) = &reg.active_vault_id {
            if let Some(entry) = reg.vaults.iter().find(|v| &v.id == active_id) {
                let p = PathBuf::from(&entry.path);
                let _ = ensure_vault_structure(&p);
                set_active_vault_path(app, &p);
            }
        }
        return Ok(reg);
    }

    let docs_dir = PathBuf::from(get_default_vaults_dir(app)?);
    let default_path = docs_dir.join("SuperLearn Vault");
    ensure_vault_structure(&default_path)?;

    // Migrate legacy single-file workspace if present
    if let Ok(legacy_path) = legacy_workspace_file_path(app) {
        let target_ws = default_path.join(".superlearn").join("workspace.json");
        if legacy_path.exists() && !target_ws.exists() {
            if let Ok(raw) = fs::read_to_string(&legacy_path) {
                let _ = fs::write(&target_ws, raw);
            }
        }
    }

    let id = format!("vault-{}", Uuid::new_v4());
    let entry = VaultRegistryEntry {
        id: id.clone(),
        name: "SuperLearn Vault".to_string(),
        path: default_path.to_string_lossy().to_string(),
        last_opened_at: Utc::now().to_rfc3339(),
    };

    reg.active_vault_id = Some(id);
    reg.vaults.push(entry);
    write_registry(app, &reg)?;
    set_active_vault_path(app, &default_path);
    Ok(reg)
}

pub fn list_vaults(app: &AppHandle) -> Result<VaultRegistry, String> {
    ensure_default_vault(app)
}

pub fn create_vault(
    app: &AppHandle,
    name: String,
    parent_dir: String,
) -> Result<VaultLoadResult, String> {
    let clean_name = sanitize_fs_name(&name, "SuperLearn Vault");
    let parent = PathBuf::from(parent_dir.trim());
    if parent_dir.trim().is_empty() {
        return Err("Location cannot be empty".to_string());
    }
    let vault_path = parent.join(&clean_name);
    ensure_vault_structure(&vault_path)?;

    let mut reg = read_registry(app)?;
    let path_str = vault_path.to_string_lossy().to_string();
    let now = Utc::now().to_rfc3339();

    let entry = if let Some(existing) = reg.vaults.iter_mut().find(|v| v.path == path_str) {
        existing.name = clean_name;
        existing.last_opened_at = now;
        existing.clone()
    } else {
        let created = VaultRegistryEntry {
            id: format!("vault-{}", Uuid::new_v4()),
            name: clean_name,
            path: path_str,
            last_opened_at: now,
        };
        reg.vaults.insert(0, created.clone());
        created
    };

    reg.active_vault_id = Some(entry.id.clone());
    write_registry(app, &reg)?;
    set_active_vault_path(app, &vault_path);

    load_vault_from_path(&vault_path, entry)
}

pub fn open_vault(app: &AppHandle, path: String) -> Result<VaultLoadResult, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Vault path cannot be empty".to_string());
    }
    let vault_path = PathBuf::from(trimmed);
    ensure_vault_structure(&vault_path)?;

    let folder_name = vault_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("SuperLearn Vault")
        .to_string();

    let mut reg = read_registry(app)?;
    let path_str = vault_path.to_string_lossy().to_string();
    let now = Utc::now().to_rfc3339();

    let entry = if let Some(existing) = reg.vaults.iter_mut().find(|v| v.path == path_str) {
        existing.last_opened_at = now;
        existing.clone()
    } else {
        let created = VaultRegistryEntry {
            id: format!("vault-{}", Uuid::new_v4()),
            name: folder_name,
            path: path_str,
            last_opened_at: now,
        };
        reg.vaults.insert(0, created.clone());
        created
    };

    reg.active_vault_id = Some(entry.id.clone());
    write_registry(app, &reg)?;
    set_active_vault_path(app, &vault_path);

    load_vault_from_path(&vault_path, entry)
}

pub fn remove_vault_from_list(app: &AppHandle, vault_id: String) -> Result<VaultRegistry, String> {
    let mut reg = read_registry(app)?;
    reg.vaults.retain(|v| v.id != vault_id);
    if reg.active_vault_id.as_deref() == Some(vault_id.as_str()) {
        reg.active_vault_id = reg.vaults.first().map(|v| v.id.clone());
    }
    write_registry(app, &reg)?;
    if let Some(active_id) = &reg.active_vault_id {
        if let Some(entry) = reg.vaults.iter().find(|v| &v.id == active_id) {
            set_active_vault_path(app, Path::new(&entry.path));
        }
    }
    Ok(reg)
}

