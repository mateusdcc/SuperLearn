pub mod process;
pub mod providers;
mod acp;
mod images;

use crate::domain::models::{CliPromptRequest, CliPromptResponse, CliProviderInfo};
use crate::plugins::cli::process::{extended_path_env, strip_ansi};
use crate::plugins::cli::providers::{
    AgyAdapter, ClaudeAdapter, CliProviderAdapter, CodexAdapter, CustomAdapter, GeminiAdapter,
    OllamaAdapter, OpenCodeAdapter,
};
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::ipc::Channel;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

const MAX_STREAM_OUTPUT_BYTES: usize = 500_000;
const MAX_STDERR_CAPTURE_BYTES: usize = 65_536;

pub struct CliRegistry {
    adapters: Vec<Arc<dyn CliProviderAdapter>>,
}

impl CliRegistry {
    pub fn new() -> Self {
        Self {
            adapters: Vec::new(),
        }
    }

    pub fn register(&mut self, adapter: Arc<dyn CliProviderAdapter>) {
        self.adapters.push(adapter);
    }

    pub fn with_default_providers() -> Self {
        let mut reg = Self::new();
        reg.register(Arc::new(AgyAdapter));
        reg.register(Arc::new(CodexAdapter));
        reg.register(Arc::new(ClaudeAdapter));
        reg.register(Arc::new(GeminiAdapter));
        reg.register(Arc::new(OllamaAdapter));
        reg.register(Arc::new(OpenCodeAdapter));
        reg.register(Arc::new(CustomAdapter));
        reg
    }

    pub async fn detect_providers(&self) -> Vec<CliProviderInfo> {
        let mut tasks = Vec::new();
        for adapter in &self.adapters {
            if !adapter.include_in_detection() {
                continue;
            }
            let adapter = Arc::clone(adapter);
            tasks.push(tokio::spawn(async move { adapter.detect().await }));
        }
        let mut out = Vec::with_capacity(tasks.len());
        for handle in tasks {
            if let Ok(info) = handle.await {
                out.push(info);
            }
        }
        out
    }

    pub async fn run_prompt(&self, req: CliPromptRequest) -> CliPromptResponse {
        let started = Instant::now();
        if !req.images.is_empty() {
            let provider_id = req.provider_id.clone();
            let mut output = String::new();
            let result = self.stream_prompt_with(req, |text| {
                output.push_str(&text);
                Ok(())
            }).await;
            return CliPromptResponse {
                ok: result.is_ok(),
                provider_id,
                output,
                stderr: String::new(),
                duration_ms: started.elapsed().as_millis() as u64,
                error: result.err(),
            };
        }
        let timeout_secs = req.timeout_secs.unwrap_or(120).clamp(10, 300);

        let Some(adapter) = self.adapters.iter().find(|a| a.id() == req.provider_id) else {
            return error_resp(
                req.provider_id,
                started,
                "Unknown CLI provider".to_string(),
            );
        };

        let full_prompt = format_full_prompt(&req);

        let model = req
            .model
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());

        let prepared = match adapter.prepare_command(&req, &full_prompt, model).await {
            Ok(p) => p,
            Err(err) => return error_resp(req.provider_id, started, err),
        };

        let mut cmd = prepared.command;
        let stdin_payload = prepared.stdin_payload;
        let temp_out_file = prepared.temp_out_file;

