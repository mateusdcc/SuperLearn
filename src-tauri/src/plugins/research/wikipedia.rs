use crate::domain::models::{ArticleLink, ClippedArticle, SearchResultItem, SentenceMatchItem};
use crate::kernel::BoxFuture;
use crate::plugins::research::html::{
    extract_matching_sentences, extract_wiki_lang_from_url, render_inline_markdown,
    strip_html_tags,
};
use crate::plugins::research::{ArticleFetcher, SearchContext, SearchProvider, SentenceContext, SentenceProvider};
use chrono::Utc;
use reqwest::Client;
use scraper::{Html, Selector};

async fn search_wikipedia_lang(
    client: Client,
    query: String,
    lang: String,
    limit: usize,
) -> Vec<SearchResultItem> {
    let encoded = urlencoding::encode(&query);
    let url = format!(
        "https://{}.wikipedia.org/w/api.php?action=query&list=search&srsearch={}&format=json&srlimit={}&utf8=1",
        lang,
        encoded,
        limit.clamp(2, 20)
    );

    let resp = match client.get(&url).send().await {
        Ok(r) => r,
        Err(_) => return Vec::new(),
    };

    let json: serde_json::Value = match resp.json().await {
        Ok(v) => v,
        Err(_) => return Vec::new(),
    };

    let Some(items) = json.pointer("/query/search").and_then(|v| v.as_array()) else {
        return Vec::new();
    };

    let domain = format!("{}.wikipedia.org", lang);
    items
        .iter()
        .filter_map(|item| {
            let title = item.get("title")?.as_str()?.to_string();
            let snippet_html = item.get("snippet").and_then(|v| v.as_str()).unwrap_or("");
            let snippet = strip_html_tags(snippet_html);
            let slug = title.replace(' ', "_");
            let page_url = format!(
                "https://{}.wikipedia.org/wiki/{}",
                lang,
                urlencoding::encode(&slug)
            );
            Some(SearchResultItem {
                id: format!(
                    "wiki-{}-{}",
                    lang,
                    item.get("pageid").and_then(|v| v.as_i64()).unwrap_or(0)
                ),
                title,
                url: page_url,
                snippet,
                source_kind: "wikipedia".to_string(),
                domain: domain.clone(),
                authors: None,
                published: item
                    .get("timestamp")
                    .and_then(|v| v.as_str())
                    .map(|s| s.chars().take(10).collect()),
                pdf_url: None,
                citation_count: None,
                doi: None,
                venue: None,
                open_access: true,
                tldr: None,
                openalex_id: None,
            })
        })
        .collect()
}

async fn search_wikipedia(
    client: &Client,
    query: &str,
    langs: &[String],
    max_results: usize,
) -> Vec<SearchResultItem> {
    let per_lang = if langs.len() <= 1 {
        max_results
    } else {
        ((max_results + langs.len() - 1) / langs.len()).max(3)
    };
    let mut set = tokio::task::JoinSet::new();
    for (idx, lang) in langs.iter().enumerate() {
        let c = client.clone();
        let q = query.to_string();
        let l = lang.clone();
        set.spawn(async move { (idx, search_wikipedia_lang(c, q, l, per_lang).await) });
    }
    let mut buckets: Vec<Vec<SearchResultItem>> = vec![Vec::new(); langs.len()];
    while let Some(res) = set.join_next().await {
        if let Ok((idx, list)) = res {
            if idx < buckets.len() {
                buckets[idx] = list;
            }
        }
    }
    let mut merged = Vec::new();
    let max_bucket = buckets.iter().map(|b| b.len()).max().unwrap_or(0);
    for i in 0..max_bucket {
        for b in &buckets {
            if let Some(item) = b.get(i) {
                merged.push(item.clone());
                if merged.len() >= max_results {
                    return merged;
                }
            }
        }
    }
    merged
}


