use crate::domain::models::AiPromptImage;
use serde_json::{json, Value};
use std::path::PathBuf;

pub struct ImageFiles {
    pub directory: tempfile::TempDir,
    pub paths: Vec<PathBuf>,
}

impl ImageFiles {
    pub async fn prepare(images: &[AiPromptImage]) -> Result<Option<Self>, String> {
        if images.is_empty() {
            return Ok(None);
        }
        let directory = tempfile::Builder::new()
            .prefix("superlearn-images-")
            .tempdir()
            .map_err(|error| format!("Could not prepare image attachments: {error}"))?;
        let mut paths = Vec::with_capacity(images.len());
        for (index, image) in images.iter().enumerate() {
            let (mime, bytes) = image.decode()?;
            let extension = match mime {
                "image/jpeg" => "jpg",
                "image/webp" => "webp",
                "image/gif" => "gif",
                _ => "png",
            };
            let path = directory
                .path()
                .join(format!("image-{}.{extension}", index + 1));
            tokio::fs::write(&path, bytes)
                .await
                .map_err(|error| format!("Could not save image attachment: {error}"))?;
            paths.push(path);
        }
        Ok(Some(Self { directory, paths }))
    }

    pub fn relative_paths(&self) -> impl Iterator<Item = String> + '_ {
        self.paths
            .iter()
            .filter_map(|path| path.file_name()?.to_str().map(|name| format!("./{name}")))
    }
}

pub fn claude_input(prompt: &str, images: &[AiPromptImage]) -> Result<String, String> {
    let mut content = vec![json!({"type": "text", "text": prompt})];
    for image in images {
        let (mime, data) = image.data_parts()?;
        content.push(json!({"type": "text", "text": image.label}));
        content.push(json!({"type": "image", "source": {"type": "base64", "media_type": mime, "data": data}}));
    }
    Ok(json!({
        "type": "user", "message": {"role": "user", "content": content},
        "parent_tool_use_id": null, "session_id": ""
    })
    .to_string()
        + "\n")
}

pub fn claude_result(output: &str) -> Result<String, String> {
    for line in output.lines().rev() {
        let Ok(event) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        if event["type"] != "result" {
            continue;
        }
        if event["is_error"] == true {
            return Err(event["result"]
                .as_str()
                .unwrap_or("Claude rejected the image prompt")
                .to_owned());
        }
        if let Some(result) = event["result"]
            .as_str()
            .filter(|text| !text.trim().is_empty())
        {
            return Ok(result.to_owned());
        }
    }
    Err("Claude returned no answer to the image prompt".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn image() -> AiPromptImage {
        AiPromptImage {
            label: "Figure".into(),
            data_url: "data:image/png;base64,AAEC".into(),
        }
    }

    #[tokio::test]
    async fn creates_temporary_image_files_and_removes_them_on_drop() {
        let files = ImageFiles::prepare(&[image()]).await.unwrap().unwrap();
        let path = files.paths[0].clone();
        assert_eq!(tokio::fs::read(&path).await.unwrap(), vec![0, 1, 2]);
        drop(files);
        assert!(!path.exists());
    }

    #[test]
    fn encodes_claude_images_and_extracts_answer() {
        let input: Value =
            serde_json::from_str(&claude_input("Describe", &[image()]).unwrap()).unwrap();
        assert_eq!(input["message"]["content"][2]["source"]["data"], "AAEC");
        assert_eq!(
            claude_result("{\"type\":\"result\",\"is_error\":false,\"result\":\"Answer\"}")
                .unwrap(),
            "Answer"
        );
    }
}