        cmd.kill_on_drop(true)
            .env("PATH", extended_path_env())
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
                return error_resp(
                    req.provider_id,
                    started,
                    format!("Failed to launch CLI process: {}", err),
                );
            }
        };

        if let Some(payload) = stdin_payload {
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(payload.as_bytes()).await;
                let _ = stdin.shutdown().await;
            }
        }

        let waited =
            tokio::time::timeout(Duration::from_secs(timeout_secs), child.wait_with_output()).await;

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
                        format!("CLI exited with status {:?}", output.status.code())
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
                error_resp(req.provider_id, started, format!("CLI I/O error: {}", err))
            }
            Err(_) => {
                cleanup_temp(&temp_out_file);
                error_resp(
                    req.provider_id,
                    started,
                    format!("CLI timed out after {} seconds", timeout_secs),
                )
            }
        }
    }

    pub async fn stream_prompt(
        &self,
        req: CliPromptRequest,
        on_text: Channel<String>,
    ) -> Result<(), String> {
        self.stream_prompt_with(req, move |chunk| {
            on_text
                .send(chunk)
                .map_err(|_| "The Chat receiver closed".to_string())
        })
        .await
    }

    async fn stream_prompt_with<F>(
        &self,
        req: CliPromptRequest,
        mut emit: F,
    ) -> Result<(), String>
    where
        F: FnMut(String) -> Result<(), String> + Send,
    {
        let timeout_secs = req.timeout_secs.unwrap_or(180).clamp(10, 300);

        let Some(adapter) = self.adapters.iter().find(|a| a.id() == req.provider_id) else {
            return Err("Unknown CLI provider".to_string());
        };

        let full_prompt = format_full_prompt(&req);
        if !req.images.is_empty() {
            if let Some(stream) = adapter.stream_images(&req, &full_prompt, &mut emit) {
                return tokio::time::timeout(Duration::from_secs(timeout_secs), stream).await
                    .map_err(|_| format!("CLI timed out after {} seconds", timeout_secs))?;
            }
        }
        let model = req
            .model
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());

        let prepared = adapter.prepare_command(&req, &full_prompt, model).await?;
        let mut cmd = prepared.command;
        let stdin_payload = prepared.stdin_payload;
        let temp_out_file = prepared.temp_out_file;
        let _image_files = prepared.image_files;
        let claude_json_output = prepared.claude_json_output;

        cmd.kill_on_drop(true)
            .env("PATH", extended_path_env())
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
                return Err(format!("Failed to launch CLI process: {}", err));
            }
        };

        if let Some(payload) = stdin_payload {
            if let Some(mut stdin) = child.stdin.take() {
                tokio::spawn(async move {
                    let _ = stdin.write_all(payload.as_bytes()).await;
                    let _ = stdin.shutdown().await;
                });
            }
        }

        // Adapters like Codex write the clean final response to a temp output file.
        if temp_out_file.is_some() || claude_json_output {
            let waited = tokio::time::timeout(
                Duration::from_secs(timeout_secs),
                child.wait_with_output(),
            )
            .await;

            return match waited {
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

                    let final_output = if claude_json_output {
                        if !output.status.success() && !stderr_str.is_empty() {
                            return Err(stderr_str);
                        }
                        images::claude_result(&stdout_str)?
                    } else {
                        file_content.unwrap_or(stdout_str)
                    };
                    if output.status.success() && !final_output.is_empty() {
                        if final_output.len() > MAX_STREAM_OUTPUT_BYTES {
                            return Err("The Chat response exceeded the output limit".to_string());
                        }
                        emit(final_output)?;
                        Ok(())
                    } else if !stderr_str.is_empty() {
                        Err(stderr_str)
                    } else if !final_output.is_empty() {
                        Err(final_output)
                    } else {
                        Err(format!("CLI exited with status {:?}", output.status.code()))
                    }
                }
                Ok(Err(err)) => {
                    cleanup_temp(&temp_out_file);
                    Err(format!("CLI I/O error: {}", err))
                }
                Err(_) => {
                    cleanup_temp(&temp_out_file);
                    Err(format!("CLI timed out after {} seconds", timeout_secs))
                }
            };
        }

        let mut stdout = child
            .stdout
            .take()
            .ok_or_else(|| "CLI stdout pipe unavailable".to_string())?;
        let stderr_handle = child.stderr.take().map(|mut stderr| {
            tokio::spawn(async move {
                let mut collected = Vec::new();
                let mut chunk = [0u8; 4096];
                loop {
                    match stderr.read(&mut chunk).await {
                        Ok(0) | Err(_) => break,
                        Ok(n) => {
                            let remaining = MAX_STDERR_CAPTURE_BYTES.saturating_sub(collected.len());
                            if remaining > 0 {
                                collected.extend_from_slice(&chunk[..n.min(remaining)]);
                            }
                        }
                    }
                }
                strip_ansi(&String::from_utf8_lossy(&collected))
                    .trim()
                    .to_string()
            })
        });

        let stream_result = tokio::time::timeout(Duration::from_secs(timeout_secs), async {
            let mut read_buf = [0u8; 4096];
            let mut pending_utf8 = Vec::new();
            let mut output_size = 0usize;

            loop {
                let n = stdout
                    .read(&mut read_buf)
                    .await
                    .map_err(|err| format!("CLI I/O error: {}", err))?;
                if n == 0 {
                    break;
                }
                pending_utf8.extend_from_slice(&read_buf[..n]);
                let decoded = drain_valid_utf8(&mut pending_utf8);
                if decoded.is_empty() {
                    continue;
                }
                let cleaned = strip_ansi(&decoded);
                if !cleaned.is_empty() {
                    output_size += cleaned.len();
                    if output_size > MAX_STREAM_OUTPUT_BYTES {
                        return Err("The Chat response exceeded the output limit".to_string());
                    }
                    emit(cleaned)?;
                }
            }

            if !pending_utf8.is_empty() {
                let cleaned = strip_ansi(&String::from_utf8_lossy(&pending_utf8));
                if !cleaned.is_empty() {
                    output_size += cleaned.len();
                    if output_size > MAX_STREAM_OUTPUT_BYTES {
                        return Err("The Chat response exceeded the output limit".to_string());
                    }
                    emit(cleaned)?;
                }
            }

            let status = child
                .wait()
                .await
                .map_err(|err| format!("CLI I/O error: {}", err))?;
            Ok((status, output_size))
        })
        .await;

        if !matches!(&stream_result, Ok(Ok(_))) {
            let _ = child.kill().await;
        }
        let stderr_str = match stderr_handle {
            Some(handle) => handle.await.unwrap_or_default(),
            None => String::new(),
        };

        match stream_result {
            Ok(Ok((status, output_size))) => {
                if status.success() && output_size > 0 {
                    Ok(())
                } else if !stderr_str.is_empty() {
                    Err(stderr_str)
                } else if !status.success() {
                    Err(format!("CLI exited with status {:?}", status.code()))
                } else {
                    Err("The AI provider returned an empty response.".to_string())
                }
            }
            Ok(Err(err)) => {
                let _ = child.kill().await;
                Err(err)
            }
            Err(_) => {
                let _ = child.kill().await;
                Err(format!("CLI timed out after {} seconds", timeout_secs))
            }
        }
    }
}