async fn fetch_wikipedia_rich(client: &Client, url: &str) -> Option<ClippedArticle> {
    let lang = extract_wiki_lang_from_url(url);
    let slug = url.split("/wiki/").nth(1)?.split('#').next()?.split('?').next()?;
    let decoded_title = urlencoding::decode(slug).ok()?.into_owned();

    // Parse full Wikipedia HTML via MediaWiki API in the article's exact language!
    let api_url = format!(
        "https://{}.wikipedia.org/w/api.php?action=parse&page={}&prop=text|displaytitle&redirects=1&format=json&formatversion=2",
        lang,
        urlencoding::encode(&decoded_title)
    );

    let resp = client.get(&api_url).send().await.ok()?;
    let json: serde_json::Value = resp.json().await.ok()?;
    let parse_obj = json.get("parse")?;
    let title = parse_obj
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or(&decoded_title)
        .to_string();
    let html_str = parse_obj.get("text").and_then(|v| v.as_str())?;

    let doc = Html::parse_fragment(html_str);
    let block_sel = Selector::parse("p, h2, h3, ul > li, blockquote").ok()?;

    let mut md_lines: Vec<String> = Vec::new();
    let mut outbound_links: Vec<ArticleLink> = Vec::new();
    let mut first_para = String::new();

    for el in doc.select(&block_sel) {
        // Skip content inside tables/infoboxes/navboxes/hatnotes
        let mut inside_noise = false;
        for anc in el.ancestors() {
            if let Some(a_elem) = anc.value().as_element() {
                let tag = a_elem.name();
                if matches!(tag, "table" | "figure" | "figcaption" | "aside") {
                    inside_noise = true;
                    break;
                }
                if let Some(cls) = a_elem.attr("class") {
                    if cls.contains("navbox")
                        || cls.contains("reflist")
                        || cls.contains("infobox")
                        || cls.contains("sidebar")
                        || cls.contains("toc")
                        || cls.contains("hatnote")
                        || cls.contains("ambox")
                    {
                        inside_noise = true;
                        break;
                    }
                }
            }
        }
        if inside_noise {
            continue;
        }

        let tag = el.value().name();
        let wiki_base = format!("https://{}.wikipedia.org/wiki/", lang);
        let line = render_inline_markdown(el, &wiki_base, true, &mut outbound_links);
        if line.is_empty() {
            continue;
        }

        if tag == "h2" {
            let lower = line.to_lowercase();
            if matches!(
                lower.as_str(),
                "references" | "external links" | "further reading" | "see also" | "notes" | "bibliography"
            ) {
                break;
            }
            md_lines.push(format!("## {}", line));
            md_lines.push(String::new());
        } else if tag == "h3" {
            md_lines.push(format!("### {}", line));
            md_lines.push(String::new());
        } else if tag == "li" {
            if line.len() < 8 {
                continue;
            }
            md_lines.push(format!("- {}", line));
        } else if tag == "blockquote" {
            md_lines.push(format!("> {}", line));
            md_lines.push(String::new());
        } else {
            if line.len() < 25 {
                continue;
            }
            if first_para.is_empty() {
                first_para = strip_html_tags(&el.inner_html()).chars().take(280).collect();
            }
            md_lines.push(line.clone());
            md_lines.push(String::new());
        }
    }

    if md_lines.is_empty() {
        return None;
    }

    let markdown = md_lines.join("\n").trim().to_string();
    let word_count = markdown.split_whitespace().count();

    Some(ClippedArticle {
        title,
        url: url.to_string(),
        domain: format!("{}.wikipedia.org", lang),
        source_kind: "wikipedia".to_string(),
        wiki_complete: true,
        excerpt: if first_para.is_empty() {
            markdown.chars().take(260).collect()
        } else {
            first_para
        },
        markdown,
        word_count,
        fetched_at: Utc::now().to_rfc3339(),
        outbound_links,
    })
}


