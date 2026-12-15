use crate::plugins::chat::{self, ChatRequest};

#[tauri::command]
pub async fn stream_chat(
    request: ChatRequest,
    on_text: tauri::ipc::Channel<String>,
) -> Result<(), String> {
    chat::stream(request, on_text).await
}
