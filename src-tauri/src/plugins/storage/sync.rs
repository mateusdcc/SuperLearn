use crate::domain::markdown::{
    html_to_markdown_simple, parse_frontmatter, sanitize_fs_name, unique_fs_name,
};
use crate::domain::models::{ImportedFolder, ImportedNote, VaultLoadResult, VaultRegistryEntry};
use crate::plugins::storage::registry::{
    ensure_default_vault, ensure_vault_structure, legacy_workspace_file_path, set_active_vault_path,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct VaultManifest {
    files: Vec<String>,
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

        let math_renderer = meta
            .get("math renderer")
            .filter(|value| matches!(value.as_str(), "LaTeX" | "Typst"))
            .cloned();
        notes.push(ImportedNote {
            math_renderer,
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

pub(crate) fn load_vault_from_path(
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

            // Mirror note and source view metadata alongside the canvas layout.
            let collect_metadata = |collection: &str, key: &str| -> serde_json::Map<String, Value> {
                session.get(collection).and_then(Value::as_array).into_iter().flatten()
                    .filter_map(|node| Some((node.get("id")?.as_str()?.to_owned(), node.get(key)?.clone())))
                    .collect()
            };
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
                "graphs": session.get("graphs").unwrap_or(&json!([])),
                "flashcards": session.get("flashcards").unwrap_or(&json!([])),
                "images": session.get("images").unwrap_or(&json!([])),
                "pdfs": session.get("pdfs").unwrap_or(&json!([])),
                "symlinks": session.get("symlinks").unwrap_or(&json!([])),
                "bookmarks": session.get("bookmarks").unwrap_or(&json!([])),
                "functions": session.get("functions").unwrap_or(&json!([])),
                "subgoalAggregators": collect_metadata("notes", "subgoalAggregator"),
                "noteMathRenderers": collect_metadata("notes", "mathRenderer"),
                "noteAggregators": collect_metadata("notes", "aggregators"),
                "sourceSectionViews": collect_metadata("sources", "sectionView"),
                "sourceHighlights": collect_metadata("sources", "highlights"),
                "notePassageContent": collect_metadata("notes", "html"),
                "chatNodes": collect_metadata("sources", "chat"),
                "aiDescriptions": collect_metadata("sources", "aiDescription"),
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
                    let math_metadata = match note.get("mathRenderer").and_then(Value::as_str) {
                        Some(renderer @ ("LaTeX" | "Typst")) => format!("Math Renderer: \"{}\"\n", renderer),
                        _ => String::new(),
                    };
                    let md_content = format!(
                        "---\nid: {}\ntitle: \"{}\"\ncolor: {}\ntags: [{}]\nupdatedAt: \"{}\"\n{}---\n\n{}\n",
                        nid, escaped_title, color, tags_yaml, updated_at, math_metadata, body_md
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