async fn search_wikipedia_sentences_lang(
    client: Client,
    query: String,
    lang: String,
) -> Vec<SentenceMatchItem> {
    let quoted = format!("\"{}\"", query);
    let encoded = urlencoding::encode(&quoted);
    let url = format!(
        "https://{}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch={}&gsrlimit=6&prop=extracts&exintro=1&explaintext=1&format=json&utf8=1",
        lang, encoded
    );

    let resp = match client.get(&url).send().await {
        Ok(r) => r,
        Err(_) => return Vec::new(),
    };
    let json: serde_json::Value = match resp.json().await {
        Ok(v) => v,
        Err(_) => return Vec::new(),
    };
    let Some(pages) = json.pointer("/query/pages").and_then(|v| v.as_object()) else {
        return Vec::new();
    };

    let domain = format!("{}.wikipedia.org", lang);
    let mut out = Vec::new();
    for (page_id, page) in pages {
        let Some(title) = page.get("title").and_then(|v| v.as_str()) else {
            continue;
        };
        let Some(extract) = page.get("extract").and_then(|v| v.as_str()) else {
            continue;
        };
        let slug = title.replace(' ', "_");
        let page_url = format!(
            "https://{}.wikipedia.org/wiki/{}",
            lang,
            urlencoding::encode(&slug)
        );
        for (idx, sent) in extract_matching_sentences(extract, &query, 2)
            .into_iter()
            .enumerate()
        {
            out.push(SentenceMatchItem {
                id: format!("wikisent-{}-{}-{}", lang, page_id, idx),
                query: query.clone(),
                sentence: sent,
                source_title: title.to_string(),
                author: None,
                source_kind: "wikipedia".to_string(),
                domain: domain.clone(),
                url: page_url.clone(),
                published: None,
            });
        }
    }
    out
}

async fn search_wikipedia_sentences(
    client: &Client,
    query: &str,
    langs: &[String],
) -> Vec<SentenceMatchItem> {
    let mut set = tokio::task::JoinSet::new();
    for (idx, lang) in langs.iter().enumerate() {
        let c = client.clone();
        let q = query.to_string();
        let l = lang.clone();
        set.spawn(async move { (idx, search_wikipedia_sentences_lang(c, q, l).await) });
    }
    let mut buckets: Vec<Vec<SentenceMatchItem>> = vec![Vec::new(); langs.len()];
    while let Some(res) = set.join_next().await {
        if let Ok((idx, list)) = res {
            if idx < buckets.len() {
                buckets[idx] = list;
            }
        }
    }
    let mut merged = Vec::new();
    let max_bucket = buckets.iter().map(|b| b.len()).max().unwrap_or(0);
    for i in 0..max_bucket {
        for b in &buckets {
            if let Some(item) = b.get(i) {
                merged.push(item.clone());
            }
        }
    }
    merged
}


pub struct WikipediaProvider;

impl SearchProvider for WikipediaProvider {
    fn id(&self) -> &'static str { "wikipedia" }

    fn search<'a>(
        &'a self,
        client: &'a Client,
        ctx: &'a SearchContext,
    ) -> BoxFuture<'a, Vec<SearchResultItem>> {
        Box::pin(async move {
            search_wikipedia(client, &ctx.query, &ctx.wiki_langs, ctx.max_results).await
        })
    }
}

impl SentenceProvider for WikipediaProvider {
    fn id(&self) -> &'static str { "wikipedia" }

    fn search_sentences<'a>(
        &'a self,
        client: &'a Client,
        ctx: &'a SentenceContext,
    ) -> BoxFuture<'a, Vec<SentenceMatchItem>> {
        Box::pin(async move {
            search_wikipedia_sentences(client, &ctx.query, &ctx.wiki_langs).await
        })
    }
}

impl ArticleFetcher for WikipediaProvider {
    fn can_handle(&self, url: &str) -> bool {
        url.contains("wikipedia.org/wiki/")
    }

    fn fetch<'a>(
        &'a self,
        client: &'a Client,
        url: &'a str,
    ) -> BoxFuture<'a, Option<ClippedArticle>> {
        Box::pin(async move { fetch_wikipedia_rich(client, url).await })
    }
}
