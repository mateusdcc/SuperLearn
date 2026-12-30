use crate::domain::models::SearchResultItem;
use crate::kernel::http::extract_domain;
use crate::kernel::BoxFuture;
use crate::plugins::research::{SearchContext, SearchProvider};
use reqwest::Client;
use serde_json::Value;

pub fn parse_s2_paper_to_result(paper: &Value, idx: usize) -> Option<SearchResultItem> {
    let title = paper
        .get("title")
        .and_then(|v| v.as_str())
        .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|s| !s.is_empty())?;

    let paper_id = paper
        .get("paperId")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let url = paper
        .get("url")
        .and_then(|v| v.as_str())
        .filter(|s| s.starts_with("http"))
        .map(|s| s.to_string())
        .or_else(|| {
            paper_id
                .as_ref()
                .map(|id| format!("https://www.semanticscholar.org/paper/{}", id))
        })?;

    let pdf_url = paper
        .pointer("/openAccessPdf/url")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| s.starts_with("http://") || s.starts_with("https://"));

    let tldr = paper
        .pointer("/tldr/text")
        .and_then(|v| v.as_str())
        .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|s| !s.is_empty());

    let abstract_text = paper
        .get("abstract")
        .and_then(|v| v.as_str())
        .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|s| !s.is_empty());

    let authors_vec: Vec<String> = paper
        .get("authors")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|a| a.get("name").and_then(|v| v.as_str()))
                .take(4)
                .map(|s| s.to_string())
                .collect()
        })
        .unwrap_or_default();
    let authors = if authors_vec.is_empty() {
        None
    } else {
        Some(authors_vec.join(", "))
    };

    let published = paper
        .get("year")
        .and_then(|v| v.as_i64())
        .map(|y| y.to_string());

    let citation_count = paper.get("citationCount").and_then(|v| v.as_u64());
    let venue = paper
        .get("venue")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let doi = paper
        .pointer("/externalIds/DOI")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let snippet = tldr
        .clone()
        .or_else(|| abstract_text.map(|a| a.chars().take(320).collect()))
        .unwrap_or_else(|| {
            let mut parts = Vec::new();
            if let Some(ref a) = authors {
                parts.push(a.clone());
            }
            if let Some(ref v) = venue {
                parts.push(v.clone());
            }
            if let Some(ref p) = published {
                parts.push(p.clone());
            }
            parts.join(" · ")
        });

    let open_access = pdf_url.is_some()
        || paper
            .get("isOpenAccess")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

    Some(SearchResultItem {
        id: format!("s2-{}", paper_id.as_deref().unwrap_or(&idx.to_string())),
        title,
        domain: extract_domain(&url),
        url,
        snippet,
        source_kind: "semantic_scholar".to_string(),
        authors,
        published,
        pdf_url,
        citation_count,
        doi,
        venue,
        open_access,
        tldr,
        openalex_id: None,
    })
}

async fn search_semantic_scholar(
    client: &Client,
    query: &str,
    max_results: usize,
) -> Vec<SearchResultItem> {
    let encoded = urlencoding::encode(query);
    let limit = max_results.clamp(3, 20);
    let fields = "paperId,title,abstract,tldr,authors,year,citationCount,isOpenAccess,openAccessPdf,url,externalIds,venue";
    let url = format!(
        "https://api.semanticscholar.org/graph/v1/paper/search?query={}&limit={}&fields={}",
        encoded, limit, fields
    );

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

    let Some(data) = json.get("data").and_then(|v| v.as_array()) else {
        return Vec::new();
    };

    data.iter()
        .enumerate()
        .filter_map(|(idx, paper)| parse_s2_paper_to_result(paper, idx))
        .collect()
}

pub struct SemanticScholarProvider;

impl SearchProvider for SemanticScholarProvider {
    fn id(&self) -> &'static str {
        "semantic_scholar"
    }

    fn search<'a>(
        &'a self,
        client: &'a Client,
        ctx: &'a SearchContext,
    ) -> BoxFuture<'a, Vec<SearchResultItem>> {
        Box::pin(async move { search_semantic_scholar(client, &ctx.query, ctx.max_results).await })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_semantic_scholar_paper_with_tldr_and_open_pdf() {
        let paper = json!({
            "paperId": "abc123",
            "title": "Learning Spaces: Interdisciplinary Applied Mathematics",
            "url": "https://www.semanticscholar.org/paper/abc123",
            "year": 2011,
            "citationCount": 420,
            "isOpenAccess": true,
            "openAccessPdf": { "url": "https://arxiv.org/pdf/1101.0001.pdf" },
            "tldr": { "text": "Presents the mathematical foundations of Knowledge Space Theory." },
            "authors": [{ "name": "Jean-Claude Falmagne" }, { "name": "Jean-Paul Doignon" }],
            "venue": "Springer",
            "externalIds": { "DOI": "10.1007/978-3-642-01039-2" }
        });
        let item = parse_s2_paper_to_result(&paper, 0).expect("parsed s2 paper");
        assert_eq!(item.source_kind, "semantic_scholar");
        assert_eq!(item.citation_count, Some(420));
        assert_eq!(item.pdf_url.as_deref(), Some("https://arxiv.org/pdf/1101.0001.pdf"));
        assert_eq!(
            item.tldr.as_deref(),
            Some("Presents the mathematical foundations of Knowledge Space Theory.")
        );
        assert_eq!(item.doi.as_deref(), Some("10.1007/978-3-642-01039-2"));
    }
}
