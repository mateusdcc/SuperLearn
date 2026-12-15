use crate::domain::markdown::sanitize_fs_name;
use crate::plugins::storage::registry::ensure_vault_structure;
use base64::Engine;
use std::fs;
use std::path::{Component, Path, PathBuf};
use uuid::Uuid;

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

pub fn read_vault_pdf_range(
    vault_path: &Path,
    rel_path: &str,
    range: &str,
) -> Option<(Vec<u8>, u64, u64, u64)> {
    use std::io::{Read, Seek, SeekFrom};

    let decoded = urlencoding::decode(rel_path.trim_start_matches('/')).ok()?;
    let relative = Path::new(decoded.as_ref());
    if relative.extension()?.to_str()?.to_lowercase() != "pdf"
        || relative.components().any(|part| !matches!(part, Component::Normal(_)))
    {
        return None;
    }
    let path = vault_path.join(relative).canonicalize().ok()?;
    if !path.starts_with(vault_path.canonicalize().ok()?) {
        return None;
    }
    let (start, last) = range.strip_prefix("bytes=")?.split_once('-')?;
    let start: u64 = start.parse().ok()?;
    let last: u64 = last.parse().ok()?;
    let mut file = fs::File::open(path).ok()?;
    let total = file.metadata().ok()?.len();
    let end = last.min(total.checked_sub(1)?);
    let size = end.checked_sub(start)?.checked_add(1)?.try_into().ok()?;
    let mut bytes = vec![0; size];
    file.seek(SeekFrom::Start(start)).ok()?;
    file.read_exact(&mut bytes).ok()?;
    Some((bytes, start, end, total))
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

