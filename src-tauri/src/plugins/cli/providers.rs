use crate::domain::models::{CliPromptRequest, CliProviderInfo};
use crate::kernel::BoxFuture;
use crate::plugins::cli::process::{
    probe_ollama_models, probe_provider_models, probe_version, resolve_binary,
};
use std::path::PathBuf;
use tokio::process::Command;

pub struct PreparedCliCommand {
    pub command: Command,
    pub stdin_payload: Option<String>,
    pub temp_out_file: Option<PathBuf>,
}

pub trait CliProviderAdapter: Send + Sync {
    fn id(&self) -> &'static str;
    fn name(&self) -> &'static str;
    fn binary(&self) -> &'static str;
    fn description(&self) -> &'static str;
    fn invocation_hint(&self) -> &'static str;
    fn version_args(&self) -> &'static [&'static str] {
        &["--version"]
    }
    fn include_in_detection(&self) -> bool {
        true
    }

    fn detect(&self) -> BoxFuture<'_, CliProviderInfo> {
        Box::pin(async move {
            let resolved = resolve_binary(self.binary());
            if let Some(bin_path) = resolved {
                let (version, models) = tokio::join!(
                    probe_version(&bin_path, self.version_args()),
                    probe_provider_models(self.id(), &bin_path)
                );
                CliProviderInfo {
                    id: self.id().to_string(),
                    name: self.name().to_string(),
                    binary: self.binary().to_string(),
                    resolved_path: Some(bin_path.to_string_lossy().to_string()),
                    available: true,
                    version,
                    models,
                    description: self.description().to_string(),
                    invocation_hint: self.invocation_hint().to_string(),
                }
            } else {
                CliProviderInfo {
                    id: self.id().to_string(),
                    name: self.name().to_string(),
                    binary: self.binary().to_string(),
                    resolved_path: None,
                    available: false,
                    version: None,
                    models: Vec::new(),
                    description: self.description().to_string(),
                    invocation_hint: self.invocation_hint().to_string(),
                }
            }
        })
    }

    fn prepare_command<'a>(
        &'a self,
        req: &'a CliPromptRequest,
        full_prompt: &'a str,
        model: Option<&'a str>,
    ) -> BoxFuture<'a, Result<PreparedCliCommand, String>>;
}

fn missing_binary_err(binary: &str) -> String {
    format!(
        "CLI binary `{}` was not found in PATH or standard user bin directories.",
        binary
    )
}

pub struct AgyAdapter;
impl CliProviderAdapter for AgyAdapter {
    fn id(&self) -> &'static str { "agy" }
    fn name(&self) -> &'static str { "Antigravity CLI" }
    fn binary(&self) -> &'static str { "agy" }
    fn description(&self) -> &'static str {
        "Local Antigravity agent CLI in headless print mode (zero API keys)."
    }
    fn invocation_hint(&self) -> &'static str {
        "agy --print <prompt> --output-format text --disable-slash-commands"
    }
    fn prepare_command<'a>(
        &'a self,
        _req: &'a CliPromptRequest,
        full_prompt: &'a str,
        model: Option<&'a str>,
    ) -> BoxFuture<'a, Result<PreparedCliCommand, String>> {
        Box::pin(async move {
            let bin = resolve_binary("agy").ok_or_else(|| missing_binary_err("agy"))?;
            let mut c = Command::new(bin);
            c.arg("--print")
                .arg(full_prompt)
                .arg("--output-format")
                .arg("text")
                .arg("--disable-slash-commands");
            if let Some(m) = model {
                c.arg("--model").arg(m);
            }
            Ok(PreparedCliCommand { command: c, stdin_payload: None, temp_out_file: None })
        })
    }
}

pub struct CodexAdapter;
impl CliProviderAdapter for CodexAdapter {
    fn id(&self) -> &'static str { "codex" }
    fn name(&self) -> &'static str { "OpenAI Codex CLI" }
    fn binary(&self) -> &'static str { "codex" }
    fn description(&self) -> &'static str {
        "Local Codex CLI via non-interactive `codex exec` in read-only sandbox."
    }
    fn invocation_hint(&self) -> &'static str {
        "codex exec --skip-git-repo-check --ephemeral -s read-only -o <file> -"
    }
    fn prepare_command<'a>(
        &'a self,
        _req: &'a CliPromptRequest,
        full_prompt: &'a str,
        model: Option<&'a str>,
    ) -> BoxFuture<'a, Result<PreparedCliCommand, String>> {
        Box::pin(async move {
            let bin = resolve_binary("codex").ok_or_else(|| missing_binary_err("codex"))?;
            let tmp_path = std::env::temp_dir().join(format!(
                "superlearn-codex-{}.txt",
                uuid::Uuid::new_v4()
            ));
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
            if let Some(m) = model {
                c.arg("-m").arg(m);
            }
            c.arg("-");
            Ok(PreparedCliCommand {
                command: c,
                stdin_payload: Some(full_prompt.to_string()),
                temp_out_file: Some(tmp_path),
            })
        })
    }
}

pub struct ClaudeAdapter;
impl CliProviderAdapter for ClaudeAdapter {
    fn id(&self) -> &'static str { "claude" }
    fn name(&self) -> &'static str { "Claude Code CLI" }
    fn binary(&self) -> &'static str { "claude" }
    fn description(&self) -> &'static str {
        "Anthropic Claude Code CLI using your existing local login session."
    }
    fn invocation_hint(&self) -> &'static str {
        "claude -p <prompt> --output-format text"
    }
    fn prepare_command<'a>(
        &'a self,
        _req: &'a CliPromptRequest,
        full_prompt: &'a str,
        model: Option<&'a str>,
    ) -> BoxFuture<'a, Result<PreparedCliCommand, String>> {
        Box::pin(async move {
            let bin = resolve_binary("claude").ok_or_else(|| missing_binary_err("claude"))?;
            let mut c = Command::new(bin);
            c.arg("-p").arg(full_prompt).arg("--output-format").arg("text");
            if let Some(m) = model {
                c.arg("--model").arg(m);
            }
            Ok(PreparedCliCommand { command: c, stdin_payload: None, temp_out_file: None })
        })
    }
}

