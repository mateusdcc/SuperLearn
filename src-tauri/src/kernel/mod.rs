pub mod http;

use crate::plugins::cli::CliRegistry;
use crate::plugins::discord::DiscordPresence;
use crate::plugins::research::ResearchRegistry;
use std::future::Future;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::{Arc, Mutex};

pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// Active vault path tracked in kernel state for `slvault://` asset serving.
pub struct ActiveVaultState(pub Mutex<Option<PathBuf>>);

/// Central Microkernel state injected into Tauri commands via `tauri::State<KernelState>`.
pub struct KernelState {
    pub research: Arc<ResearchRegistry>,
    pub cli: Arc<CliRegistry>,
    pub discord: DiscordPresence,
}

impl KernelState {
    pub fn bootstrap() -> Self {
        Self {
            research: Arc::new(ResearchRegistry::with_default_providers()),
            cli: Arc::new(CliRegistry::with_default_providers()),
            discord: DiscordPresence::default(),
        }
    }
}
