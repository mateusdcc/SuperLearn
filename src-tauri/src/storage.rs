use base64::Engine;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};
use uuid::Uuid;

pub struct ActiveVaultState(pub Mutex<Option<PathBuf>>);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultRegistryEntry {
    pub id: String,
    pub name: String,
    pub path: String,
    pub last_opened_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct VaultRegistry {
    pub active_vault_id: Option<String>,
    pub vaults: Vec<VaultRegistryEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultLoadResult {
    pub vault: VaultRegistryEntry,
    pub workspace_json: Option<String>,
    pub config_json: Option<String>,
    pub imported_folders: Vec<ImportedFolder>,
    pub is_new_empty: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedNote {
    pub id: String,
    pub title: String,
    pub body: String,
    pub color: Option<String>,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedFolder {
    pub name: String,
    pub notes: Vec<ImportedNote>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct VaultManifest {
    files: Vec<String>,
}

fn registry_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Could not resolve app data dir: {}", e))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create app data dir: {}", e))?;
    Ok(dir.join("vaults.json"))
}

fn legacy_workspace_file_path(app: &AppHandle) -> Result<PathBuf, String> {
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

fn ensure_vault_structure(vault_path: &Path) -> Result<(), String> {
    fs::create_dir_all(vault_path)
        .map_err(|e| format!("Failed to create vault directory: {}", e))?;
    fs::create_dir_all(vault_path.join(".superlearn"))
        .map_err(|e| format!("Failed to create .superlearn config directory: {}", e))?;
    fs::create_dir_all(vault_path.join("assets"))
        .map_err(|e| format!("Failed to create assets directory: {}", e))?;
    Ok(())
}

fn set_active_vault_path(app: &AppHandle, path: &Path) {
    if let Some(state) = app.try_state::<ActiveVaultState>() {
        if let Ok(mut guard) = state.0.lock() {
            *guard = Some(path.to_path_buf());
        }
    }
}

pub fn sanitize_fs_name(raw: &str, fallback: &str) -> String {
    let cleaned: String = raw
        .trim()
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '-',
            c if c.is_control() => ' ',
            other => other,
        })
        .collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = collapsed.trim_matches(|c| c == '.' || c == ' ' || c == '-');
    if trimmed.is_empty() {
        fallback.to_string()
    } else if trimmed.len() > 80 {
        trimmed.chars().take(80).collect::<String>().trim().to_string()
    } else {
        trimmed.to_string()
    }
}

fn unique_fs_name(base: &str, ext: &str, used: &mut HashSet<String>) -> String {
    let mut candidate = format!("{}{}", base, ext);
    let mut counter = 2;
    while !used.insert(candidate.to_lowercase()) {
        candidate = format!("{} ({}){}", base, counter, ext);
        counter += 1;
    }
    candidate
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

fn parse_frontmatter(raw: &str) -> (HashMap<String, String>, String) {
    let mut meta = HashMap::new();
    let normalized = raw.replace("\r\n", "\n");
    if let Some(rest) = normalized.strip_prefix("---\n") {
        if let Some(end_idx) = rest.find("\n---\n") {
            let fm = &rest[..end_idx];
            let body = &rest[end_idx + 5..];
            for line in fm.lines() {
                if let Some((k, v)) = line.split_once(':') {
                    let key = k.trim().to_lowercase();
                    let val = v.trim().trim_matches('"').trim_matches('\'').to_string();
                    if !key.is_empty() {
                        meta.insert(key, val);
                    }
                }
            }
            return (meta, body.trim().to_string());
        }
    }
    (meta, normalized.trim().to_string())
}

fn scan_markdown_notes_in_dir(dir: &Path) -> Vec<ImportedNote> {
    let mut notes = Vec::new();
    let Ok(entries) = fs::read_dir(dir) else {
        return notes;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(fname) = path.file_name().and_then(|s| s.to_str()) else {
            continue;
        };
        if fname.starts_with('.') || fname.ends_with(".web.md") || !fname.ends_with(".md") {
            continue;
        }
        let Ok(raw) = fs::read_to_string(&path) else {
            continue;
        };
        let (meta, body) = parse_frontmatter(&raw);
        let fallback_title = fname.trim_end_matches(".md").to_string();
        let title = meta
            .get("title")
            .cloned()
            .filter(|t| !t.is_empty())
            .unwrap_or(fallback_title);
        let id = meta
            .get("id")
            .cloned()
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| format!("note-{}", Uuid::new_v4()));
        let color = meta.get("color").cloned().filter(|v| !v.is_empty());
        let tags = meta
            .get("tags")
            .map(|raw_tags| {
                raw_tags
                    .trim_matches(|c| c == '[' || c == ']')
                    .split(',')
                    .map(|t| t.trim().trim_matches('"').trim_matches('\'').to_string())
                    .filter(|t| !t.is_empty())
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();

        notes.push(ImportedNote {
            id,
            title,
            body,
            color,
            tags,
        });
    }
    notes
}

fn scan_physical_vault_folders(vault_path: &Path) -> Vec<ImportedFolder> {
    let mut folders = Vec::new();
    let root_notes = scan_markdown_notes_in_dir(vault_path);
    if !root_notes.is_empty() {
        folders.push(ImportedFolder {
            name: "Notes".to_string(),
            notes: root_notes,
        });
    }

    if let Ok(entries) = fs::read_dir(vault_path) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            if name.starts_with('.') || name == "assets" {
                continue;
            }
            let notes = scan_markdown_notes_in_dir(&path);
            folders.push(ImportedFolder {
                name: name.to_string(),
                notes,
            });
        }
    }
    folders
}

fn load_vault_from_path(
    vault_path: &Path,
    entry: VaultRegistryEntry,
) -> Result<VaultLoadResult, String> {
    let sl_dir = vault_path.join(".superlearn");
    let ws_path = sl_dir.join("workspace.json");
    let cfg_path = sl_dir.join("config.json");

    let workspace_json = if ws_path.exists() {
        fs::read_to_string(&ws_path).ok()
    } else {
        None
    };

    let config_json = if cfg_path.exists() {
        fs::read_to_string(&cfg_path).ok()
    } else {
        None
    };

    let imported_folders = if workspace_json.is_none() {
        scan_physical_vault_folders(vault_path)
    } else {
        Vec::new()
    };

    let is_new_empty = workspace_json.is_none() && imported_folders.is_empty();

    Ok(VaultLoadResult {
        vault: entry,
        workspace_json,
        config_json,
        imported_folders,
        is_new_empty,
    })
}

fn html_to_markdown_simple(html: &str, plain_fallback: &str) -> String {
    if html.trim().is_empty() {
        return plain_fallback.to_string();
    }
    let mut out = html.to_string();
    // Preserve images in clean Markdown syntax with relative vault paths
    let mut result = String::new();
    let mut cursor = out.as_str();
    while let Some(img_start) = cursor.find("<img") {
        result.push_str(&cursor[..img_start]);
        let after = &cursor[img_start..];
        if let Some(tag_end) = after.find('>') {
            let tag = &after[..=tag_end];
            let src = extract_html_attr(tag, "data-vault-src")
                .or_else(|| extract_html_attr(tag, "src"))
                .unwrap_or_default();
            let clean_src = src
                .strip_prefix("slvault://localhost/")
                .unwrap_or(&src);
            let alt = extract_html_attr(tag, "alt").unwrap_or_default();
            if !clean_src.is_empty() {
                result.push_str(&format!("\n\n![{}]({})\n\n", alt, clean_src));
            }
            cursor = &after[tag_end + 1..];
        } else {
            break;
        }
    }
    result.push_str(cursor);
    out = result;

    // Convert basic block tags to readable markdown line breaks
    let replacements = [
        ("<h1>", "\n# "),
        ("</h1>", "\n\n"),
        ("<h2>", "\n## "),
        ("</h2>", "\n\n"),
        ("<h3>", "\n### "),
        ("</h3>", "\n\n"),
        ("<blockquote>", "\n> "),
        ("</blockquote>", "\n\n"),
        ("<p>", ""),
        ("</p>", "\n\n"),
        ("<br>", "\n"),
        ("<br/>", "\n"),
        ("<br />", "\n"),
        ("<li>", "- "),
        ("</li>", "\n"),
        ("<strong>", "**"),
        ("</strong>", "**"),
        ("<em>", "*"),
        ("</em>", "*"),
        ("<code>", "`"),
        ("</code>", "`"),
        ("<mark>", "=="),
        ("</mark>", "=="),
    ];
    for (from, to) in replacements {
        out = out.replace(from, to);
    }

    // Strip any remaining HTML tags cleanly
    let mut stripped = String::with_capacity(out.len());
    let mut in_tag = false;
    for ch in out.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => stripped.push(ch),
            _ => {}
        }
    }

    let decoded = stripped
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&nbsp;", " ");

    // Collapse excessive blank lines
    let mut lines: Vec<&str> = Vec::new();
    let mut blank_run = 0;
    for line in decoded.lines() {
        if line.trim().is_empty() {
            blank_run += 1;
            if blank_run <= 1 {
                lines.push("");
            }
        } else {
            blank_run = 0;
            lines.push(line.trim_end());
        }
    }
    let final_md = lines.join("\n").trim().to_string();
    if final_md.is_empty() {
        plain_fallback.to_string()
    } else {
        final_md
    }
}

