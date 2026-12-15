use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::process::Command;

fn candidate_search_dirs() -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();
    let mut seen: HashSet<PathBuf> = HashSet::new();

    if let Ok(path_var) = std::env::var("PATH") {
        for entry in std::env::split_paths(&path_var) {
            if seen.insert(entry.clone()) {
                dirs.push(entry);
            }
        }
    }

    let mut extra: Vec<PathBuf> = vec![
        PathBuf::from("/opt/homebrew/bin"),
        PathBuf::from("/opt/homebrew/sbin"),
        PathBuf::from("/usr/local/bin"),
        PathBuf::from("/usr/bin"),
        PathBuf::from("/bin"),
    ];

    if let Ok(home) = std::env::var("HOME") {
        let home_path = PathBuf::from(&home);
        extra.push(home_path.join(".local/bin"));
        extra.push(home_path.join(".cargo/bin"));
        extra.push(home_path.join(".bun/bin"));
        extra.push(home_path.join(".npm-global/bin"));
        extra.push(home_path.join(".volta/bin"));
        extra.push(home_path.join("bin"));
        extra.push(home_path.join(".antigravity/bin"));
        extra.push(home_path.join(".opencode/bin"));

        // Scan NVM node versions if present
        let nvm_versions = home_path.join(".nvm/versions/node");
        if let Ok(entries) = std::fs::read_dir(&nvm_versions) {
            for entry in entries.flatten() {
                let bin = entry.path().join("bin");
                if bin.is_dir() {
                    extra.push(bin);
                }
            }
        }
    }

    for entry in extra {
        if seen.insert(entry.clone()) {
            dirs.push(entry);
        }
    }

    dirs
}

pub fn extended_path_env() -> String {
    let dirs = candidate_search_dirs();
    std::env::join_paths(dirs)
        .map(|os| os.to_string_lossy().to_string())
        .unwrap_or_else(|_| std::env::var("PATH").unwrap_or_default())
}

pub fn resolve_binary(binary: &str) -> Option<PathBuf> {
    let path = Path::new(binary);
    if path.is_absolute() && path.is_file() {
        return Some(path.to_path_buf());
    }

    for dir in candidate_search_dirs() {
        let candidate = dir.join(binary);
        if candidate.is_file() {
            return Some(candidate);
        }
        #[cfg(target_os = "windows")]
        {
            for ext in ["exe", "cmd", "bat"] {
                let win_cand = dir.join(format!("{}.{}", binary, ext));
                if win_cand.is_file() {
                    return Some(win_cand);
                }
            }
        }
    }
    None
}

pub async fn probe_version(bin: &Path, args: &[&str]) -> Option<String> {
    let output = tokio::time::timeout(
        Duration::from_secs(4),
        Command::new(bin)
            .args(args)
            .env("PATH", extended_path_env())
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .output(),
    )
    .await
    .ok()?
    .ok()?;

    let raw = if !output.stdout.is_empty() {
        String::from_utf8_lossy(&output.stdout).to_string()
    } else {
        String::from_utf8_lossy(&output.stderr).to_string()
    };

    raw.lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(|s| s.chars().take(80).collect())
}

pub async fn probe_ollama_models(bin: &Path) -> Vec<String> {
    let output = match tokio::time::timeout(
        Duration::from_secs(4),
        Command::new(bin)
            .arg("list")
            .env("PATH", extended_path_env())
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .output(),
    )
    .await
    {
        Ok(Ok(out)) if out.status.success() => out,
        _ => return Vec::new(),
    };

    let stdout = String::from_utf8_lossy(&output.stdout);
    stdout
        .lines()
        .skip(1)
        .filter_map(|line| {
            let first = line.split_whitespace().next()?.trim();
            if first.is_empty() {
                None
            } else {
                Some(first.to_string())
            }
        })
        .collect()
}

fn dedupe_models(list: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for m in list {
        let clean = m.trim().to_string();
        if !clean.is_empty() && seen.insert(clean.clone()) {
            out.push(clean);
        }
    }
    out
}