fn format_full_prompt(req: &CliPromptRequest) -> String {
    match &req.system_prompt {
        Some(sys) if !sys.trim().is_empty() => format!(
            "SYSTEM INSTRUCTIONS:\n{}\n\nUSER TASK:\n{}",
            sys.trim(),
            req.prompt.trim()
        ),
        _ => req.prompt.clone(),
    }
}

fn drain_valid_utf8(buf: &mut Vec<u8>) -> String {
    match std::str::from_utf8(buf) {
        Ok(valid) => {
            let out = valid.to_string();
            buf.clear();
            out
        }
        Err(err) => {
            let valid_up_to = err.valid_up_to();
            let mut out = String::new();
            if valid_up_to > 0 {
                if let Ok(valid) = std::str::from_utf8(&buf[..valid_up_to]) {
                    out.push_str(valid);
                }
            }
            if let Some(error_len) = err.error_len() {
                // Invalid UTF-8 sequence — replace and advance past it
                out.push('\u{FFFD}');
                buf.drain(..valid_up_to + error_len);
            } else {
                // Incomplete multi-byte sequence at end of chunk — keep trailing bytes for next read
                buf.drain(..valid_up_to);
            }
            out
        }
    }
}

fn error_resp(provider_id: String, started: Instant, err: String) -> CliPromptResponse {
    CliPromptResponse {
        ok: false,
        provider_id,
        output: String::new(),
        stderr: String::new(),
        duration_ms: started.elapsed().as_millis() as u64,
        error: Some(err),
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
        let registry = CliRegistry::with_default_providers();
        let providers = registry.detect_providers().await;
        assert!(providers.len() >= 6);
    }

    #[test]
    fn drain_valid_utf8_preserves_split_multibyte_chars() {
        // "Olá" -> 'O', 'l', 0xC3, 0xA1
        let mut buf = vec![b'O', b'l', 0xC3];
        assert_eq!(drain_valid_utf8(&mut buf), "Ol");
        assert_eq!(buf, vec![0xC3]);
        buf.push(0xA1);
        assert_eq!(drain_valid_utf8(&mut buf), "á");
        assert!(buf.is_empty());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn streams_custom_cli_stdout_chunks() {
        let registry = CliRegistry::with_default_providers();
        let mut chunks = Vec::new();
        let res = registry
            .stream_prompt_with(
                CliPromptRequest {
                    provider_id: "custom".to_string(),
                    prompt: "hello from shared cli".to_string(),
                    images: Vec::new(),
                    system_prompt: None,
                    model: None,
                    reasoning_effort: None,
                    custom_command: Some("cat".to_string()),
                    timeout_secs: Some(15),
                },
                |chunk| {
                    chunks.push(chunk);
                    Ok(())
                },
            )
            .await;
        assert!(res.is_ok(), "expected ok, got {:?}", res);
        assert_eq!(chunks.concat(), "hello from shared cli");
    }
}
