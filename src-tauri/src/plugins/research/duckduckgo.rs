use crate::domain::models::SearchResultItem;
use crate::kernel::http::extract_domain;
use crate::kernel::BoxFuture;
use crate::plugins::research::{SearchContext, SearchProvider};
use reqwest::Client;
use scraper::{Html, Selector};

fn decode_ddg_href(raw_href: &str) -> String {
    if let Some(pos) = raw_href.find("uddg=") {
        let after = &raw_href[pos + 5..];
        let encoded = after.split('&').next().unwrap_or(after);
        if let Ok(decoded) = urlencoding::decode(encoded) {
            return decoded.into_owned();
        }
    }
    if raw_href.starts_with("//") {
        format!("https:{}", raw_href)
    } else {
        raw_href.to_string()
    }
}

async fn search_duckduckgo(client: &Client, query: &str, max_results: usize) -> Vec<SearchResultItem> {
    let encoded = urlencoding::encode(query);
    let url = format!("https://html.duckduckgo.com/html/?q={}", encoded);

    let resp = match client
        .get(&url)
        .header("Accept-Language", "en-US,en;q=0.9")
        .send()
        .await
    {
        Ok(r) => r,
        Err(_) => return Vec::new(),
    };

    let html_text = match resp.text().await {
        Ok(t) => t,
        Err(_) => return Vec::new(),
    };

    let doc = Html::parse_document(&html_text);
    let Ok(result_sel) = Selector::parse(".result") else {
        return Vec::new();
    };
    let Ok(link_sel) = Selector::parse("a.result__a") else {
        return Vec::new();
    };
    let Ok(snippet_sel) = Selector::parse(".result__snippet") else {
        return Vec::new();
    };

    let mut items = Vec::new();
    for (idx, el) in doc.select(&result_sel).take(max_results.clamp(2, 20)).enumerate() {
        let Some(link) = el.select(&link_sel).next() else {
            continue;
        };
        let title = link
            .text()
            .collect::<Vec<_>>()
            .join(" ")
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        let raw_href = link.value().attr("href").unwrap_or("");
        let clean_url = decode_ddg_href(raw_href);
        if !clean_url.starts_with("http") || title.is_empty() {
            continue;
        }
        let snippet = el
            .select(&snippet_sel)
            .next()
            .map(|s| {
                s.text()
                    .collect::<Vec<_>>()
                    .join(" ")
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ")
            })
            .unwrap_or_default();

        items.push(SearchResultItem {
            id: format!("web-{}", idx),
            title,
            domain: extract_domain(&clean_url),
            url: clean_url,
            snippet,
            source_kind: "web".to_string(),
            authors: None,
            published: None,
            pdf_url: None,
            citation_count: None,
            doi: None,
            venue: None,
            open_access: false,
            tldr: None,
            openalex_id: None,
        });
    }

    items
}


pub struct DuckDuckGoProvider;

impl SearchProvider for DuckDuckGoProvider {
    fn id(&self) -> &'static str { "web" }

    fn search<'a>(
        &'a self,
        client: &'a Client,
        ctx: &'a SearchContext,
    ) -> BoxFuture<'a, Vec<SearchResultItem>> {
        Box::pin(async move { search_duckduckgo(client, &ctx.query, ctx.max_results).await })
    }
}
