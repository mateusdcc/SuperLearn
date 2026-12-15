use reqwest::Client;
use std::time::Duration;

pub fn http_client() -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("SuperLearn-ResearchBrowser/0.2 (Desktop Spatial Research Workbench)")
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {}", e))
}

pub fn extract_domain(url: &str) -> String {
    url.split("://")
        .nth(1)
        .unwrap_or(url)
        .split('/')
        .next()
        .unwrap_or("web")
        .trim_start_matches("www.")
        .to_string()
}

pub fn extract_origin(url: &str) -> String {
    if let Some(idx) = url.find("://") {
        let rest = &url[idx + 3..];
        let host = rest.split('/').next().unwrap_or("");
        format!("{}://{}", &url[..idx], host)
    } else {
        String::new()
    }
}

pub fn resolve_href(href: &str, base_url: &str) -> Option<String> {
    let trimmed = href.trim();
    if trimmed.is_empty()
        || trimmed.starts_with('#')
        || trimmed.starts_with("javascript:")
        || trimmed.starts_with("mailto:")
    {
        return None;
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return Some(trimmed.to_string());
    }
    if trimmed.starts_with("//") {
        return Some(format!("https:{}", trimmed));
    }
    let origin = extract_origin(base_url);
    if origin.is_empty() {
        return None;
    }
    if trimmed.starts_with('/') {
        Some(format!("{}{}", origin, trimmed))
    } else {
        Some(format!("{}/{}", origin, trimmed))
    }
}
