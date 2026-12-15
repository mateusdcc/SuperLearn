use crate::domain::models::{CliPromptRequest, CliPromptResponse, CliProviderInfo};
use crate::kernel::KernelState;
use tauri::ipc::Channel;
use tauri::State;

#[tauri::command]
pub async fn detect_cli_providers(kernel: State<'_, KernelState>) -> Result<Vec<CliProviderInfo>, String> {
    Ok(kernel.cli.detect_providers().await)
}

#[tauri::command]
pub async fn run_cli_prompt(
    kernel: State<'_, KernelState>,
    request: CliPromptRequest,
) -> Result<CliPromptResponse, String> {
    Ok(kernel.cli.run_prompt(request).await)
}

#[tauri::command]
pub async fn stream_cli_prompt(
    kernel: State<'_, KernelState>,
    request: CliPromptRequest,
    on_text: Channel<String>,
) -> Result<(), String> {
    kernel.cli.stream_prompt(request, on_text).await
}
