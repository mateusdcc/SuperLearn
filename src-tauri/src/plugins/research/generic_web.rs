use crate::domain::models::{ArticleLink, ClippedArticle, LinkPreviewData};
use crate::kernel::http::{extract_domain, resolve_href};
use crate::plugins::research::html::{
    decode_html_entities_plain, render_inline_markdown, trim_wiki_extract,
};
use chrono::Utc;
use reqwest::Client;
use scraper::{Html, Selector};
use std::time::Duration;

const MAX_REMOTE_PDF_BYTES: usize = 50 * 1024 * 1024; // 50 MB cap

pub async fn fetch_via_jina_reader(client: &Client, url: &str) -> Result<ClippedArticle, String> {
    let domain = extract_domain(url);
    let jina_url = format!("https://r.jina.ai/{}", url);
    let resp = client
        .get(&jina_url)
        .header("Accept", "text/plain")
        .header("X-Return-Format", "markdown")
        .send()
        .await
        .map_err(|e| format!("Jina Reader failed for {}: {}", url, e))?;

    if !resp.status().is_success() {
        return Err(format!("Jina Reader returned HTTP {}", resp.status()));
    }

    let raw = resp
        .text()
        .await
        .map_err(|e| format!("Failed reading Jina Reader response: {}", e))?;

    let mut title = domain.clone();
    let mut body_lines: Vec<&str> = Vec::new();
    let mut in_body = false;

    for line in raw.lines() {
        let trimmed = line.trim();
        if !in_body {
            if let Some(rest) = trimmed.strip_prefix("Title:") {
                let t = rest.trim();
                if !t.is_empty() {
                    title = t.to_string();
                }
                continue;
            }
            if trimmed.starts_with("URL Source:")
                || trimmed.starts_with("Published Time:")
                || trimmed.starts_with("Markdown Content:")
            {
                if trimmed.starts_with("Markdown Content:") {
                    in_body = true;
                }
                continue;
            }
            if !trimmed.is_empty() {
                in_body = true;
                body_lines.push(line);
            }
        } else {
            body_lines.push(line);
        }
    }

    let markdown = body_lines.join("\n").trim().to_string();
    let word_count = markdown.split_whitespace().count();
    if word_count < 10 {
        return Err("Jina Reader returned empty content".to_string());
    }

    let excerpt: String = markdown
        .lines()
        .map(|l| l.trim())
        .find(|l| l.len() >= 30 && !l.starts_with('#') && !l.starts_with("!["))
        .unwrap_or(&markdown)
        .chars()
        .take(260)
        .collect();

    Ok(ClippedArticle {
        title,
        url: url.to_string(),
        domain,
        source_kind: "web".to_string(),
        excerpt,
        markdown,
        word_count,
        fetched_at: Utc::now().to_rfc3339(),
        outbound_links: Vec::new(),
        wiki_complete: false,
    })
}

pub async fn fetch_remote_pdf(client: &Client, url: &str) -> Result<Vec<u8>, String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        return Err("PDF URL must start with http:// or https://".to_string());
    }

    let resp = client
        .get(trimmed)
        .header("Accept", "application/pdf,application/octet-stream;q=0.9,*/*;q=0.5")
        .send()
        .await
        .map_err(|e| format!("Failed to download PDF from {}: {}", trimmed, e))?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {} while downloading PDF", resp.status()));
    }

    if let Some(len) = resp.content_length() {
        if len as usize > MAX_REMOTE_PDF_BYTES {
            return Err("Remote PDF exceeds the 50 MB import limit".to_string());
        }
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed reading PDF bytes: {}", e))?;

    if bytes.len() > MAX_REMOTE_PDF_BYTES {
        return Err("Remote PDF exceeds the 50 MB import limit".to_string());
    }

    if bytes.len() < 5 || !bytes.starts_with(b"%PDF-") {
        return Err(
            "Target URL did not return a direct PDF file (it may require a publisher login or redirect through an HTML page)."
                .to_string(),
        );
    }

    Ok(bytes.to_vec())
}

