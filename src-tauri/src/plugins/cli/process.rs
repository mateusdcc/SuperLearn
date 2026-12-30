use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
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
        Duration::from_secs(8),
        Command::new(bin)
            .args(args)
            .env("PATH", extended_path_env())
            .kill_on_drop(true)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .output(),
    ).await {
        Ok(Ok(out)) if out.status.success() => out,
        _ => return Vec::new(),
    };

    model_ids_from_output(&String::from_utf8_lossy(&output.stdout))
}

fn model_ids_from_output(output: &str) -> Vec<String> {
    let lines = strip_ansi(output);
    dedupe_models(lines.lines().filter_map(|line| {
        let token = line.split_whitespace().next()?;
        let shaped = line.contains('\t') || token.contains(['-', '/', ':']);
        (shaped && token.as_bytes().first()?.is_ascii_alphanumeric()
            && token.bytes().all(|c| c.is_ascii_alphanumeric() || b"-_./:".contains(&c)))
            .then(|| token.to_owned())
    }).collect())
}

#[derive(Default)]
pub struct ModelCatalog {
    pub ids: Vec<String>,
    pub reasoning: BTreeMap<String, Vec<String>>,
    pub default_model: Option<String>,
}

impl ModelCatalog {
    fn add_codex_model(&mut self, row: &Value, cached: bool) {
        let (id_field, levels_field, effort_field) = if cached {
            ("slug", "supported_reasoning_levels", "effort")
        } else {
            ("model", "supportedReasoningEfforts", "reasoningEffort")
        };
        if row["hidden"].as_bool() == Some(true)
            || (cached && row["visibility"].as_str().is_some_and(|value| value != "list"))
        {
            return;
        }
        let Some(id) = row[id_field].as_str().filter(|id| !id.is_empty()) else { return };
        if self.reasoning.contains_key(id) {
            return;
        }
        self.ids.push(id.to_owned());
        self.reasoning.insert(id.to_owned(), row[levels_field].as_array().into_iter().flatten()
            .filter_map(|level| level[effort_field].as_str().map(str::to_owned)).collect());
        if row["isDefault"].as_bool() == Some(true) {
            self.default_model = Some(id.to_owned());
        }
    }
}

async fn read_rpc_reply(
    stdout: &mut tokio::io::Lines<BufReader<tokio::process::ChildStdout>>,
    id: u64,
) -> Option<Value> {
    while let Some(line) = stdout.next_line().await.ok()? {
        if let Ok(message) = serde_json::from_str::<Value>(&line) {
            if message["id"].as_u64() == Some(id) {
                return message.get("result").cloned();
            }
        }
    }
    None
}

async fn probe_codex_models(bin: &Path) -> Option<ModelCatalog> {
    let mut process = Command::new(bin)
        .arg("app-server")
        .env("PATH", extended_path_env())
        .kill_on_drop(true)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn().ok()?;
    let mut stdin = process.stdin.take()?;
    let mut stdout = BufReader::new(process.stdout.take()?).lines();

    let initialize = json!({
        "id": 1, "method": "initialize",
        "params": { "clientInfo": { "name": "superlearn", "version": env!("CARGO_PKG_VERSION") } }
    });
    stdin.write_all(format!("{initialize}\n").as_bytes()).await.ok()?;
    read_rpc_reply(&mut stdout, 1).await?;
    stdin.write_all(b"{\"method\":\"initialized\"}\n").await.ok()?;

    let mut catalog = ModelCatalog::default();
    let mut cursors = HashSet::new();
    let mut cursor = None;
    for id in 2.. {
        let request = json!({
            "id": id, "method": "model/list",
            "params": { "limit": 100, "includeHidden": false, "cursor": cursor }
        });
        stdin.write_all(format!("{request}\n").as_bytes()).await.ok()?;
        let result = read_rpc_reply(&mut stdout, id).await?;
        for model in result["data"].as_array()? {
            catalog.add_codex_model(model, false);
        }
        let Some(next) = result["nextCursor"].as_str() else { break };
        if !cursors.insert(next.to_owned()) {
            break;
        }
        cursor = Some(next.to_owned());
    }
    Some(catalog)
}

