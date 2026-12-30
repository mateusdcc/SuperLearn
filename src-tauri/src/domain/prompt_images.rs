use crate::domain::models::AiPromptImage;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};

impl AiPromptImage {
    pub fn data_parts(&self) -> Result<(&str, &str), String> {
        let (header, data) = self
            .data_url
            .split_once(',')
            .ok_or("Invalid image attachment")?;
        let mime = header
            .strip_prefix("data:")
            .and_then(|value| value.strip_suffix(";base64"))
            .filter(|value| {
                matches!(
                    *value,
                    "image/png" | "image/jpeg" | "image/webp" | "image/gif"
                )
            })
            .ok_or("Unsupported image attachment format")?;
        if data.is_empty() {
            return Err("Empty image attachment".into());
        }
        Ok((mime, data))
    }

    pub fn decode(&self) -> Result<(&str, Vec<u8>), String> {
        let (mime, data) = self.data_parts()?;
        let bytes = STANDARD
            .decode(data)
            .map_err(|_| "Invalid base64 image attachment")?;
        Ok((mime, bytes))
    }
}

pub fn openai_user_content(text: String, images: &[AiPromptImage]) -> Result<Value, String> {
    if images.is_empty() {
        return Ok(json!(text));
    }
    let mut content = vec![json!({ "type": "text", "text": text })];
    for image in images {
        image.data_parts()?;
        content.push(json!({ "type": "text", "text": image.label }));
        content.push(json!({ "type": "image_url", "image_url": { "url": image.data_url } }));
    }
    Ok(json!(content))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_plain_text_and_builds_multimodal_content() {
        assert_eq!(openai_user_content("Hello".into(), &[]).unwrap(), "Hello");
        let image = AiPromptImage {
            label: "Diagram".into(),
            data_url: "data:image/png;base64,AA==".into(),
        };
        let content = openai_user_content("Analyze".into(), &[image]).unwrap();
        assert_eq!(content[0]["text"], "Analyze");
        assert_eq!(content[1]["text"], "Diagram");
        assert_eq!(content[2]["image_url"]["url"], "data:image/png;base64,AA==");
    }
}
