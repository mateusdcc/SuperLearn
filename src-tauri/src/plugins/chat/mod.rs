use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;
use tauri::ipc::Channel;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatRequest {
    endpoint: String,
    model: String,
    system: String,
    user: String,
    api_key_env: String,
    temperature: f64,
    max_output_tokens: u32,
}

pub async fn stream(request: ChatRequest, on_text: Channel<String>) -> Result<(), String> {
    let url = reqwest::Url::parse(&request.endpoint).map_err(|_| "Invalid Chat endpoint")?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !url.username().is_empty() || url.password().is_some()
        || (url.scheme() != "https" && !(local && url.scheme() == "http"))
    {
        return Err("Chat requires an HTTPS or local HTTP endpoint".into());
    }
    if request.user.len() > 1_000_000 {
        return Err("Reduce the Chat input size".into());
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(300))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|err| err.to_string())?;
    let token = if request.api_key_env.trim().is_empty() {
        None
    } else {
        let name = request.api_key_env.trim();
        if !name.ends_with("_API_KEY") || !name.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_') {
            return Err("Use an environment variable ending in _API_KEY".into());
        }
        Some(std::env::var(name).map_err(|_| format!("The Chat API key variable {name} is missing"))?)
    };
    let with_auth = |builder: reqwest::RequestBuilder| match &token {
        Some(token) => builder.bearer_auth(token),
        None => builder,
    };
    let model = if request.model.trim().is_empty() {
        let mut catalog_url = url.clone();
        let base = url.path().strip_suffix("/chat/completions").unwrap_or(url.path());
        catalog_url.set_path(&format!("{base}/models"));
        let catalog: Value = with_auth(client.get(catalog_url).timeout(Duration::from_secs(6)))
            .send().await.and_then(|result| result.error_for_status())
            .map_err(|_| "Set a Chat model or use an endpoint with model discovery")?
            .json().await.map_err(|_| "The Chat model catalog could not be read")?;
        let models: Vec<_> = catalog.get("data").and_then(Value::as_array).into_iter().flatten()
            .filter_map(|item| item.get("id").and_then(Value::as_str)).collect();
        models.iter().find(|model| ["gemma", "llama", "qwen", "mistral"].iter().any(|name| model.starts_with(name)))
            .or_else(|| models.first()).ok_or("The Chat endpoint has no models")?.to_string()
    } else {
        request.model
    };
    let response = with_auth(client.post(url)).json(&json!({
        "model": model,
        "messages": [
            { "role": "system", "content": request.system },
            { "role": "user", "content": request.user }
        ],
        "temperature": request.temperature.clamp(0.0, 2.0),
        "max_tokens": request.max_output_tokens.clamp(128, 32000),
        "stream": true
    }));
    let mut response = response.send().await.map_err(|err| {
        if err.is_timeout() { "The Chat model timed out".to_string() }
        else { "Could not connect to the Chat model endpoint".to_string() }
    })?;
    if !response.status().is_success() {
        return Err(format!("The Chat model returned HTTP {}", response.status().as_u16()));
    }

    let mut buffer = Vec::new();
    let mut output_size = 0;
    while let Some(chunk) = response.chunk().await.map_err(|_| "The Chat stream was interrupted")? {
        buffer.extend_from_slice(&chunk);
        if buffer.len() > 1_000_000 {
            return Err("The model returned an invalid Chat stream".into());
        }
        let mut consumed = 0;
        for (offset, byte) in buffer.iter().enumerate() {
            if *byte != b'\n' {
                continue;
            }
            let line = String::from_utf8_lossy(&buffer[consumed..offset]);
            consumed = offset + 1;
            if send_event(line.trim(), &on_text, &mut output_size)? {
                return Ok(());
            }
        }
        buffer.drain(..consumed);
    }
    if !buffer.is_empty() {
        send_event(String::from_utf8_lossy(&buffer).trim(), &on_text, &mut output_size)?;
    }
    Ok(())
}

fn send_event(line: &str, channel: &Channel<String>, output_size: &mut usize) -> Result<bool, String> {
    let Some(data) = line.strip_prefix("data:").map(str::trim) else { return Ok(false) };
    if data == "[DONE]" { return Ok(true); }
    let Ok(event) = serde_json::from_str::<Value>(data) else { return Ok(false) };
    if event.get("error").is_some() {
        return Err("The Chat model reported a generation error".into());
    }
    if let Some(text) = event.pointer("/choices/0/delta/content").and_then(Value::as_str) {
        *output_size += text.len();
        if *output_size > 500_000 {
            return Err("The Chat response exceeded the output limit".into());
        }
        channel.send(text.to_string()).map_err(|_| "The Chat receiver closed")?;
    }
    Ok(false)
}
