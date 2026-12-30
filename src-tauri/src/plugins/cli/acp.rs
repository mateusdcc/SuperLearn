use crate::domain::models::CliPromptRequest;
use crate::plugins::cli::process::{extended_path_env, resolve_binary};
use crate::plugins::cli::providers::valid_reasoning_effort;
use serde_json::{json, Value};
use std::process::Stdio;
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, ChildStdout, Command},
};

struct AcpSession {
    _child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
    request_id: u64,
}

impl AcpSession {
    fn spawn(mut command: Command) -> Result<Self, String> {
        let mut child = command
            .env("PATH", extended_path_env())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .map_err(|error| format!("Could not start Antigravity ACP: {error}"))?;
        let input = child.stdin.take().ok_or("Antigravity input unavailable")?;
        let output = BufReader::new(
            child
                .stdout
                .take()
                .ok_or("Antigravity output unavailable")?,
        );
        Ok(Self {
            _child: child,
            input,
            output,
            request_id: 0,
        })
    }

    async fn send(&mut self, message: Value) -> Result<(), String> {
        let mut bytes = serde_json::to_vec(&message).map_err(|error| error.to_string())?;
        bytes.push(b'\n');
        self.input
            .write_all(&bytes)
            .await
            .map_err(|error| error.to_string())?;
        self.input.flush().await.map_err(|error| error.to_string())
    }

    async fn request(
        &mut self,
        method: &str,
        params: Value,
        emit: &mut (dyn FnMut(String) -> Result<(), String> + Send),
    ) -> Result<Value, String> {
        self.request_id += 1;
        let id = self.request_id;
        self.send(json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}))
            .await?;
        let mut line = String::new();
        loop {
            line.clear();
            if self
                .output
                .read_line(&mut line)
                .await
                .map_err(|error| error.to_string())?
                == 0
            {
                return Err("Antigravity closed its ACP session. Check that the CLI is installed and signed in.".into());
            }
            let Ok(message) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            match message["method"].as_str() {
                Some("session/update") => {
                    let update = &message["params"]["update"];
                    if method == "session/prompt"
                        && update["sessionUpdate"] == "agent_message_chunk"
                    {
                        if let Some(text) = update["content"]["text"].as_str() {
                            emit(text.to_owned())?;
                        }
                    }
                }
                Some("session/request_permission") if message.get("id").is_some() => {
                    self.send(json!({"jsonrpc": "2.0", "id": message["id"], "result": {
                        "outcome": { "outcome": "cancelled" }
                    }}))
                    .await?;
                }
                Some(_) if message.get("id").is_some() => {
                    self.send(json!({"jsonrpc": "2.0", "id": message["id"], "error": {
                        "code": -32601, "message": "Client method unavailable"
                    }}))
                    .await?;
                }
                None if message["id"].as_u64() == Some(id) => {
                    if let Some(error) = message["error"]["message"].as_str() {
                        return Err(format!("Antigravity: {error}"));
                    }
                    return Ok(message["result"].clone());
                }
                _ => {}
            }
        }
    }
}

fn model_and_effort(req: &CliPromptRequest, session: &Value) -> (Option<String>, Option<String>) {
    let model = req
        .model
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let mut effort = valid_reasoning_effort(req.reasoning_effort.as_deref()).map(str::to_owned);
    let model = model.map(|value| {
        let exact = session["configOptions"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|option| option["id"] == "model")
            .and_then(|option| option["options"].as_array())
            .into_iter()
            .flatten()
            .any(|option| option["value"] == value);
        if !exact {
            if let Some((base, suffix)) = value.rsplit_once('-') {
                if matches!(suffix, "none" | "low" | "medium" | "high" | "xhigh" | "max") {
                    if effort.is_none() {
                        effort = Some(suffix.to_owned());
                    }
                    return base.to_owned();
                }
            }
        }
        value.to_owned()
    });
    (model, effort)
}

fn prompt_content(req: &CliPromptRequest, full_prompt: &str) -> Result<Vec<Value>, String> {
    let mut content = vec![json!({ "type": "text", "text": full_prompt })];
    for image in &req.images {
        let (mime, data) = image.data_parts()?;
        content.push(json!({ "type": "text", "text": image.label }));
        content.push(json!({ "type": "image", "mimeType": mime, "data": data }));
    }
    Ok(content)
}

