use crate::domain::models::SearchResultItem;
use crate::kernel::http::extract_domain;
use crate::kernel::BoxFuture;
use crate::plugins::research::{SearchContext, SearchProvider};
use reqwest::Client;
use serde_json::Value;

pub fn normalize_searxng_base(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return None;
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        Some(trimmed.to_string())
    } else {
        None
    }
}

pub fn parse_searxng_results(json: &Value, max_results: usize) -> Vec<SearchResultItem> {
    let Some(results) = json.get("results").and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for (idx, item) in results.iter().take(max_results.clamp(2, 24)).enumerate() {
        let Some(title) = item
            .get("title")
            .and_then(|v| v.as_str())
            .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
            .filter(|s| !s.is_empty())
        else {
            continue;
        };
        let Some(url) = item
            .get("url")
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
            .filter(|s| s.starts_with("http://") || s.starts_with("https://"))
        else {
            continue;
        };
        let snippet = item
            .get("content")
            .and_then(|v| v.as_str())
            .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
            .unwrap_or_default();
        let published = item
            .get("publishedDate")
            .and_then(|v| v.as_str())
            .map(|s| s.chars().take(10).collect::<String>())
            .filter(|s| !s.is_empty());
        let engine = item
            .get("engine")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let is_pdf = url.to_ascii_lowercase().ends_with(".pdf");

        out.push(SearchResultItem {
            id: format!("searxng-{}", idx),
            title,
            domain: extract_domain(&url),
            pdf_url: if is_pdf { Some(url.clone()) } else { None },
            url,
            snippet,
            source_kind: "web".to_string(),
            authors: None,
            published,
            citation_count: None,
            doi: None,
            venue: engine.map(|e| format!("SearXNG · {}", e)),
            open_access: is_pdf,
            tldr: None,
            openalex_id: None,
        });
    }
    out
}

pub async fn search_searxng(
    client: &Client,
    base_url: &str,
    query: &str,
    max_results: usize,
) -> Vec<SearchResultItem> {
    let Some(base) = normalize_searxng_base(base_url) else {
        return Vec::new();
    };
    let encoded = urlencoding::encode(query);
    let url = format!("{}/search?q={}&format=json", base, encoded);

    let resp = match client
        .get(&url)
        .header("Accept", "application/json")
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r,
        _ => return Vec::new(),
    };

    let json: Value = match resp.json().await {
        Ok(v) => v,
        Err(_) => return Vec::new(),
    };

    parse_searxng_results(&json, max_results)
}

pub struct SearXngProvider;

impl SearchProvider for SearXngProvider {
    fn id(&self) -> &'static str {
        "web"
    }

    fn search<'a>(
        &'a self,
        client: &'a Client,
        ctx: &'a SearchContext,
    ) -> BoxFuture<'a, Vec<SearchResultItem>> {
        Box::pin(async move {
            let Some(ref base_url) = ctx.searxng_url else {
                return Vec::new();
            };
            search_searxng(client, base_url, &ctx.query, ctx.max_results).await
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn normalizes_searxng_base_url() {
        assert_eq!(
            normalize_searxng_base(" http://localhost:8888/ ").as_deref(),
            Some("http://localhost:8888")
        );
        assert_eq!(normalize_searxng_base("not-a-url"), None);
    }

    #[test]
    fn parses_searxng_json_payload() {
        let payload = json!({
            "results": [
                {
                    "title": "Teoria dos Espaços de Conhecimento — Apostila",
                    "url": "https://ime.usp.br/kst/apostila.pdf",
                    "content": "Introdução formal à teoria de Falmagne e Doignon.",
                    "engine": "google"
                }
            ]
        });
        let items = parse_searxng_results(&payload, 8);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].domain, "ime.usp.br");
        assert_eq!(
            items[0].pdf_url.as_deref(),
            Some("https://ime.usp.br/kst/apostila.pdf")
        );
        assert_eq!(items[0].venue.as_deref(), Some("SearXNG · google"));
    }
}