pub async fn fetch_generic_html_article(
    client: &Client,
    url: &str,
    use_jina_fallback: bool,
) -> Result<ClippedArticle, String> {
    let direct_result = fetch_direct_html_article(client, url).await;
    match direct_result {
        Ok(article) if article.word_count >= 60 || !use_jina_fallback => Ok(article),
        Ok(thin_article) => match fetch_via_jina_reader(client, url).await {
            Ok(jina_article) if jina_article.word_count > thin_article.word_count => Ok(jina_article),
            _ => Ok(thin_article),
        },
        Err(direct_err) => {
            if use_jina_fallback {
                if let Ok(jina_article) = fetch_via_jina_reader(client, url).await {
                    return Ok(jina_article);
                }
            }
            Err(direct_err)
        }
    }
}

async fn fetch_direct_html_article(client: &Client, url: &str) -> Result<ClippedArticle, String> {
    let domain = extract_domain(url);
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch {}: {}", url, e))?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {} while loading {}", resp.status(), url));
    }

    let html_body = resp
        .text()
        .await
        .map_err(|e| format!("Failed to read response body: {}", e))?;

    let doc = Html::parse_document(&html_body);

    let title_sel = Selector::parse("title").unwrap();
    let h1_sel = Selector::parse("h1").unwrap();
    let title = doc
        .select(&h1_sel)
        .next()
        .map(|n| n.text().collect::<Vec<_>>().join(" "))
        .or_else(|| {
            doc.select(&title_sel)
                .next()
                .map(|n| n.text().collect::<Vec<_>>().join(" "))
        })
        .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| domain.clone());

    let content_selectors = [
        "article",
        "main",
        "#mw-content-text",
        ".article-body",
        ".post-content",
        "body",
    ];
    let mut root_el = None;
    for sel_str in content_selectors {
        if let Ok(sel) = Selector::parse(sel_str) {
            if let Some(el) = doc.select(&sel).next() {
                root_el = Some(el);
                break;
            }
        }
    }

    let block_sel = Selector::parse("h1, h2, h3, p, li, blockquote").unwrap();
    let mut md_lines = Vec::new();
    let mut excerpt = String::new();
    let mut outbound_links: Vec<ArticleLink> = Vec::new();

    if let Some(root) = root_el {
        for el in root.select(&block_sel) {
            let tag = el.value().name();
            let text = render_inline_markdown(el, url, false, &mut outbound_links);
            if text.len() < 16 && tag != "h2" && tag != "h3" {
                continue;
            }
            match tag {
                "h2" => {
                    md_lines.push(format!("## {}", text));
                    md_lines.push(String::new());
                }
                "h3" => {
                    md_lines.push(format!("### {}", text));
                    md_lines.push(String::new());
                }
                "li" => {
                    if text.len() >= 18 && text.len() <= 500 {
                        md_lines.push(format!("- {}", text));
                    }
                }
                "blockquote" => {
                    md_lines.push(format!("> {}", text));
                    md_lines.push(String::new());
                }
                _ => {
                    if excerpt.is_empty() && text.len() >= 30 {
                        excerpt = el
                            .text()
                            .collect::<Vec<_>>()
                            .join(" ")
                            .split_whitespace()
                            .collect::<Vec<_>>()
                            .join(" ")
                            .chars()
                            .take(260)
                            .collect();
                    }
                    md_lines.push(text);
                    md_lines.push(String::new());
                }
            }
            if md_lines.len() > 260 {
                break;
            }
        }
    }

    let markdown = md_lines.join("\n").trim().to_string();
    let word_count = markdown.split_whitespace().count();
    let source_kind = if domain.contains("wikipedia.org") {
        "wikipedia"
    } else if domain.contains("arxiv.org") {
        "arxiv"
    } else {
        "web"
    }
    .to_string();

    Ok(ClippedArticle {
        title,
        url: url.to_string(),
        domain,
        source_kind,
        excerpt: if excerpt.is_empty() {
            markdown.chars().take(240).collect()
        } else {
            excerpt
        },
        markdown: if markdown.is_empty() {
            "Page loaded, but no readable article body could be extracted.".to_string()
        } else {
            markdown
        },
        word_count,
        fetched_at: Utc::now().to_rfc3339(),
        outbound_links,
        wiki_complete: false,
    })
}

