use crate::plugins::web_capture::{self, CropRegion};

#[tauri::command]
pub async fn capture_web_region(
    window: tauri::WebviewWindow,
    region: CropRegion,
) -> Result<tauri::ipc::Response, String> {
    web_capture::capture(window, region).await
}