pub async fn probe_provider_models(provider_id: &str, bin: &Path) -> ModelCatalog {
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let mut catalog = ModelCatalog::default();
    match provider_id {
        "ollama" => catalog.ids = probe_ollama_models(bin).await,
        "opencode" => catalog.ids = probe_command_model_lines(bin, &["models"]).await,
        "agy" => {
            catalog.ids = probe_command_model_lines(bin, &["models"]).await;
            catalog.default_model = home.as_ref().and_then(|h|
                read_json_model_field(&h.join(".gemini/antigravity/settings.json"), &["model", "defaultModel"]));
        }
        "codex" => {
            let codex_home = std::env::var_os("CODEX_HOME").map(PathBuf::from)
                .or_else(|| home.as_ref().map(|h| h.join(".codex")));
            catalog = tokio::time::timeout(Duration::from_secs(8), probe_codex_models(bin))
                .await.ok().flatten().unwrap_or_default();
            if catalog.ids.is_empty() {
                let cached = codex_home.as_ref().and_then(|dir| std::fs::read(dir.join("models_cache.json")).ok())
                    .and_then(|data| serde_json::from_slice::<Value>(&data).ok());
                if let Some(models) = cached.as_ref().and_then(|value| value["models"].as_array()) {
                    for model in models {
                        catalog.add_codex_model(model, true);
                    }
                }
            }
            if let Some(configured) = codex_home.as_ref().and_then(|dir| read_toml_model_field(&dir.join("config.toml"))) {
                catalog.default_model = Some(configured);
            }
        }
        "claude" => {
            catalog.default_model = home.as_ref().and_then(|h| read_json_model_field(&h.join(".claude/settings.json"), &["model"]));
            catalog.ids = ["sonnet", "opus", "haiku"].into_iter().map(str::to_owned).collect();
        }
        "gemini" => {
            catalog.default_model = home.as_ref().and_then(|h| read_json_model_field(&h.join(".gemini/settings.json"), &["model", "defaultModel"]));
            catalog.ids = ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.5-flash-lite"].into_iter().map(str::to_owned).collect();
        }
        _ => {}
    }
    if let Some(default) = &catalog.default_model {
        if !catalog.ids.contains(default) { catalog.ids.insert(0, default.clone()); }
    }
    catalog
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



#[cfg(test)]
mod model_tests {
    use super::*;

    #[test]
    fn model_list_keeps_every_available_id_without_accepting_banner_text() {
        let output = "Available models:\n\x1b[34mgemini-4-neon-high\x1b[0m\tGemini 4 Neon\nopus\tOpus\nprovider/some-long-model-identifier-v2\nopus\tDuplicate\n";
        assert_eq!(
            model_ids_from_output(output),
            ["gemini-4-neon-high", "opus", "provider/some-long-model-identifier-v2"],
        );
    }

    #[test]
    fn codex_catalog_keeps_model_specific_effort_and_skips_hidden_models() {
        let mut catalog = ModelCatalog::default();
        catalog.add_codex_model(&json!({
            "model": "visible-model", "isDefault": true, "hidden": false,
            "supportedReasoningEfforts": [{"reasoningEffort": "low"}, {"reasoningEffort": "persistent"}]
        }), false);
        catalog.add_codex_model(&json!({"model": "internal-model", "hidden": true}), false);
        catalog.add_codex_model(&json!({
            "slug": "cached-model", "visibility": "list", "supported_reasoning_levels": [{"effort": "high"}]
        }), true);
        assert_eq!(catalog.ids, ["visible-model", "cached-model"]);
        assert_eq!(catalog.default_model.as_deref(), Some("visible-model"));
        assert_eq!(catalog.reasoning["visible-model"], ["low", "persistent"]);
        assert_eq!(catalog.reasoning["cached-model"], ["high"]);
    }
}
