pub mod assets;
pub mod os_dialogs;
pub mod registry;
pub mod sync;

pub use assets::{read_vault_asset_bytes, read_vault_pdf_range, save_vault_image};
pub use os_dialogs::{pick_directory_dialog, reveal_in_finder};
pub use registry::{
    create_vault, ensure_default_vault, get_default_vaults_dir, list_vaults, open_vault,
    remove_vault_from_list,
};
pub use sync::{
    export_dossier_markdown, load_workspace_state, save_workspace_state, sync_vault_to_disk,
};