fn extract_html_attr(tag: &str, attr_name: &str) -> Option<String> {
    let needle = format!("{}=\"", attr_name);
    let idx = tag.find(&needle)?;
    let rest = &tag[idx + needle.len()..];
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}

fn resolve_archive_rel_dir(
    archive_id: &str,
    archives_by_id: &HashMap<String, &Value>,
    folder_rel: &Path,
    archive_dir_names: &HashMap<String, String>,
) -> PathBuf {
    let mut chain = Vec::new();
    let mut visited = HashSet::new();
    let mut cur = Some(archive_id.to_string());
    while let Some(id) = cur {
        if !visited.insert(id.clone()) {
            break;
        }
        if let Some(name) = archive_dir_names.get(&id) {
            chain.push(name.clone());
        }
        cur = archives_by_id
            .get(&id)
            .and_then(|a| a.get("parentArchiveId"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
    }
    chain.reverse();
    let mut p = folder_rel.to_path_buf();
    for seg in chain {
        p.push(seg);
    }
    p
}

/// Syncs per-vault configuration (`.superlearn/config.json`), canonical snapshot
/// (`.superlearn/workspace.json`), AND physical folders, `.md` notes, `.web.md` clips,
/// and `_canvas.superlearn.json` canvas files into the vault directory on disk.
pub fn sync_vault_to_disk(
    app: &AppHandle,
    vault_path_str: String,
    workspace_payload: String,
    config_payload: Option<String>,
) -> Result<String, String> {
    let vault_path = PathBuf::from(vault_path_str.trim());
    ensure_vault_structure(&vault_path)?;
    set_active_vault_path(app, &vault_path);

    let sl_dir = vault_path.join(".superlearn");
    fs::write(sl_dir.join("workspace.json"), &workspace_payload)
        .map_err(|e| format!("Failed to write .superlearn/workspace.json: {}", e))?;

    if let Some(cfg) = config_payload {
        fs::write(sl_dir.join("config.json"), cfg)
            .map_err(|e| format!("Failed to write .superlearn/config.json: {}", e))?;
    }

    // Materialize physical folders, markdown notes, web clips, and canvas files
    let manifest_path = sl_dir.join("manifest.json");
    let prev_manifest: VaultManifest = fs::read_to_string(&manifest_path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();

    let mut written_rel_files: HashSet<String> = HashSet::new();

    if let Ok(parsed) = serde_json::from_str::<Value>(&workspace_payload) {
        let cases = parsed
            .get("cases")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        let sessions = parsed
            .get("sessions")
            .and_then(|v| v.as_object())
            .cloned()
            .unwrap_or_default();

        let mut used_root_dirs: HashSet<String> = HashSet::new();
        used_root_dirs.insert("assets".to_string());
        used_root_dirs.insert(".superlearn".to_string());

        for case_def in &cases {
            let Some(case_id) = case_def.get("id").and_then(|v| v.as_str()) else {
                continue;
            };
            let title = case_def
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("Untitled Folder");
            let safe_dir = sanitize_fs_name(title, "Untitled Folder");
            let folder_name = unique_fs_name(&safe_dir, "", &mut used_root_dirs);
            let folder_rel = PathBuf::from(&folder_name);
            let folder_abs = vault_path.join(&folder_rel);
            let _ = fs::create_dir_all(&folder_abs);

            let Some(session) = sessions.get(case_id) else {
                continue;
            };

            let archives = session
                .get("archives")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();

            let mut archives_by_id: HashMap<String, &Value> = HashMap::new();
            let mut owner_archive: HashMap<String, String> = HashMap::new();
            let mut archive_dir_names: HashMap<String, String> = HashMap::new();
            let mut used_archive_names: HashMap<String, HashSet<String>> = HashMap::new();

            for arch in &archives {
                if let Some(aid) = arch.get("id").and_then(|v| v.as_str()) {
                    archives_by_id.insert(aid.to_string(), arch);
                    let parent_key = arch
                        .get("parentArchiveId")
                        .and_then(|v| v.as_str())
                        .unwrap_or("__ROOT__")
                        .to_string();
                    let atitle = arch
                        .get("title")
                        .and_then(|v| v.as_str())
                        .unwrap_or("Subfolder");
                    let safe_a = sanitize_fs_name(atitle, "Subfolder");
                    let used_set = used_archive_names.entry(parent_key).or_default();
                    let unique_a = unique_fs_name(&safe_a, "", used_set);
                    archive_dir_names.insert(aid.to_string(), unique_a);

                    if let Some(members) = arch.get("memberIds").and_then(|v| v.as_array()) {
                        for m in members {
                            if let Some(mid) = m.as_str() {
                                owner_archive.insert(mid.to_string(), aid.to_string());
                            }
                        }
                    }
                }
            }

            // Create physical subdirectories + _archive.superlearn.json for each subfolder
            for arch in &archives {
                if let Some(aid) = arch.get("id").and_then(|v| v.as_str()) {
                    let arch_rel = resolve_archive_rel_dir(
                        aid,
                        &archives_by_id,
                        &folder_rel,
                        &archive_dir_names,
                    );
                    let arch_abs = vault_path.join(&arch_rel);
                    let _ = fs::create_dir_all(&arch_abs);
                    let file_rel = arch_rel.join("_archive.superlearn.json");
                    if let Ok(pretty) = serde_json::to_string_pretty(arch) {
                        if fs::write(vault_path.join(&file_rel), pretty).is_ok() {
                            written_rel_files.insert(file_rel.to_string_lossy().to_string());
                        }
                    }
                }
            }

            // Write physical _canvas.superlearn.json for this folder
            let canvas_doc = json!({
                "version": 1,
                "folderId": case_id,
                "title": title,
                "folderMetadata": session.get("folderMetadata").unwrap_or(&Value::Null),
                "subgoals": session.get("subgoals").unwrap_or(&json!([])),
                "groups": session.get("groups").unwrap_or(&json!([])),
                "edges": session.get("edges").unwrap_or(&json!([])),
                "goals": session.get("goals").unwrap_or(&json!([])),
                "flashcards": session.get("flashcards").unwrap_or(&json!([])),
                "images": session.get("images").unwrap_or(&json!([])),
                "pdfs": session.get("pdfs").unwrap_or(&json!([])),
                "symlinks": session.get("symlinks").unwrap_or(&json!([])),
                "cardLayouts": session.get("cardLayouts").unwrap_or(&json!({})),
                "lastUpdated": session.get("lastUpdated").unwrap_or(&Value::Null),
            });
            let canvas_rel = folder_rel.join("_canvas.superlearn.json");
            if let Ok(pretty) = serde_json::to_string_pretty(&canvas_doc) {
                if fs::write(vault_path.join(&canvas_rel), pretty).is_ok() {
                    written_rel_files.insert(canvas_rel.to_string_lossy().to_string());
                }
            }

            let layouts = session.get("cardLayouts").and_then(|v| v.as_object());
            let mut used_files_per_dir: HashMap<PathBuf, HashSet<String>> = HashMap::new();

            // Write physical Markdown files for each Note
            if let Some(notes) = session.get("notes").and_then(|v| v.as_array()) {
                for note in notes {
                    let Some(nid) = note.get("id").and_then(|v| v.as_str()) else {
                        continue;
                    };
                    let ntitle = note
                        .get("title")
                        .and_then(|v| v.as_str())
                        .unwrap_or("Untitled Note");
                    let html = note.get("html").and_then(|v| v.as_str()).unwrap_or("");
                    let plain = note
                        .get("plainText")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let updated_at = note
                        .get("updatedAt")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let color = note
                        .get("color")
                        .and_then(|v| v.as_str())
                        .or_else(|| {
                            layouts
                                .and_then(|l| l.get(nid))
                                .and_then(|cl| cl.get("color"))
                                .and_then(|c| c.as_str())
                        })
                        .unwrap_or("sage");
                    let tags: Vec<String> = note
                        .get("tags")
                        .and_then(|v| v.as_array())
                        .map(|arr| {
                            arr.iter()
                                .filter_map(|t| t.as_str().map(|s| s.to_string()))
                                .collect()
                        })
                        .unwrap_or_default();

                    let dir_rel = if let Some(aid) = owner_archive.get(nid) {
                        resolve_archive_rel_dir(
                            aid,
                            &archives_by_id,
                            &folder_rel,
                            &archive_dir_names,
                        )
                    } else {
                        folder_rel.clone()
                    };
                    let _ = fs::create_dir_all(vault_path.join(&dir_rel));

                    let safe_note = sanitize_fs_name(ntitle, "Untitled Note");
                    let used = used_files_per_dir.entry(dir_rel.clone()).or_default();
                    let file_name = unique_fs_name(&safe_note, ".md", used);
                    let file_rel = dir_rel.join(file_name);

                    let body_md = html_to_markdown_simple(html, plain);
                    let escaped_title = ntitle.replace('"', "\\\"");
                    let tags_yaml = tags.join(", ");
                    let md_content = format!(
                        "---\nid: {}\ntitle: \"{}\"\ncolor: {}\ntags: [{}]\nupdatedAt: \"{}\"\n---\n\n{}\n",
                        nid, escaped_title, color, tags_yaml, updated_at, body_md
                    );

                    if fs::write(vault_path.join(&file_rel), md_content).is_ok() {
                        written_rel_files.insert(file_rel.to_string_lossy().to_string());
                    }
                }
            }

            // Write physical Markdown files for clipped Web sources
            if let Some(sources) = session.get("sources").and_then(|v| v.as_array()) {
                for src in sources {
                    let Some(sid) = src.get("id").and_then(|v| v.as_str()) else {
                        continue;
                    };
                    let stitle = src
                        .get("title")
                        .and_then(|v| v.as_str())
                        .unwrap_or("Web Clip");
                    let url = src.get("url").and_then(|v| v.as_str()).unwrap_or("");
                    let domain = src.get("domain").and_then(|v| v.as_str()).unwrap_or("");
                    let md = src.get("markdown").and_then(|v| v.as_str()).unwrap_or("");
                    let user_note = src.get("userNote").and_then(|v| v.as_str()).unwrap_or("");

                    let dir_rel = if let Some(aid) = owner_archive.get(sid) {
                        resolve_archive_rel_dir(
                            aid,
                            &archives_by_id,
                            &folder_rel,
                            &archive_dir_names,
                        )
                    } else {
                        folder_rel.clone()
                    };
                    let _ = fs::create_dir_all(vault_path.join(&dir_rel));

                    let safe_src = sanitize_fs_name(stitle, "Web Clip");
                    let used = used_files_per_dir.entry(dir_rel.clone()).or_default();
                    let file_name = unique_fs_name(&safe_src, ".web.md", used);
                    let file_rel = dir_rel.join(file_name);

                    let escaped_title = stitle.replace('"', "\\\"");
                    let mut content = format!(
                        "---\nid: {}\ntitle: \"{}\"\nurl: \"{}\"\ndomain: \"{}\"\n---\n\n{}\n",
                        sid, escaped_title, url, domain, md
                    );
                    if !user_note.trim().is_empty() {
                        content.push_str(&format!("\n## Personal Note\n\n{}\n", user_note.trim()));
                    }

                    if fs::write(vault_path.join(&file_rel), content).is_ok() {
                        written_rel_files.insert(file_rel.to_string_lossy().to_string());
                    }
                }
            }
        }

        // Remove stale managed files that were renamed, moved, or deleted
        let mut stale_dirs: Vec<PathBuf> = Vec::new();
        for old_rel in &prev_manifest.files {
            if !written_rel_files.contains(old_rel) {
                let old_abs = vault_path.join(old_rel);
                if old_abs.is_file() {
                    let _ = fs::remove_file(&old_abs);
                    if let Some(parent) = old_abs.parent() {
                        if parent != vault_path {
                            stale_dirs.push(parent.to_path_buf());
                        }
                    }
                }
            }
        }
        // Clean up empty directories left behind by moves/renames (deepest first)
        stale_dirs.sort_by_key(|d| std::cmp::Reverse(d.components().count()));
        for dir in stale_dirs {
            let mut cur = dir.as_path();
            while cur != vault_path && cur.starts_with(&vault_path) {
                if fs::remove_dir(cur).is_err() {
                    break;
                }
                match cur.parent() {
                    Some(p) => cur = p,
                    None => break,
                }
            }
        }

        let new_manifest = VaultManifest {
            files: written_rel_files.into_iter().collect(),
        };
        if let Ok(raw_manifest) = serde_json::to_string_pretty(&new_manifest) {
            let _ = fs::write(&manifest_path, raw_manifest);
        }
    }

    Ok(vault_path.to_string_lossy().to_string())
}

pub fn save_vault_image(
    vault_path_str: String,
    filename: String,
    base64_data: String,
) -> Result<String, String> {
    let vault_path = PathBuf::from(vault_path_str.trim());
    ensure_vault_structure(&vault_path)?;

    let raw_b64 = base64_data
        .split_once(",")
        .map(|(_, b)| b)
        .unwrap_or(&base64_data)
        .trim();

    let bytes = base64::engine::general_purpose::STANDARD
        .decode(raw_b64)
        .map_err(|e| format!("Failed to decode image data: {}", e))?;

    let ext = Path::new(&filename)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .filter(|e| matches!(e.as_str(), "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "bmp" | "pdf"))
        .unwrap_or_else(|| "png".to_string());

    let stem = Path::new(&filename)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("image");
    let safe_stem = sanitize_fs_name(stem, "image");
    let unique = format!(
        "{}-{}.{}",
        safe_stem,
        &Uuid::new_v4().to_string()[..8],
        ext
    );

    let rel_path = format!("assets/{}", unique);
    let abs_path = vault_path.join(&rel_path);
    fs::write(&abs_path, bytes).map_err(|e| format!("Failed to write vault image: {}", e))?;

    Ok(rel_path)
}

pub fn read_vault_asset_bytes(vault_path: &Path, rel_path: &str) -> Result<(Vec<u8>, &'static str), String> {
    let clean = rel_path.trim_start_matches('/');
    let decoded = urlencoding::decode(clean)
        .map(|c| c.into_owned())
        .unwrap_or_else(|_| clean.to_string());

    let rel = Path::new(&decoded);
    for comp in rel.components() {
        match comp {
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err("Invalid asset path".to_string());
            }
            _ => {}
        }
    }

    let abs = vault_path.join(rel);
    if !abs.exists() || !abs.is_file() {
        return Err("Asset not found".to_string());
    }
    let bytes = fs::read(&abs).map_err(|e| format!("Failed to read asset: {}", e))?;
    let mime = match abs
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .as_deref()
    {
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("svg") => "image/svg+xml",
        Some("bmp") => "image/bmp",
        Some("pdf") => "application/pdf",
        Some("json") => "application/json",
        Some("md") => "text/markdown; charset=utf-8",
        _ => "application/octet-stream",
    };
    Ok((bytes, mime))
}

pub fn pick_directory_dialog(prompt: Option<String>) -> Result<Option<String>, String> {
    let message = prompt
        .unwrap_or_else(|| "Select a folder for your SuperLearn vault".to_string())
        .replace('"', "\\\"");

    #[cfg(target_os = "macos")]
    {
        let script = format!("POSIX path of (choose folder with prompt \"{}\")", message);
        let output = Command::new("osascript")
            .arg("-e")
            .arg(&script)
            .output()
            .map_err(|e| format!("Failed to launch macOS folder picker: {}", e))?;
        if !output.status.success() {
            // User cancelled dialog
            return Ok(None);
        }
        let chosen = String::from_utf8_lossy(&output.stdout)
            .trim()
            .trim_end_matches('/')
            .to_string();
        if chosen.is_empty() {
            Ok(None)
        } else {
            Ok(Some(chosen))
        }
    }

    #[cfg(target_os = "linux")]
    {
        let output = Command::new("zenity")
            .args(["--file-selection", "--directory", "--title", &message])
            .output();
        if let Ok(out) = output {
            if out.status.success() {
                let chosen = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !chosen.is_empty() {
                    return Ok(Some(chosen));
                }
            }
        }
        Ok(None)
    }

    #[cfg(target_os = "windows")]
    {
        let ps = format!(
            "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.FolderBrowserDialog; $f.Description = '{}'; if ($f.ShowDialog() -eq 'OK') {{ Write-Output $f.SelectedPath }}",
            message.replace('\'', "''")
        );
        let output = Command::new("powershell")
            .args(["-NoProfile", "-Command", &ps])
            .output();
        if let Ok(out) = output {
            if out.status.success() {
                let chosen = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !chosen.is_empty() {
                    return Ok(Some(chosen));
                }
            }
        }
        Ok(None)
    }
}

pub fn reveal_in_finder(path: String) -> Result<(), String> {
    let target = PathBuf::from(path.trim());
    if !target.exists() {
        return Err("Path does not exist on disk".to_string());
    }

    #[cfg(target_os = "macos")]
    {
        let mut cmd = Command::new("open");
        if target.is_file() {
            cmd.arg("-R");
        }
        cmd.arg(&target)
            .spawn()
            .map_err(|e| format!("Failed to open Finder: {}", e))?;
        Ok(())
    }

    #[cfg(target_os = "linux")]
    {
        let dir = if target.is_file() {
            target.parent().unwrap_or(&target)
        } else {
            &target
        };
        Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| format!("Failed to open file manager: {}", e))?;
        Ok(())
    }

    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(&target)
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {}", e))?;
        Ok(())
    }
}

// Legacy compatibility commands routed to the active vault
pub fn save_workspace_state(app: &AppHandle, payload: String) -> Result<String, String> {
    let reg = ensure_default_vault(app)?;
    if let Some(active_id) = reg.active_vault_id {
        if let Some(entry) = reg.vaults.into_iter().find(|v| v.id == active_id) {
            return sync_vault_to_disk(app, entry.path, payload, None);
        }
    }
    let path = legacy_workspace_file_path(app)?;
    fs::write(&path, payload).map_err(|e| format!("Failed to write workspace state: {}", e))?;
    Ok(path.to_string_lossy().to_string())
}

pub fn load_workspace_state(app: &AppHandle) -> Result<Option<String>, String> {
    let reg = ensure_default_vault(app)?;
    if let Some(active_id) = reg.active_vault_id {
        if let Some(entry) = reg.vaults.into_iter().find(|v| v.id == active_id) {
            let ws_path = PathBuf::from(&entry.path)
                .join(".superlearn")
                .join("workspace.json");
            if ws_path.exists() {
                return Ok(fs::read_to_string(ws_path).ok());
            }
        }
    }
    let path = legacy_workspace_file_path(app)?;
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read workspace state: {}", e))?;
    Ok(Some(raw))
}

pub fn export_dossier_markdown(
    app: &AppHandle,
    filename: String,
    markdown: String,
) -> Result<String, String> {
    let safe_name = sanitize_fs_name(&filename, "superlearn-export");
    let final_name = if safe_name.ends_with(".md") {
        safe_name
    } else {
        format!("{}.md", safe_name)
    };

    let export_dir = app
        .path()
        .download_dir()
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| format!("Could not resolve export directory: {}", e))?;

    fs::create_dir_all(&export_dir)
        .map_err(|e| format!("Failed to prepare export directory: {}", e))?;

    let target = export_dir.join(final_name);
    fs::write(&target, markdown).map_err(|e| format!("Failed to export dossier: {}", e))?;
    Ok(target.to_string_lossy().to_string())
}