fn read_json_model_field(path: &Path, keys: &[&str]) -> Option<String> {
    let raw = std::fs::read_to_string(path).ok()?;
    let val: serde_json::Value = serde_json::from_str(&raw).ok()?;
    for key in keys {
        if let Some(s) = val.get(*key).and_then(|v| v.as_str()) {
            let clean = s.trim();
            if !clean.is_empty() {
                return Some(clean.to_string());
            }
        }
    }
    None
}

fn read_toml_model_field(path: &Path) -> Option<String> {
    let raw = std::fs::read_to_string(path).ok()?;
    for line in raw.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("model") {
            let rest = rest.trim_start();
            if let Some(after_eq) = rest.strip_prefix('=') {
                let val = after_eq
                    .trim()
                    .trim_matches('"')
                    .trim_matches('\'')
                    .to_string();
                if !val.is_empty() {
                    return Some(val);
                }
            }
        }
    }
    None
}

async fn probe_command_model_lines(bin: &Path, args: &[&str]) -> Vec<String> {
    let output = match tokio::time::timeout(
        Duration::from_secs(3),
        Command::new(bin)
            .args(args)
            .env("PATH", extended_path_env())
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .output(),
    )
    .await
    {
        Ok(Ok(out)) if out.status.success() => out,
        _ => return Vec::new(),
    };

    let stdout = strip_ansi(&String::from_utf8_lossy(&output.stdout));
    let mut found = Vec::new();
    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty()
            || trimmed.starts_with('#')
            || trimmed.starts_with('-')
            || trimmed.contains("Usage:")
            || trimmed.contains("Available")
            || trimmed.len() > 80
        {
            continue;
        }
        let token = trimmed.split_whitespace().next().unwrap_or("");
        if token.len() >= 3
            && token
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '/' | ':'))
            && (token.contains('-') || token.contains('/') || token.contains(':'))
        {
            found.push(token.to_string());
        }
    }
    dedupe_models(found)
}

pub async fn probe_provider_models(provider_id: &str, bin: &Path) -> Vec<String> {
    let home = std::env::var("HOME").ok().map(PathBuf::from);
    let mut models: Vec<String> = Vec::new();

    match provider_id {
        "ollama" => {
            models.extend(probe_ollama_models(bin).await);
        }
        "opencode" => {
            models.extend(probe_command_model_lines(bin, &["models"]).await);
        }
        "agy" => {
            if let Some(h) = &home {
                if let Some(m) =
                    read_json_model_field(&h.join(".gemini/antigravity/settings.json"), &["model", "defaultModel"])
                {
                    models.push(m);
                }
            }
            models.extend(
                [
                    "gemini-2.5-pro",
                    "gemini-2.5-flash",
                    "claude-sonnet-4-5",
                    "claude-opus-4-5",
                ]
                .into_iter()
                .map(String::from),
            );
        }
        "codex" => {
            if let Some(h) = &home {
                if let Some(m) = read_toml_model_field(&h.join(".codex/config.toml")) {
                    models.push(m);
                }
            }
            models.extend(
                ["gpt-5.4", "gpt-5.3-codex", "gpt-5-codex", "o4-mini", "o3"]
                    .into_iter()
                    .map(String::from),
            );
        }
        "claude" => {
            if let Some(h) = &home {
                if let Some(m) =
                    read_json_model_field(&h.join(".claude/settings.json"), &["model"])
                {
                    models.push(m);
                }
            }
            models.extend(
                [
                    "sonnet",
                    "opus",
                    "haiku",
                    "claude-sonnet-4-5",
                    "claude-opus-4-5",
                ]
                .into_iter()
                .map(String::from),
            );
        }
        "gemini" => {
            if let Some(h) = &home {
                if let Some(m) =
                    read_json_model_field(&h.join(".gemini/settings.json"), &["model", "defaultModel"])
                {
                    models.push(m);
                }
            }
            models.extend(
                ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.5-flash-lite"]
                    .into_iter()
                    .map(String::from),
            );
        }
        _ => {}
    }

    dedupe_models(models)
}

pub fn strip_ansi(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\x1b' {
            if let Some(&'[') = chars.peek() {
                chars.next();
                while let Some(nc) = chars.next() {
                    if ('@'..='~').contains(&nc) {
                        break;
                    }
                }
            }
        } else {
            out.push(c);
        }
    }
    out
}

