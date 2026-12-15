use serde::Deserialize;
use tauri::{ipc::Response, WebviewWindow};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CropRegion {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    viewport_width: f64,
    viewport_height: f64,
}

#[cfg(target_os = "macos")]
pub fn install_frame_scroll(window: &WebviewWindow) -> tauri::Result<()> {
    use objc2::MainThreadMarker;
    use objc2_foundation::NSString;
    use objc2_web_kit::{WKUserScript, WKUserScriptInjectionTime, WKWebView};

    window.with_webview(|webview| {
        let Some(mtm) = MainThreadMarker::new() else { return };
        unsafe {
            let view: &WKWebView = &*webview.inner().cast();
            let script = WKUserScript::initWithSource_injectionTime_forMainFrameOnly(
                mtm.alloc(),
                &NSString::from_str(include_str!("../../../../src/lib/live-frame-stack-scroll.js")),
                WKUserScriptInjectionTime::AtDocumentEnd,
                false,
            );
            view.configuration().userContentController().addUserScript(&script);
        }
    })
}

#[cfg(target_os = "macos")]
pub async fn capture(window: WebviewWindow, region: CropRegion) -> Result<Response, String> {
    use block2::RcBlock;
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
    use objc2_foundation::{NSDictionary, NSError, NSPoint, NSRect, NSSize};
    use objc2_web_kit::{WKSnapshotConfiguration, WKWebView};
    use std::cell::Cell;

    if [region.x, region.y, region.width, region.height, region.viewport_width, region.viewport_height]
        .iter().any(|value| !value.is_finite())
        || region.x < 0.0 || region.y < 0.0 || region.width < 2.0 || region.height < 2.0
        || region.x + region.width > region.viewport_width + 1.0
        || region.y + region.height > region.viewport_height + 1.0
    {
        return Err("Select a crop inside the visible web frame".into());
    }

    let (sender, receiver) = tokio::sync::oneshot::channel();
    window.with_webview(move |webview| {
        let Some(mtm) = MainThreadMarker::new() else { return };
        unsafe {
            let view: &WKWebView = &*webview.inner().cast();
            let bounds = view.bounds();
            let sx = bounds.size.width / region.viewport_width;
            let sy = bounds.size.height / region.viewport_height;
            let crop_y = if view.isFlipped() {
                region.y * sy
            } else {
                bounds.size.height - (region.y + region.height) * sy
            };
            let width = (region.width * sx).min(bounds.size.width - region.x * sx);
            let height = (region.height * sy).min(bounds.size.height - crop_y);
            let config = WKSnapshotConfiguration::new(mtm);
            config.setRect(NSRect::new(
                NSPoint::new(bounds.origin.x + region.x * sx, bounds.origin.y + crop_y),
                NSSize::new(width, height),
            ));

            let sender = Cell::new(Some(sender));
            let callback = RcBlock::new(move |image: *mut NSImage, _error: *mut NSError| {
                let bytes = image.as_ref().and_then(|image| {
                    let tiff = image.TIFFRepresentation()?;
                    let bitmap = NSBitmapImageRep::imageRepWithData(&tiff)?;
                    bitmap.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new())
                }).map(|data| data.to_vec()).ok_or_else(|| "The webview could not capture that region".to_string());
                if let Some(sender) = sender.take() {
                    let _ = sender.send(bytes);
                }
            });
            view.takeSnapshotWithConfiguration_completionHandler(Some(&config), &callback);
        }
    }).map_err(|err| err.to_string())?;
    let bytes = tokio::time::timeout(std::time::Duration::from_secs(15), receiver).await
        .map_err(|_| "The webview crop timed out".to_string())?
        .map_err(|_| "The webview closed before the crop finished".to_string())??;
    Ok(Response::new(bytes))
}

#[cfg(not(target_os = "macos"))]
pub async fn capture(_window: WebviewWindow, _region: CropRegion) -> Result<Response, String> {
    Err("Use browser tab sharing to crop a web frame on this platform".into())
}
