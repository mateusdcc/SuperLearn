use crate::domain::models::SentenceMatchItem;
use crate::kernel::BoxFuture;
use crate::plugins::research::html::extract_matching_sentences;
use crate::plugins::research::{SentenceContext, SentenceProvider};
use reqwest::Client;

async fn search_hn_sentences(client: &Client, query: &str) -> Vec<SentenceMatchItem> {
    let quoted = format!("\"{}\"", query);
    let encoded = urlencoding::encode(&quoted);
    let url = format!(
        "https://hn.algolia.com/api/v1/search?query={}&tags=comment&hitsPerPage=24",
        encoded
    );

    let resp = match client.get(&url).send().await {
        Ok(r) => r,
        Err(_) => return Vec::new(),
    };
    let json: serde_json::Value = match resp.json().await {
        Ok(v) => v,
        Err(_) => return Vec::new(),
    };
    let Some(hits) = json.get("hits").and_then(|v| v.as_array()) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for hit in hits {
        let Some(comment_html) = hit.get("comment_text").and_then(|v| v.as_str()) else {
            continue;
        };
        let object_id = hit
            .get("objectID")
            .and_then(|v| v.as_str())
            .unwrap_or("0");
        let author = hit
            .get("author")
            .and_then(|v| v.as_str())
            .map(|s| format!("@{}", s));
        let story_title = hit
            .get("story_title")
            .and_then(|v| v.as_str())
            .unwrap_or("Hacker News Discussion")
            .to_string();
        let published = hit
            .get("created_at")
            .and_then(|v| v.as_str())
            .map(|s| s.chars().take(10).collect());

        for (idx, sent) in extract_matching_sentences(comment_html, query, 1)
            .into_iter()
            .enumerate()
        {
            out.push(SentenceMatchItem {
                id: format!("hn-{}-{}", object_id, idx),
                query: query.to_string(),
                sentence: sent,
                source_title: story_title.clone(),
                author: author.clone(),
                source_kind: "discussion".to_string(),
                domain: "news.ycombinator.com".to_string(),
                url: format!("https://news.ycombinator.com/item?id={}", object_id),
                published: published.clone(),
            });
        }
    }
    out
}

async fn search_reddit_sentences(client: &Client, query: &str) -> Vec<SentenceMatchItem> {
    let quoted = format!("\"{}\"", query);
    let encoded = urlencoding::encode(&quoted);
    let url = format!(
        "https://www.reddit.com/search.json?q={}&limit=12&sort=relevance&type=link",
        encoded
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
    let json: serde_json::Value = match resp.json().await {
        Ok(v) => v,
        Err(_) => return Vec::new(),
    };
    let Some(children) = json.pointer("/data/children").and_then(|v| v.as_array()) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for child in children {
        let Some(data) = child.get("data") else {
            continue;
        };
        let selftext = data.get("selftext").and_then(|v| v.as_str()).unwrap_or("");
        let post_title = data
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("Community post");
        let subreddit = data
            .get("subreddit_name_prefixed")
            .and_then(|v| v.as_str())
            .unwrap_or("r/reddit");
        let author = data
            .get("author")
            .and_then(|v| v.as_str())
            .filter(|a| *a != "[deleted]" && *a != "AutoModerator")
            .map(|a| format!("u/{}", a));
        let id_str = data.get("id").and_then(|v| v.as_str()).unwrap_or("0");
        let permalink = data.get("permalink").and_then(|v| v.as_str()).unwrap_or("");

        let candidate_body = if selftext.trim().is_empty() {
            post_title
        } else {
            selftext
        };
        for (idx, sent) in extract_matching_sentences(candidate_body, query, 1)
            .into_iter()
            .enumerate()
        {
            out.push(SentenceMatchItem {
                id: format!("reddit-{}-{}", id_str, idx),
                query: query.to_string(),
                sentence: sent,
                source_title: format!("{} · {}", subreddit, post_title),
                author: author.clone(),
                source_kind: "community".to_string(),
                domain: "reddit.com".to_string(),
                url: format!("https://www.reddit.com{}", permalink),
                published: None,
            });
        }
    }
    out
}


pub struct HackerNewsSentenceProvider;

impl SentenceProvider for HackerNewsSentenceProvider {
    fn id(&self) -> &'static str { "hackerNews" }

    fn search_sentences<'a>(
        &'a self,
        client: &'a Client,
        ctx: &'a SentenceContext,
    ) -> BoxFuture<'a, Vec<SentenceMatchItem>> {
        Box::pin(async move { search_hn_sentences(client, &ctx.query).await })
    }
}

pub struct RedditSentenceProvider;

impl SentenceProvider for RedditSentenceProvider {
    fn id(&self) -> &'static str { "reddit" }

    fn search_sentences<'a>(
        &'a self,
        client: &'a Client,
        ctx: &'a SentenceContext,
    ) -> BoxFuture<'a, Vec<SentenceMatchItem>> {
        Box::pin(async move { search_reddit_sentences(client, &ctx.query).await })
    }
}
