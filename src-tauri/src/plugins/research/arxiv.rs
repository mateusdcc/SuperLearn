use crate::domain::models::{ArticleLink, ClippedArticle, SearchResultItem};
use crate::kernel::BoxFuture;
use crate::plugins::research::html::{extract_all_xml_tags, extract_xml_tag};
use crate::plugins::research::{ArticleFetcher, SearchContext, SearchProvider};
use chrono::Utc;
use reqwest::Client;

async fn search_arxiv(client: &Client, query: &str, max_results: usize) -> Vec<SearchResultItem> {
    let encoded = urlencoding::encode(query);
    let url = format!(
        "https://export.arxiv.org/api/query?search_query=all:{}&start=0&max_results={}&sortBy=relevance",
        encoded,
        max_results.clamp(2, 20)
    );

    let resp = match client.get(&url).send().await {
        Ok(r) => r,
        Err(_) => return Vec::new(),
    };

    let xml = match resp.text().await {
        Ok(t) => t,
        Err(_) => return Vec::new(),
    };

    let mut out = Vec::new();
    for (idx, chunk) in xml.split("<entry>").skip(1).enumerate() {
        let entry = chunk.split("</entry>").next().unwrap_or(chunk);
        let Some(title) = extract_xml_tag(entry, "title") else {
            continue;
        };
        let Some(id_url) = extract_xml_tag(entry, "id") else {
            continue;
        };
        let summary = extract_xml_tag(entry, "summary").unwrap_or_default();
        let published = extract_xml_tag(entry, "published").map(|s| s.chars().take(10).collect());
        let authors_list = extract_all_xml_tags(entry, "name");
        let authors = if authors_list.is_empty() {
            None
        } else {
            Some(authors_list.into_iter().take(4).collect::<Vec<_>>().join(", "))
        };
        let short_summary: String = summary.chars().take(300).collect();

        let https_url = id_url.replace("http://", "https://");
        let pdf_url = if https_url.contains("/abs/") {
            Some(format!("{}.pdf", https_url.replace("/abs/", "/pdf/")))
        } else {
            None
        };

        out.push(SearchResultItem {
            id: format!("arxiv-{}", idx),
            title,
            url: https_url,
            snippet: short_summary,
            source_kind: "arxiv".to_string(),
            domain: "arxiv.org".to_string(),
            authors,
            published,
            pdf_url,
            citation_count: None,
            doi: None,
            venue: Some("arXiv".to_string()),
            open_access: true,
            tldr: None,
            openalex_id: None,
        });
    }
    out
}


async fn fetch_arxiv_clean(client: &Client, url: &str) -> Option<ClippedArticle> {
    let raw_id = url
        .split("/abs/")
        .nth(1)
        .or_else(|| url.split("/pdf/").nth(1))?
        .trim_end_matches(".pdf")
        .split('?')
        .next()?;

    let api_url = format!(
        "https://export.arxiv.org/api/query?id_list={}",
        urlencoding::encode(raw_id)
    );

    let xml = client.get(&api_url).send().await.ok()?.text().await.ok()?;
    let entry = xml.split("<entry>").nth(1)?.split("</entry>").next()?;
    let title = extract_xml_tag(entry, "title")?;
    let summary = extract_xml_tag(entry, "summary").unwrap_or_default();
    let published = extract_xml_tag(entry, "published").unwrap_or_default();
    let authors = extract_all_xml_tags(entry, "name").join(", ");

    let markdown = format!(
        "**Authors:** {}\n\n**Published:** {} · **arXiv:** `{}`\n\n## Abstract\n\n{}\n",
        authors,
        published.chars().take(10).collect::<String>(),
        raw_id,
        summary
    );
    let word_count = markdown.split_whitespace().count();
    let excerpt: String = summary.chars().take(280).collect();

    Some(ClippedArticle {
        title,
        url: url.to_string(),
        domain: "arxiv.org".to_string(),
        source_kind: "arxiv".to_string(),
        wiki_complete: false,
        excerpt,
        markdown,
        word_count,
        fetched_at: Utc::now().to_rfc3339(),
        outbound_links: vec![ArticleLink {
            title: format!("arXiv PDF ({})", raw_id),
            url: format!("https://arxiv.org/pdf/{}.pdf", raw_id),
        }],
    })
}


pub struct ArxivProvider;

impl SearchProvider for ArxivProvider {
    fn id(&self) -> &'static str { "arxiv" }

    fn search<'a>(
        &'a self,
        client: &'a Client,
        ctx: &'a SearchContext,
    ) -> BoxFuture<'a, Vec<SearchResultItem>> {
        Box::pin(async move { search_arxiv(client, &ctx.query, ctx.max_results).await })
    }
}

impl ArticleFetcher for ArxivProvider {
    fn can_handle(&self, url: &str) -> bool {
        url.contains("arxiv.org/abs/") || url.contains("arxiv.org/pdf/")
    }

    fn fetch<'a>(
        &'a self,
        client: &'a Client,
        url: &'a str,
    ) -> BoxFuture<'a, Option<ClippedArticle>> {
        Box::pin(async move { fetch_arxiv_clean(client, url).await })
    }
}