pub struct GeminiAdapter;
impl CliProviderAdapter for GeminiAdapter {
    fn id(&self) -> &'static str { "gemini" }
    fn name(&self) -> &'static str { "Gemini CLI" }
    fn binary(&self) -> &'static str { "gemini" }
    fn description(&self) -> &'static str {
        "Google Gemini CLI using your authenticated local session."
    }
    fn invocation_hint(&self) -> &'static str { "gemini -p <prompt>" }
    fn prepare_command<'a>(
        &'a self,
        _req: &'a CliPromptRequest,
        full_prompt: &'a str,
        model: Option<&'a str>,
    ) -> BoxFuture<'a, Result<PreparedCliCommand, String>> {
        Box::pin(async move {
            let bin = resolve_binary("gemini").ok_or_else(|| missing_binary_err("gemini"))?;
            let mut c = Command::new(bin);
            c.arg("-p").arg(full_prompt);
            if let Some(m) = model {
                c.arg("-m").arg(m);
            }
            Ok(PreparedCliCommand { command: c, stdin_payload: None, temp_out_file: None })
        })
    }
}

pub struct OllamaAdapter;
impl CliProviderAdapter for OllamaAdapter {
    fn id(&self) -> &'static str { "ollama" }
    fn name(&self) -> &'static str { "Ollama Local CLI" }
    fn binary(&self) -> &'static str { "ollama" }
    fn description(&self) -> &'static str {
        "100% offline local weights via `ollama run <model>`."
    }
    fn invocation_hint(&self) -> &'static str { "ollama run <model>" }
    fn prepare_command<'a>(
        &'a self,
        _req: &'a CliPromptRequest,
        full_prompt: &'a str,
        model: Option<&'a str>,
    ) -> BoxFuture<'a, Result<PreparedCliCommand, String>> {
        Box::pin(async move {
            let bin = resolve_binary("ollama").ok_or_else(|| missing_binary_err("ollama"))?;
            let target_model = match model {
                Some(m) => m.to_string(),
                None => probe_ollama_models(&bin)
                    .await
                    .into_iter()
                    .next()
                    .unwrap_or_else(|| "llama3.2".to_string()),
            };
            let mut c = Command::new(bin);
            c.arg("run").arg(target_model);
            Ok(PreparedCliCommand {
                command: c,
                stdin_payload: Some(full_prompt.to_string()),
                temp_out_file: None,
            })
        })
    }
}

pub struct OpenCodeAdapter;
impl CliProviderAdapter for OpenCodeAdapter {
    fn id(&self) -> &'static str { "opencode" }
    fn name(&self) -> &'static str { "OpenCode CLI" }
    fn binary(&self) -> &'static str { "opencode" }
    fn description(&self) -> &'static str { "OpenCode local agent CLI via `opencode run`." }
    fn invocation_hint(&self) -> &'static str { "opencode run <prompt>" }
    fn prepare_command<'a>(
        &'a self,
        _req: &'a CliPromptRequest,
        full_prompt: &'a str,
        _model: Option<&'a str>,
    ) -> BoxFuture<'a, Result<PreparedCliCommand, String>> {
        Box::pin(async move {
            let bin = resolve_binary("opencode").ok_or_else(|| missing_binary_err("opencode"))?;
            let mut c = Command::new(bin);
            c.arg("run").arg(full_prompt);
            Ok(PreparedCliCommand { command: c, stdin_payload: None, temp_out_file: None })
        })
    }
}

pub struct CustomAdapter;
impl CliProviderAdapter for CustomAdapter {
    fn id(&self) -> &'static str { "custom" }
    fn name(&self) -> &'static str { "Custom CLI Command" }
    fn binary(&self) -> &'static str { "" }
    fn description(&self) -> &'static str { "Custom user-defined CLI prompt template." }
    fn invocation_hint(&self) -> &'static str { "my-cli --prompt {prompt}" }
    fn include_in_detection(&self) -> bool { false }

    fn prepare_command<'a>(
        &'a self,
        req: &'a CliPromptRequest,
        full_prompt: &'a str,
        _model: Option<&'a str>,
    ) -> BoxFuture<'a, Result<PreparedCliCommand, String>> {
        Box::pin(async move {
            let template = req.custom_command.as_deref().unwrap_or("").trim();
            let tokens: Vec<&str> = template.split_whitespace().collect();
            if tokens.is_empty() {
                return Err(
                    "Custom CLI command is empty. Example: `my-cli --prompt {prompt}`".to_string(),
                );
            }
            let bin = resolve_binary(tokens[0]).ok_or_else(|| missing_binary_err(tokens[0]))?;
            let mut c = Command::new(bin);
            let mut substituted = false;
            for tok in &tokens[1..] {
                if *tok == "{prompt}" {
                    c.arg(full_prompt);
                    substituted = true;
                } else if tok.contains("{prompt}") {
                    c.arg(tok.replace("{prompt}", full_prompt));
                    substituted = true;
                } else {
                    c.arg(tok);
                }
            }
            Ok(PreparedCliCommand {
                command: c,
                stdin_payload: if substituted {
                    None
                } else {
                    Some(full_prompt.to_string())
                },
                temp_out_file: None,
            })
        })
    }
}
