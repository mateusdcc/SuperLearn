use crate::plugins::cli::providers::valid_reasoning_effort;
use crate::domain::{models::AiPromptImage, prompt_images::openai_user_content};
use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;
use tauri::ipc::Channel;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EndpointModelRequest {
    endpoint: String,
    api_key_env: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatRequest {
    #[serde(flatten)]
    connection: EndpointModelRequest,
    model: String,
    system: String,
    user: String,
    #[serde(default)]
    images: Vec<AiPromptImage>,
    temperature: f64,
    max_output_tokens: u32,
    reasoning_effort: Option<String>,
}

struct EndpointConnection {
    url: reqwest::Url,
    client: reqwest::Client,
    token: Option<String>,
}

impl EndpointConnection {
    fn new(request: &EndpointModelRequest) -> Result<Self, String> {
        let url = reqwest::Url::parse(&request.endpoint).map_err(|_| "Invalid Chat endpoint")?;
        let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
        if !url.username().is_empty() || url.password().is_some() || url.query().is_some() || url.fragment().is_some()
            || (url.scheme() != "https" && !(local && url.scheme() == "http"))
        {
            return Err("Chat requires an HTTPS or local HTTP endpoint without credentials in the URL".into());
        }

        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(300))
            .redirect(reqwest::redirect::Policy::none())
            .build().map_err(|err| err.to_string())?;
        let name = request.api_key_env.trim();
        let token = if name.is_empty() {
            None
        } else {
            if !name.ends_with("_API_KEY") || !name.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_') {
                return Err("Use an environment variable ending in _API_KEY".into());
            }
            Some(std::env::var(name).map_err(|_| format!("The Chat API key variable {name} is missing"))?)
        };
        Ok(Self { url, client, token })
    }

    fn with_auth(&self, builder: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
        match &self.token {
            Some(token) => builder.bearer_auth(token),
            None => builder,
        }
    }

    async fn models(&self) -> Result<Vec<String>, String> {
        let mut catalog_url = self.url.clone();
        let path = self.url.path().trim_end_matches('/');
        let base = path.strip_suffix("/chat/completions").unwrap_or(path);
        catalog_url.set_path(&format!("{base}/models"));
        let catalog: Value = self.with_auth(self.client.get(catalog_url).timeout(Duration::from_secs(8)))
            .send().await.and_then(|result| result.error_for_status())
            .map_err(|err| format!("Could not load the model catalog: {err}"))?
            .json().await.map_err(|_| "The model catalog could not be read")?;
        let rows = catalog["data"].as_array().ok_or("The endpoint did not return an OpenAI-compatible model catalog")?;
        let mut seen = std::collections::HashSet::new();
        Ok(rows.iter().filter_map(|item| item["id"].as_str())
            .filter(|id| !id.is_empty() && seen.insert(*id)).map(str::to_owned).collect())
    }
}

pub async fn list_models(request: EndpointModelRequest) -> Result<Vec<String>, String> {
    EndpointConnection::new(&request)?.models().await
}

pub async fn stream(request: ChatRequest, on_text: Channel<String>) -> Result<(), String> {
    let endpoint = EndpointConnection::new(&request.connection)?;
    if request.user.len() > 1_000_000 {
        return Err("Reduce the Chat input size".into());
    }

    let model = if request.model.trim().is_empty() {
        let models = endpoint.models().await?;
        models.iter().find(|model| ["gemma", "llama", "qwen", "mistral"].iter().any(|name| model.starts_with(name)))
            .or_else(|| models.first()).ok_or("The Chat endpoint has no models")?.clone()
    } else {
        request.model
    };

    let effort = valid_reasoning_effort(request.reasoning_effort.as_deref());
    let official_openai = endpoint.url.host_str() == Some("api.openai.com");
    let reasoning_model = ["gpt-5", "gpt-6", "o1", "o3", "o4"].iter().any(|prefix| model.starts_with(prefix));
    let user_content = openai_user_content(request.user, &request.images)?;
    let mut body = json!({
        "model": model,
        "messages": [
            { "role": "system", "content": request.system },
            { "role": "user", "content": user_content }
        ],
        "stream": true
    });
    let max_tokens = request.max_output_tokens.clamp(128, 32000);
    if official_openai {
        body["max_completion_tokens"] = json!(max_tokens);
    } else {
        body["max_tokens"] = json!(max_tokens);
    }
    if !(official_openai && reasoning_model) {
        body["temperature"] = json!(request.temperature.clamp(0.0, 2.0));
    }
    if let Some(effort) = effort {
        body["reasoning_effort"] = json!(effort);
    }
    let response = endpoint.with_auth(endpoint.client.post(endpoint.url.clone())).json(&body);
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
