use crate::domain::models::{ArticleLink, ClippedArticle, SearchResultItem};
use crate::kernel::BoxFuture;
use crate::plugins::research::{ArticleFetcher, SearchContext, SearchProvider};
use chrono::Utc;
use reqwest::Client;
use serde_json::Value;

pub fn parse_openlibrary_doc_to_result(doc: &Value, idx: usize) -> Option<SearchResultItem> {
    let title = doc
        .get("title")
        .and_then(|v| v.as_str())
        .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|s| !s.is_empty())?;

    let key = doc.get("key").and_then(|v| v.as_str())?;
    let url = format!("https://openlibrary.org{}", key);

    let authors_vec: Vec<String> = doc
        .get("author_name")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str())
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

    let published = doc
        .get("first_publish_year")
        .and_then(|v| v.as_i64())
        .map(|y| y.to_string());

    let publisher = doc
        .get("publisher")
        .and_then(|v| v.as_array())
        .and_then(|arr| arr.first())
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let subjects: Vec<String> = doc
        .get("subject")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str())
                .take(5)
                .map(|s| s.to_string())
                .collect()
        })
        .unwrap_or_default();

    let edition_count = doc.get("edition_count").and_then(|v| v.as_u64());
    let has_fulltext = doc
        .get("has_fulltext")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let mut snippet_parts = Vec::new();
    if let Some(ref a) = authors {
        snippet_parts.push(a.clone());
    }
    if let Some(ref p) = published {
        snippet_parts.push(format!("First published {}", p));
    }
    if let Some(e) = edition_count {
        snippet_parts.push(format!("{} editions", e));
    }
    if !subjects.is_empty() {
        snippet_parts.push(format!("Subjects: {}", subjects.join(", ")));
    }

    Some(SearchResultItem {
        id: format!("book-{}", key.trim_start_matches('/').replace('/', "-")),
        title,
        url,
        snippet: if snippet_parts.is_empty() {
            format!("Book entry #{} on Open Library", idx + 1)
        } else {
            snippet_parts.join(" · ")
        },
        source_kind: "books".to_string(),
        domain: "openlibrary.org".to_string(),
        authors,
        published,
        pdf_url: None,
        citation_count: edition_count,
        doi: None,
        venue: publisher.or_else(|| Some("Book · Open Library".to_string())),
        open_access: has_fulltext,
        tldr: None,
        openalex_id: None,
    })
}

async fn search_openlibrary(
    client: &Client,
    query: &str,
    max_results: usize,
) -> Vec<SearchResultItem> {
    let encoded = urlencoding::encode(query);
    let limit = max_results.clamp(3, 20);
    let url = format!(
        "https://openlibrary.org/search.json?q={}&limit={}&fields=key,title,author_name,first_publish_year,publisher,subject,edition_count,has_fulltext",
        encoded, limit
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

    let Some(docs) = json.get("docs").and_then(|v| v.as_array()) else {
        return Vec::new();
    };

    docs.iter()
        .enumerate()
        .filter_map(|(idx, doc)| parse_openlibrary_doc_to_result(doc, idx))
        .collect()
}

async fn fetch_openlibrary_work(client: &Client, url: &str) -> Option<ClippedArticle> {
    let clean = url.split('#').next()?.split('?').next()?.trim_end_matches('/');
    let json_url = if clean.ends_with(".json") {
        clean.to_string()
    } else {
        format!("{}.json", clean)
    };

    let resp = client.get(&json_url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let work: Value = resp.json().await.ok()?;
    let title = work.get("title")?.as_str()?.trim().to_string();

    let description = match work.get("description") {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Object(map)) => map
            .get("value")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string(),
        _ => String::new(),
    };

    let subjects: Vec<String> = work
        .get("subjects")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str())
                .take(10)
                .map(|s| format!("`{}`", s))
                .collect()
        })
        .unwrap_or_default();

    let first_publish = work
        .get("first_publish_date")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let mut md = Vec::new();
    md.push(format!("**Source:** [Open Library Book Record]({})", clean));
    if let Some(ref date) = first_publish {
        md.push(format!("**First Published:** {}", date));
    }
    if !subjects.is_empty() {
        md.push(format!("**Subjects:** {}", subjects.join(" ")));
    }
    md.push(String::new());
    md.push("## Overview".to_string());
    md.push(String::new());
    if description.is_empty() {
        md.push("Book record imported from Open Library. Add your chapter notes, syllabus references, or link a local PDF copy on this canvas.".to_string());
    } else {
        md.push(description.clone());
    }

    let mut outbound_links = Vec::new();
    if let Some(links) = work.get("links").and_then(|v| v.as_array()) {
        for link in links.iter().take(8) {
            if let (Some(t), Some(u)) = (
                link.get("title").and_then(|v| v.as_str()),
                link.get("url").and_then(|v| v.as_str()),
            ) {
                if u.starts_with("http") {
                    outbound_links.push(ArticleLink {
                        title: t.to_string(),
                        url: u.to_string(),
                    });
                }
            }
        }
    }

    let markdown = md.join("\n\n");
    let word_count = markdown.split_whitespace().count();
    let excerpt: String = if description.is_empty() {
        format!("Book: {}", title)
    } else {
        description.chars().take(260).collect()
    };

    Some(ClippedArticle {
        title,
        url: clean.to_string(),
        domain: "openlibrary.org".to_string(),
        source_kind: "books".to_string(),
        excerpt,
        markdown,
        word_count,
        fetched_at: Utc::now().to_rfc3339(),
        outbound_links,
        wiki_complete: false,
    })
}

pub struct OpenLibraryProvider;

impl SearchProvider for OpenLibraryProvider {
    fn id(&self) -> &'static str {
        "books"
    }

    fn search<'a>(
        &'a self,
        client: &'a Client,
        ctx: &'a SearchContext,
    ) -> BoxFuture<'a, Vec<SearchResultItem>> {
        Box::pin(async move { search_openlibrary(client, &ctx.query, ctx.max_results).await })
    }
}

impl ArticleFetcher for OpenLibraryProvider {
    fn can_handle(&self, url: &str) -> bool {
        url.contains("openlibrary.org/works/") || url.contains("openlibrary.org/books/")
    }

    fn fetch<'a>(
        &'a self,
        client: &'a Client,
        url: &'a str,
    ) -> BoxFuture<'a, Option<ClippedArticle>> {
        Box::pin(async move { fetch_openlibrary_work(client, url).await })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_openlibrary_book_result() {
        let doc = json!({
            "key": "/works/OL12345W",
            "title": "Knowledge Spaces",
            "author_name": ["Jean-Paul Doignon", "Jean-Claude Falmagne"],
            "first_publish_year": 1999,
            "publisher": ["Springer"],
            "subject": ["Mathematical psychology", "Computer-assisted instruction"],
            "edition_count": 4,
            "has_fulltext": false
        });
        let item = parse_openlibrary_doc_to_result(&doc, 0).expect("parsed book");
        assert_eq!(item.title, "Knowledge Spaces");
        assert_eq!(item.url, "https://openlibrary.org/works/OL12345W");
        assert_eq!(item.source_kind, "books");
        assert_eq!(item.authors.as_deref(), Some("Jean-Paul Doignon, Jean-Claude Falmagne"));
        assert_eq!(item.published.as_deref(), Some("1999"));
        assert_eq!(item.venue.as_deref(), Some("Springer"));
    }
}
