use crate::{kernel::KernelState, plugins::discord::DiscordPresenceRequest};

#[tauri::command]
pub async fn set_discord_presence(
    state: tauri::State<'_, KernelState>,
    request: Option<DiscordPresenceRequest>,
) -> Result<(), String> {
    state.discord.update(request).await
}
