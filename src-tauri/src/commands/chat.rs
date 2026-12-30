use crate::plugins::chat::{self, ChatRequest, EndpointModelRequest};

#[tauri::command]
pub async fn stream_chat(
    request: ChatRequest,
    on_text: tauri::ipc::Channel<String>,
) -> Result<(), String> {
    chat::stream(request, on_text).await
}


#[tauri::command]
pub async fn list_ai_endpoint_models(request: EndpointModelRequest) -> Result<Vec<String>, String> {
    chat::list_models(request).await
}
