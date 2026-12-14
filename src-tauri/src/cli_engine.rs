use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CliProviderInfo {
    pub id: String,
    pub name: String,
    pub binary: String,
    pub resolved_path: Option<String>,
    pub available: bool,
    pub version: Option<String>,
    pub models: Vec<String>,
    pub description: String,
    pub invocation_hint: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CliPromptRequest {
    pub provider_id: String,
    pub prompt: String,
    pub system_prompt: Option<String>,
    pub model: Option<String>,
    pub custom_command: Option<String>,
    pub timeout_secs: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CliPromptResponse {
    pub ok: bool,
    pub provider_id: String,
    pub output: String,
    pub stderr: String,
    pub duration_ms: u64,
    pub error: Option<String>,
}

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

fn extended_path_env() -> String {
    let dirs = candidate_search_dirs();
    std::env::join_paths(dirs)
        .map(|os| os.to_string_lossy().to_string())
        .unwrap_or_else(|_| std::env::var("PATH").unwrap_or_default())
}

fn resolve_binary(binary: &str) -> Option<PathBuf> {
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

async fn probe_version(bin: &Path, args: &[&str]) -> Option<String> {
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

async fn probe_ollama_models(bin: &Path) -> Vec<String> {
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

async fn probe_provider_models(provider_id: &str, bin: &Path) -> Vec<String> {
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

fn strip_ansi(input: &str) -> String {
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

pub async fn detect_cli_providers() -> Vec<CliProviderInfo> {
    struct Spec {
        id: &'static str,
        name: &'static str,
        binary: &'static str,
        version_args: &'static [&'static str],
        description: &'static str,
        invocation_hint: &'static str,
    }

    let specs = vec![
        Spec {
            id: "agy",
            name: "Antigravity CLI",
            binary: "agy",
            version_args: &["--version"],
            description: "Local Antigravity agent CLI in headless print mode (zero API keys).",
            invocation_hint: "agy --print <prompt> --output-format text --disable-slash-commands",
        },
        Spec {
            id: "codex",
            name: "OpenAI Codex CLI",
            binary: "codex",
            version_args: &["--version"],
            description: "Local Codex CLI via non-interactive `codex exec` in read-only sandbox.",
            invocation_hint: "codex exec --skip-git-repo-check --ephemeral -s read-only -o <file> -",
        },
        Spec {
            id: "claude",
            name: "Claude Code CLI",
            binary: "claude",
            version_args: &["--version"],
            description: "Anthropic Claude Code CLI using your existing local login session.",
            invocation_hint: "claude -p <prompt> --output-format text",
        },
        Spec {
            id: "gemini",
            name: "Gemini CLI",
            binary: "gemini",
            version_args: &["--version"],
            description: "Google Gemini CLI using your authenticated local session.",
            invocation_hint: "gemini -p <prompt>",
        },
        Spec {
            id: "ollama",
            name: "Ollama Local CLI",
            binary: "ollama",
            version_args: &["--version"],
            description: "100% offline local weights via `ollama run <model>`.",
            invocation_hint: "ollama run <model>",
        },
        Spec {
            id: "opencode",
            name: "OpenCode CLI",
            binary: "opencode",
            version_args: &["--version"],
            description: "OpenCode local agent CLI via `opencode run`.",
            invocation_hint: "opencode run <prompt>",
        },
    ];

    let mut tasks = Vec::with_capacity(specs.len());
    for spec in specs {
        tasks.push(tokio::spawn(async move {
            let resolved = resolve_binary(spec.binary);
            if let Some(bin_path) = resolved {
                let (version, models) = tokio::join!(
                    probe_version(&bin_path, spec.version_args),
                    probe_provider_models(spec.id, &bin_path)
                );
                CliProviderInfo {
                    id: spec.id.to_string(),
                    name: spec.name.to_string(),
                    binary: spec.binary.to_string(),
                    resolved_path: Some(bin_path.to_string_lossy().to_string()),
                    available: true,
                    version,
                    models,
                    description: spec.description.to_string(),
                    invocation_hint: spec.invocation_hint.to_string(),
                }
            } else {
                CliProviderInfo {
                    id: spec.id.to_string(),
                    name: spec.name.to_string(),
                    binary: spec.binary.to_string(),
                    resolved_path: None,
                    available: false,
                    version: None,
                    models: Vec::new(),
                    description: spec.description.to_string(),
                    invocation_hint: spec.invocation_hint.to_string(),
                }
            }
        }));
    }

    let mut providers = Vec::with_capacity(tasks.len());
    for handle in tasks {
        if let Ok(info) = handle.await {
            providers.push(info);
        }
    }

    providers
}

pub async fn run_cli_prompt(req: CliPromptRequest) -> CliPromptResponse {
    let started = Instant::now();
    let timeout_secs = req.timeout_secs.unwrap_or(120).clamp(10, 300);

    let full_prompt = match &req.system_prompt {
        Some(sys) if !sys.trim().is_empty() => {
            format!(
                "SYSTEM INSTRUCTIONS:\n{}\n\nUSER TASK:\n{}",
                sys.trim(),
                req.prompt.trim()
            )
        }
        _ => req.prompt.clone(),
    };

    let model = req
        .model
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let path_env = extended_path_env();
    let mut temp_out_file: Option<PathBuf> = None;
    let mut stdin_payload: Option<String> = None;

    let mut cmd = match req.provider_id.as_str() {
        "agy" => {
            let Some(bin) = resolve_binary("agy") else {
                return missing_resp(&req.provider_id, "agy", started);
            };
            let mut c = Command::new(bin);
            c.arg("--print")
                .arg(&full_prompt)
                .arg("--output-format")
                .arg("text")
                .arg("--disable-slash-commands");
            if let Some(m) = &model {
                c.arg("--model").arg(m);
            }
            c
        }
        "codex" => {
            let Some(bin) = resolve_binary("codex") else {
                return missing_resp(&req.provider_id, "codex", started);
            };
            let tmp_path = std::env::temp_dir().join(format!(
                "superlearn-codex-{}.txt",
                uuid::Uuid::new_v4()
            ));
            temp_out_file = Some(tmp_path.clone());
            stdin_payload = Some(full_prompt.clone());

            let mut c = Command::new(bin);
            c.arg("exec")
                .arg("--skip-git-repo-check")
                .arg("--ephemeral")
                .arg("-s")
                .arg("read-only")
                .arg("--color")
                .arg("never")
                .arg("-o")
                .arg(&tmp_path);
            if let Some(m) = &model {
                c.arg("-m").arg(m);
            }
            c.arg("-");
            c
        }
        "claude" => {
            let Some(bin) = resolve_binary("claude") else {
                return missing_resp(&req.provider_id, "claude", started);
            };
            let mut c = Command::new(bin);
            c.arg("-p").arg(&full_prompt).arg("--output-format").arg("text");
            if let Some(m) = &model {
                c.arg("--model").arg(m);
            }
            c
        }
        "gemini" => {
            let Some(bin) = resolve_binary("gemini") else {
                return missing_resp(&req.provider_id, "gemini", started);
            };
            let mut c = Command::new(bin);
            c.arg("-p").arg(&full_prompt);
            if let Some(m) = &model {
                c.arg("-m").arg(m);
            }
            c
        }
        "ollama" => {
            let Some(bin) = resolve_binary("ollama") else {
                return missing_resp(&req.provider_id, "ollama", started);
            };
            let target_model = match model {
                Some(m) => m,
                None => {
                    let available_models = probe_ollama_models(&bin).await;
                    available_models
                        .into_iter()
                        .next()
                        .unwrap_or_else(|| "llama3.2".to_string())
                }
            };
            stdin_payload = Some(full_prompt.clone());
            let mut c = Command::new(bin);
            c.arg("run").arg(target_model);
            c
        }
        "opencode" => {
            let Some(bin) = resolve_binary("opencode") else {
                return missing_resp(&req.provider_id, "opencode", started);
            };
            let mut c = Command::new(bin);
            c.arg("run").arg(&full_prompt);
            c
        }
        "custom" => {
            let template = req.custom_command.as_deref().unwrap_or("").trim();
            let tokens: Vec<&str> = template.split_whitespace().collect();
            if tokens.is_empty() {
                return CliPromptResponse {
                    ok: false,
                    provider_id: req.provider_id,
                    output: String::new(),
                    stderr: String::new(),
                    duration_ms: started.elapsed().as_millis() as u64,
                    error: Some(
                        "Custom CLI command is empty. Example: `my-cli --prompt {prompt}`"
                            .to_string(),
                    ),
                };
            }
            let Some(bin) = resolve_binary(tokens[0]) else {
                return missing_resp(&req.provider_id, tokens[0], started);
            };
            let mut c = Command::new(bin);
            let mut substituted = false;
            for tok in &tokens[1..] {
                if *tok == "{prompt}" {
                    c.arg(&full_prompt);
                    substituted = true;
                } else if tok.contains("{prompt}") {
                    c.arg(tok.replace("{prompt}", &full_prompt));
                    substituted = true;
                } else {
                    c.arg(tok);
                }
            }
            if !substituted {
                stdin_payload = Some(full_prompt.clone());
            }
            c
        }
        other => {
            return CliPromptResponse {
                ok: false,
                provider_id: other.to_string(),
                output: String::new(),
                stderr: String::new(),
                duration_ms: started.elapsed().as_millis() as u64,
                error: Some(format!("Unknown CLI provider: {}", other)),
            };
        }
    };

    cmd.env("PATH", path_env)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(if stdin_payload.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        });

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(err) => {
            cleanup_temp(&temp_out_file);
            return CliPromptResponse {
                ok: false,
                provider_id: req.provider_id,
                output: String::new(),
                stderr: String::new(),
                duration_ms: started.elapsed().as_millis() as u64,
                error: Some(format!("Failed to launch CLI process: {}", err)),
            };
        }
    };

    if let Some(payload) = stdin_payload {
        if let Some(mut stdin) = child.stdin.take() {
            let _ = stdin.write_all(payload.as_bytes()).await;
            let _ = stdin.shutdown().await;
        }
    }

    let waited = tokio::time::timeout(Duration::from_secs(timeout_secs), child.wait_with_output())
        .await;

    match waited {
        Ok(Ok(output)) => {
            let stdout_str = strip_ansi(&String::from_utf8_lossy(&output.stdout))
                .trim()
                .to_string();
            let stderr_str = strip_ansi(&String::from_utf8_lossy(&output.stderr))
                .trim()
                .to_string();

            let file_content = temp_out_file
                .as_ref()
                .and_then(|p| std::fs::read_to_string(p).ok())
                .map(|s| strip_ansi(&s).trim().to_string())
                .filter(|s| !s.is_empty());

            cleanup_temp(&temp_out_file);

            let final_output = file_content.unwrap_or(stdout_str);

            if output.status.success() && !final_output.is_empty() {
                CliPromptResponse {
                    ok: true,
                    provider_id: req.provider_id,
                    output: final_output,
                    stderr: stderr_str,
                    duration_ms: started.elapsed().as_millis() as u64,
                    error: None,
                }
            } else {
                let err_msg = if !stderr_str.is_empty() {
                    stderr_str.clone()
                } else if !final_output.is_empty() {
                    final_output.clone()
                } else {
                    format!(
                        "CLI exited with status {:?}",
                        output.status.code()
                    )
                };
                CliPromptResponse {
                    ok: false,
                    provider_id: req.provider_id,
                    output: final_output,
                    stderr: stderr_str,
                    duration_ms: started.elapsed().as_millis() as u64,
                    error: Some(err_msg),
                }
            }
        }
        Ok(Err(err)) => {
            cleanup_temp(&temp_out_file);
            CliPromptResponse {
                ok: false,
                provider_id: req.provider_id,
                output: String::new(),
                stderr: String::new(),
                duration_ms: started.elapsed().as_millis() as u64,
                error: Some(format!("CLI I/O error: {}", err)),
            }
        }
        Err(_) => {
            cleanup_temp(&temp_out_file);
            CliPromptResponse {
                ok: false,
                provider_id: req.provider_id,
                output: String::new(),
                stderr: String::new(),
                duration_ms: started.elapsed().as_millis() as u64,
                error: Some(format!("CLI timed out after {} seconds", timeout_secs)),
            }
        }
    }
}

fn missing_resp(provider_id: &str, binary: &str, started: Instant) -> CliPromptResponse {
    CliPromptResponse {
        ok: false,
        provider_id: provider_id.to_string(),
        output: String::new(),
        stderr: String::new(),
        duration_ms: started.elapsed().as_millis() as u64,
        error: Some(format!(
            "CLI binary `{}` was not found in PATH or standard user bin directories.",
            binary
        )),
    }
}

fn cleanup_temp(path: &Option<PathBuf>) {
    if let Some(p) = path {
        let _ = std::fs::remove_file(p);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn detects_cli_providers_without_panicking() {
        let providers = detect_cli_providers().await;
        assert!(providers.len() >= 6);
        for p in &providers {
            if p.available {
                println!(
                    "DETECTED CLI: {} ({}) -> {:?} [version={:?}, models={:?}]",
                    p.id, p.binary, p.resolved_path, p.version, p.models
                );
            }
        }
    }
}