pub async fn fetch_link_preview(url: String) -> Result<LinkPreviewData, String> {
    let clean_url = url.trim().to_string();
    if !clean_url.starts_with("http://") && !clean_url.starts_with("https://") {
        return Err("Only http(s) URLs can be previewed".to_string());
    }

    let client = Client::builder()
        .timeout(Duration::from_secs(7))
        .user_agent("SuperLearn-ResearchBrowser/0.2 (Desktop Spatial Research Workbench)")
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {}", e))?;

    let domain = extract_domain(&clean_url);

    // 1. Wikipedia REST Summary + full plain-text multi-paragraph extract for scrollable quick view
    if clean_url.contains("wikipedia.org/wiki/") {
        if let Some(raw_slug) = clean_url
            .split("/wiki/")
            .nth(1)
            .map(|s| s.split('#').next().unwrap_or(s).split('?').next().unwrap_or(s))
        {
            let lang = clean_url
                .split("://")
                .nth(1)
                .and_then(|rest| rest.split('.').next())
                .filter(|l| l.len() <= 5 && l.chars().all(|c| c.is_ascii_alphabetic()))
                .unwrap_or("en");
            let summary_url = format!(
                "https://{}.wikipedia.org/api/rest_v1/page/summary/{}",
                lang, raw_slug
            );
            let extract_url = format!(
                "https://{}.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&titles={}&format=json&formatversion=2",
                lang, raw_slug
            );

            let (sum_res, ext_res) = tokio::join!(
                client.get(&summary_url).send(),
                client.get(&extract_url).send()
            );

            let summary_json = match sum_res {
                Ok(r) if r.status().is_success() => r.json::<serde_json::Value>().await.ok(),
                _ => None,
            };
            let full_extract = match ext_res {
                Ok(r) if r.status().is_success() => r
                    .json::<serde_json::Value>()
                    .await
                    .ok()
                    .and_then(|j| {
                        j.pointer("/query/pages/0/extract")
                            .and_then(|v| v.as_str())
                            .map(|s| trim_wiki_extract(s, 4800))
                    }),
                _ => None,
            };

            if let Some(json) = summary_json {
                let title = json
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or(raw_slug)
                    .to_string();
                let description = json
                    .get("description")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let short_extract = json
                    .get("extract")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let thumbnail = json
                    .pointer("/thumbnail/source")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let best_extract = match full_extract {
                    Some(long) if long.len() > short_extract.len() => long,
                    _ => short_extract,
                };
                if !best_extract.is_empty() {
                    return Ok(LinkPreviewData {
                        url: clean_url,
                        domain,
                        title,
                        description,
                        extract: best_extract,
                        thumbnail,
                        source_kind: "wikipedia".to_string(),
                    });
                }
            } else if let Some(long) = full_extract {
                if !long.is_empty() {
                    let decoded_title = urlencoding::decode(raw_slug)
                        .map(|s| s.replace('_', " "))
                        .unwrap_or_else(|_| raw_slug.replace('_', " "));
                    return Ok(LinkPreviewData {
                        url: clean_url,
                        domain,
                        title: decoded_title,
                        description: None,
                        extract: long,
                        thumbnail: None,
                        source_kind: "wikipedia".to_string(),
                    });
                }
            }
        }
    }

    // 2. Hacker News item API
    if clean_url.contains("news.ycombinator.com/item?id=") {
        if let Some(id_part) = clean_url
            .split("id=")
            .nth(1)
            .map(|s| s.split('&').next().unwrap_or(s))
        {
            let api_url = format!("https://hn.algolia.com/api/v1/items/{}", id_part);
            if let Ok(resp) = client.get(&api_url).send().await {
                if resp.status().is_success() {
                    if let Ok(json) = resp.json::<serde_json::Value>().await {
                        let author = json
                            .get("author")
                            .and_then(|v| v.as_str())
                            .map(|a| format!("@{}", a));
                        let title = json
                            .get("title")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string())
                            .unwrap_or_else(|| {
                                author
                                    .as_ref()
                                    .map(|a| format!("Comment by {}", a))
                                    .unwrap_or_else(|| "Hacker News Discussion".to_string())
                            });
                        let raw_text = json.get("text").and_then(|v| v.as_str()).unwrap_or("");
                        let extract: String = decode_html_entities_plain(raw_text)
                            .lines()
                            .map(|l| l.split_whitespace().collect::<Vec<_>>().join(" "))
                            .filter(|l| !l.is_empty())
                            .collect::<Vec<_>>()
                            .join("\n\n")
                            .chars()
                            .take(2500)
                            .collect();
                        return Ok(LinkPreviewData {
                            url: clean_url,
                            domain,
                            title,
                            description: author.map(|a| format!("Discussion · {}", a)),
                            extract: if extract.is_empty() {
                                "Open thread on Hacker News.".to_string()
                            } else {
                                extract
                            },
                            thumbnail: None,
                            source_kind: "discussion".to_string(),
                        });
                    }
                }
            }
        }
    }

    // 3. Generic lightweight HTML metadata + multi-paragraph scrollable preview
    let resp = client
        .get(&clean_url)
        .header("Accept", "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8")
        .send()
        .await
        .map_err(|e| format!("Preview request failed: {}", e))?;

    let html_text = resp
        .text()
        .await
        .map_err(|e| format!("Failed reading preview body: {}", e))?;
    let doc = Html::parse_document(&html_text);

    let meta_content = |selector_str: &str| -> Option<String> {
        let sel = Selector::parse(selector_str).ok()?;
        let el = doc.select(&sel).next()?;
        let val = el.value().attr("content")?.trim();
        if val.is_empty() {
            None
        } else {
            Some(val.to_string())
        }
    };

    let title = meta_content(r#"meta[property="og:title"]"#)
        .or_else(|| {
            Selector::parse("title").ok().and_then(|sel| {
                let t = doc
                    .select(&sel)
                    .next()?
                    .text()
                    .collect::<Vec<_>>()
                    .join(" ")
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ");
                if t.is_empty() { None } else { Some(t) }
            })
        })
        .unwrap_or_else(|| domain.clone());

    let description = meta_content(r#"meta[property="og:description"]"#)
        .or_else(|| meta_content(r#"meta[name="description"]"#));

    let thumbnail = meta_content(r#"meta[property="og:image"]"#)
        .and_then(|img| resolve_href(&img, &clean_url));

    let body_paras: Option<String> = Selector::parse("article p, main p, p")
        .ok()
        .and_then(|sel| {
            let mut paras = Vec::new();
            let mut total = 0usize;
            for p in doc.select(&sel) {
                let txt = p
                    .text()
                    .collect::<Vec<_>>()
                    .join(" ")
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ");
                if txt.len() >= 45 && !paras.contains(&txt) {
                    if total + txt.len() > 3600 && !paras.is_empty() {
                        break;
                    }
                    total += txt.len() + 2;
                    paras.push(txt);
                    if paras.len() >= 10 {
                        break;
                    }
                }
            }
            if paras.is_empty() {
                None
            } else {
                Some(paras.join("\n\n"))
            }
        });

    let extract = body_paras
        .or_else(|| description.clone())
        .unwrap_or_else(|| format!("Web page on {}", domain));

    Ok(LinkPreviewData {
        url: clean_url,
        domain,
        title,
        description,
        extract,
        thumbnail,
        source_kind: "web".to_string(),
    })
}