pub async fn stream_images(
    req: &CliPromptRequest,
    full_prompt: &str,
    emit: &mut (dyn FnMut(String) -> Result<(), String> + Send),
) -> Result<(), String> {
    let bin = resolve_binary("agy").ok_or("Antigravity CLI was not found")?;
    let directory = tempfile::Builder::new()
        .prefix("superlearn-acp-")
        .tempdir()
        .map_err(|error| error.to_string())?;
    let mut command = Command::new(bin);
    command.arg("acp").current_dir(directory.path());
    let mut client = AcpSession::spawn(command)?;
    let init = client
        .request(
            "initialize",
            json!({
                "protocolVersion": 1, "clientCapabilities": {},
                "clientInfo": { "name": "superlearn", "version": env!("CARGO_PKG_VERSION") }
            }),
            &mut |_| Ok(()),
        )
        .await?;
    if init["agentCapabilities"]["promptCapabilities"]["image"] != true {
        return Err("The installed Antigravity CLI does not support ACP image input. Update the CLI or select a vision-capable provider.".into());
    }
    let session = client
        .request(
            "session/new",
            json!({
                "cwd": directory.path(), "mcpServers": []
            }),
            &mut |_| Ok(()),
        )
        .await?;
    let session_id = session["sessionId"]
        .as_str()
        .ok_or("Antigravity did not create a session")?;
    let (model, effort) = model_and_effort(req, &session);
    for (config_id, value) in [("model", model), ("thought_level", effort)] {
        if let Some(value) = value {
            client
                .request(
                    "session/set_config_option",
                    json!({
                        "sessionId": session_id, "configId": config_id, "value": value
                    }),
                    &mut |_| Ok(()),
                )
                .await?;
        }
    }
    let mut size = 0;
    client
        .request(
            "session/prompt",
            json!({
                "sessionId": session_id, "prompt": prompt_content(req, full_prompt)?
            }),
            &mut |text| {
                size += text.len();
                if size > super::MAX_STREAM_OUTPUT_BYTES {
                    return Err("The Chat response exceeded the output limit".into());
                }
                emit(text)
            },
        )
        .await?;
    if size == 0 {
        return Err("Antigravity did not return an answer to the image prompt.".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_native_image_blocks_and_extracts_legacy_effort_suffix() {
        let request: CliPromptRequest = serde_json::from_value(json!({
            "provider_id": "agy", "prompt": "Describe", "model": "gemini-neon-high",
            "images": [{"label": "Image 1", "dataUrl": "data:image/png;base64,AA=="}]
        }))
        .unwrap();
        let session =
            json!({"configOptions": [{"id": "model", "options": [{"value": "gemini-neon"}]}]});
        assert_eq!(
            model_and_effort(&request, &session),
            (Some("gemini-neon".into()), Some("high".into()))
        );
        let prompt = prompt_content(&request, "Describe").unwrap();
        assert_eq!(
            prompt[2],
            json!({"type": "image", "mimeType": "image/png", "data": "AA=="})
        );
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn streams_image_prompt_and_handles_agent_updates() {
        let mut command = Command::new("/bin/sh");
        command.arg("-c").arg(r#"
            IFS= read -r request
            case "$request" in
                *'"data":"AA=="'*'"mimeType":"image/png"'*'"type":"image"'*) ;;
                *) exit 1 ;;
            esac
            printf '%s\n' '{"jsonrpc":"2.0","method":"session/update","params":{"update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Visual answer"}}}}'
            printf '%s\n' '{"jsonrpc":"2.0","id":"permission","method":"session/request_permission","params":{}}'
            IFS= read -r response
            case "$response" in *'"outcome":"cancelled"'*) ;; *) exit 2 ;; esac
            printf '%s\n' '{"jsonrpc":"2.0","id":1,"result":{"stopReason":"end_turn"}}'
        "#);
        let mut client = AcpSession::spawn(command).unwrap();
        let mut output = String::new();
        let result = tokio::time::timeout(
            std::time::Duration::from_secs(5),
            client.request(
                "session/prompt",
                json!({
                    "sessionId": "test", "prompt": [{
                        "type": "image", "mimeType": "image/png", "data": "AA=="
                    }]
                }),
                &mut |text| {
                    output.push_str(&text);
                    Ok(())
                },
            ),
        )
        .await
        .unwrap()
        .unwrap();
        assert_eq!(result["stopReason"], "end_turn");
        assert_eq!(output, "Visual answer");
    }
}
