use chrono::Utc;
use reqwest::Client;
use scraper::{ElementRef, Html, Node, Selector};
use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchResultItem {
    pub id: String,
    pub title: String,
    pub url: String,
    pub snippet: String,
    pub source_kind: String, // "wikipedia" | "arxiv" | "web"
    pub domain: String,
    pub authors: Option<String>,
    pub published: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClippedArticle {
    pub title: String,
    pub url: String,
    pub domain: String,
    pub source_kind: String,
    pub excerpt: String,
    pub markdown: String,
    pub word_count: usize,
    pub fetched_at: String,
    pub outbound_links: Vec<ArticleLink>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArticleLink {
    pub title: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SentenceMatchItem {
    pub id: String,
    pub query: String,
    pub sentence: String,
    pub source_title: String,
    pub author: Option<String>,
    pub source_kind: String, // "discussion" | "community" | "wikipedia" | "corpus"
    pub domain: String,
    pub url: String,
    pub published: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LinkPreviewData {
    pub url: String,
    pub domain: String,
    pub title: String,
    pub description: Option<String>,
    pub extract: String,
    pub thumbnail: Option<String>,
    pub source_kind: String, // "wikipedia" | "discussion" | "web"
}

fn http_client() -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("SuperLearn-ResearchBrowser/0.2 (Desktop Spatial Research Workbench)")
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {}", e))
}

fn extract_domain(url: &str) -> String {
    url.split("://")
        .nth(1)
        .unwrap_or(url)
        .split('/')
        .next()
        .unwrap_or("web")
        .trim_start_matches("www.")
        .to_string()
}

fn extract_origin(url: &str) -> String {
    if let Some(idx) = url.find("://") {
        let rest = &url[idx + 3..];
        let host = rest.split('/').next().unwrap_or("");
        format!("{}://{}", &url[..idx], host)
    } else {
        String::new()
    }
}

fn resolve_href(href: &str, base_url: &str) -> Option<String> {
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
        return Some(format!("{}{}", origin, trimmed));
    }
    if let Some(last_slash) = base_url.rfind('/') {
        return Some(format!("{}/{}", &base_url[..last_slash], trimmed));
    }
    Some(format!("{}/{}", origin, trimmed))
}

fn strip_html_tags(input: &str) -> String {
    let doc = Html::parse_fragment(input);
    doc.root_element()
        .text()
        .collect::<Vec<_>>()
        .join(" ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn render_inline_markdown(
    el: ElementRef,
    base_url: &str,
    wiki_only_links: bool,
    links_out: &mut Vec<ArticleLink>,
) -> String {
    let mut buf = String::new();
    for child in el.children() {
        match child.value() {
            Node::Text(t) => {
                buf.push_str(t);
            }
            Node::Element(elem) => {
                let Some(child_ref) = ElementRef::wrap(child) else {
                    continue;
                };
                let tag = elem.name();
                // Skip citation footnotes like [1], edit brackets, style/script tags
                if matches!(tag, "sup" | "style" | "script" | "noscript" | "svg") {
                    continue;
                }
                if let Some(cls) = elem.attr("class") {
                    if cls.contains("mw-editsection")
                        || cls.contains("reference")
                        || cls.contains("noprint")
                    {
                        continue;
                    }
                }
                match tag {
                    "a" => {
                        let text = child_ref
                            .text()
                            .collect::<Vec<_>>()
                            .join("")
                            .split_whitespace()
                            .collect::<Vec<_>>()
                            .join(" ");
                        if text.is_empty() {
                            continue;
                        }
                        let href = elem.attr("href").unwrap_or("");
                        let resolved = resolve_href(href, base_url);
                        let is_valid_wiki = resolved
                            .as_deref()
                            .map(|u| {
                                u.contains("wikipedia.org/wiki/")
                                    && !u.contains("/wiki/File:")
                                    && !u.contains("/wiki/Help:")
                                    && !u.contains("/wiki/Special:")
                                    && !u.contains("/wiki/Wikipedia:")
                                    && !u.contains("/wiki/Category:")
                                    && !u.contains("/wiki/Template:")
                                    && !u.contains("/wiki/Talk:")
                                    && !u.contains("/wiki/Portal:")
                            })
                            .unwrap_or(false);

                        if let Some(url) = resolved {
                            if !wiki_only_links || is_valid_wiki {
                                let clean_text = text.replace('[', "(").replace(']', ")");
                                if links_out.len() < 40
                                    && clean_text.len() >= 3
                                    && !links_out.iter().any(|l| l.url == url)
                                {
                                    links_out.push(ArticleLink {
                                        title: clean_text.clone(),
                                        url: url.clone(),
                                    });
                                }
                                buf.push_str(&format!("[{}]({})", clean_text, url));
                            } else {
                                buf.push_str(&text);
                            }
                        } else {
                            buf.push_str(&text);
                        }
                    }
                    "strong" | "b" => {
                        let inner =
                            render_inline_markdown(child_ref, base_url, wiki_only_links, links_out);
                        if !inner.trim().is_empty() {
                            buf.push_str(&format!("**{}**", inner.trim()));
                        }
                    }
                    "em" | "i" => {
                        let inner =
                            render_inline_markdown(child_ref, base_url, wiki_only_links, links_out);
                        if !inner.trim().is_empty() {
                            buf.push_str(&format!("*{}*", inner.trim()));
                        }
                    }
                    "code" => {
                        let txt = child_ref.text().collect::<Vec<_>>().join("");
                        if !txt.trim().is_empty() {
                            buf.push_str(&format!("`{}`", txt.trim()));
                        }
                    }
                    _ => {
                        let inner =
                            render_inline_markdown(child_ref, base_url, wiki_only_links, links_out);
                        buf.push_str(&inner);
                    }
                }
            }
            _ => {}
        }
    }
    buf.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn sanitize_wiki_lang(raw: &str) -> Option<String> {
    let clean: String = raw
        .trim()
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_lowercase() || *c == '-')
        .take(12)
        .collect();
    if clean.len() >= 2 {
        Some(clean)
    } else {
        None
    }
}

fn normalize_wiki_langs(raw: Option<Vec<String>>) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(list) = raw {
        for item in list {
            if let Some(clean) = sanitize_wiki_lang(&item) {
                if !out.contains(&clean) {
                    out.push(clean);
                }
            }
        }
    }
    if out.is_empty() {
        out.push("en".to_string());
    }
    out
}

fn extract_wiki_lang_from_url(url: &str) -> String {
    if let Ok(parsed) = reqwest::Url::parse(url) {
        if let Some(host) = parsed.host_str() {
            if let Some(prefix) = host.strip_suffix(".wikipedia.org") {
                if let Some(clean) = sanitize_wiki_lang(prefix) {
                    return clean;
                }
            }
        }
    }
    "en".to_string()
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnabledWebProviders {
    pub wikipedia: Option<bool>,
    pub arxiv: Option<bool>,
    pub web: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SentenceSourceConfig {
    pub wikipedia: Option<bool>,
    pub hacker_news: Option<bool>,
    pub reddit: Option<bool>,
}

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

fn extract_xml_tag(block: &str, tag: &str) -> Option<String> {
    let open_prefix = format!("<{}", tag);
    let close = format!("</{}>", tag);
    let start_idx = block.find(&open_prefix)?;
    let after_open = &block[start_idx..];
    let gt_idx = after_open.find('>')?;
    let content_start = start_idx + gt_idx + 1;
    let end_idx = block[content_start..].find(&close)? + content_start;
    let raw = block[content_start..end_idx].trim();
    Some(
        raw.replace("&amp;", "&")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&#39;", "'")
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" "),
    )
}

fn extract_all_xml_tags(block: &str, tag: &str) -> Vec<String> {
    let mut results = Vec::new();
    let mut cursor = block;
    let open_prefix = format!("<{}", tag);
    let close = format!("</{}>", tag);
    while let Some(start) = cursor.find(&open_prefix) {
        let rest = &cursor[start..];
        let Some(gt) = rest.find('>') else { break };
        let inner = &rest[gt + 1..];
        let Some(end) = inner.find(&close) else { break };
        let val = inner[..end]
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        if !val.is_empty() {
            results.push(val);
        }
        cursor = &inner[end + close.len()..];
    }
    results
}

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

        out.push(SearchResultItem {
            id: format!("arxiv-{}", idx),
            title,
            url: id_url.replace("http://", "https://"),
            snippet: short_summary,
            source_kind: "arxiv".to_string(),
            domain: "arxiv.org".to_string(),
            authors,
            published,
        });
    }
    out
}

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
        });
    }

    items
}

pub async fn search_web_sources(
    query: String,
    source_filter: String,
    wikipedia_languages: Option<Vec<String>>,
    max_results: Option<usize>,
    enabled_providers: Option<EnabledWebProviders>,
) -> Result<Vec<SearchResultItem>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }

    let langs = normalize_wiki_langs(wikipedia_languages);
    let limit = max_results.unwrap_or(8).clamp(4, 24);
    let allow_wiki = enabled_providers
        .as_ref()
        .and_then(|p| p.wikipedia)
        .unwrap_or(true);
    let allow_arxiv = enabled_providers
        .as_ref()
        .and_then(|p| p.arxiv)
        .unwrap_or(true);
    let allow_web = enabled_providers
        .as_ref()
        .and_then(|p| p.web)
        .unwrap_or(true);

    let client = http_client()?;
    let results = match source_filter.as_str() {
        "wikipedia" => {
            if allow_wiki {
                search_wikipedia(&client, trimmed, &langs, limit).await
            } else {
                Vec::new()
            }
        }
        "arxiv" => {
            if allow_arxiv {
                search_arxiv(&client, trimmed, limit).await
            } else {
                Vec::new()
            }
        }
        "web" => {
            if allow_web {
                search_duckduckgo(&client, trimmed, limit).await
            } else {
                Vec::new()
            }
        }
        _ => {
            let wiki_fut = async {
                if allow_wiki {
                    search_wikipedia(&client, trimmed, &langs, limit).await
                } else {
                    Vec::new()
                }
            };
            let arxiv_fut = async {
                if allow_arxiv {
                    search_arxiv(&client, trimmed, limit).await
                } else {
                    Vec::new()
                }
            };
            let web_fut = async {
                if allow_web {
                    search_duckduckgo(&client, trimmed, limit).await
                } else {
                    Vec::new()
                }
            };
            let (wiki, arxiv, web) = tokio::join!(wiki_fut, arxiv_fut, web_fut);
            let mut merged = Vec::new();
            let max_len = wiki.len().max(arxiv.len()).max(web.len());
            for i in 0..max_len {
                if let Some(item) = wiki.get(i) {
                    merged.push(item.clone());
                }
                if let Some(item) = web.get(i) {
                    merged.push(item.clone());
                }
                if let Some(item) = arxiv.get(i) {
                    merged.push(item.clone());
                }
            }
            merged.truncate(limit * 2);
            merged
        }
    };

    Ok(results)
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
    let mut total_chars = 0usize;
    let max_chars = 16_000usize;

    for el in doc.select(&block_sel) {
        if total_chars >= max_chars {
            break;
        }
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
            total_chars += line.len() + 4;
        } else if tag == "h3" {
            md_lines.push(format!("### {}", line));
            md_lines.push(String::new());
            total_chars += line.len() + 5;
        } else if tag == "li" {
            if line.len() < 8 {
                continue;
            }
            md_lines.push(format!("- {}", line));
            total_chars += line.len() + 2;
        } else if tag == "blockquote" {
            md_lines.push(format!("> {}", line));
            md_lines.push(String::new());
            total_chars += line.len() + 3;
        } else {
            if line.len() < 25 {
                continue;
            }
            if first_para.is_empty() {
                first_para = strip_html_tags(&el.inner_html()).chars().take(280).collect();
            }
            md_lines.push(line.clone());
            md_lines.push(String::new());
            total_chars += line.len();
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

pub async fn fetch_url_article(url: String) -> Result<ClippedArticle, String> {
    let clean_url = url.trim().to_string();
    if !clean_url.starts_with("http://") && !clean_url.starts_with("https://") {
        return Err("URL must start with http:// or https://".to_string());
    }

    let client = http_client()?;

    if clean_url.contains("wikipedia.org/wiki/") {
        if let Some(wiki) = fetch_wikipedia_rich(&client, &clean_url).await {
            return Ok(wiki);
        }
    }

    if clean_url.contains("arxiv.org/abs/") || clean_url.contains("arxiv.org/pdf/") {
        if let Some(paper) = fetch_arxiv_clean(&client, &clean_url).await {
            return Ok(paper);
        }
    }

    let resp = client
        .get(&clean_url)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch URL: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("HTTP error {} while fetching {}", resp.status(), clean_url));
    }

    let html = resp
        .text()
        .await
        .map_err(|e| format!("Failed to read response body: {}", e))?;

    let doc = Html::parse_document(&html);

    let title = Selector::parse("title")
        .ok()
        .and_then(|s| doc.select(&s).next())
        .map(|el| {
            el.text()
                .collect::<Vec<_>>()
                .join(" ")
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
        })
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| extract_domain(&clean_url));

    let root_selectors = ["article", "main", "[role='main']", ".content", "#content", "body"];
    let mut blocks: Vec<String> = Vec::new();
    let mut outbound_links: Vec<ArticleLink> = Vec::new();

    let content_sel = Selector::parse("h1, h2, h3, h4, p, li, pre, blockquote").unwrap();

    let mut chosen_root = None;
    for sel_str in root_selectors {
        if let Ok(sel) = Selector::parse(sel_str) {
            if let Some(el) = doc.select(&sel).next() {
                chosen_root = Some(el);
                break;
            }
        }
    }

    let mut total_chars = 0usize;
    let max_chars = 16_000usize;
    let mut first_para = String::new();

    if let Some(root) = chosen_root {
        for node in root.select(&content_sel) {
            if total_chars >= max_chars {
                break;
            }
            let tag = node.value().name();
            if tag == "pre" {
                let raw = node.text().collect::<Vec<_>>().join("");
                if !raw.trim().is_empty() {
                    let formatted = format!("```\n{}\n```", raw.trim());
                    total_chars += formatted.len();
                    blocks.push(formatted);
                    blocks.push(String::new());
                }
                continue;
            }

            let text = render_inline_markdown(node, &clean_url, false, &mut outbound_links);
            if text.len() < 12 && tag == "p" {
                continue;
            }
            if text.is_empty() {
                continue;
            }

            let formatted = match tag {
                "h1" | "h2" => format!("## {}", text),
                "h3" => format!("### {}", text),
                "h4" => format!("#### {}", text),
                "li" => format!("- {}", text),
                "blockquote" => format!("> {}", text),
                _ => {
                    if first_para.is_empty() {
                        first_para = strip_html_tags(&node.inner_html()).chars().take(280).collect();
                    }
                    text
                }
            };

            total_chars += formatted.len();
            blocks.push(formatted);
            blocks.push(String::new());
        }
    }

    let markdown = blocks.join("\n").trim().to_string();
    let word_count = markdown.split_whitespace().count();

    Ok(ClippedArticle {
        title,
        domain: extract_domain(&clean_url),
        url: clean_url,
        source_kind: "web".to_string(),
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

fn decode_html_entities_plain(raw: &str) -> String {
    let with_breaks = raw
        .replace("<p>", "\n")
        .replace("</p>", "\n")
        .replace("<br>", "\n")
        .replace("<br/>", "\n")
        .replace("<br />", "\n");
    let stripped = Html::parse_fragment(&with_breaks)
        .root_element()
        .text()
        .collect::<Vec<_>>()
        .join(" ");
    stripped
        .replace("&#x27;", "'")
        .replace("&#39;", "'")
        .replace("&quot;", "\"")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&#x2F;", "/")
        .replace('\u{00a0}', " ")
}

fn clean_sentence_text(raw: &str) -> String {
    let mut parts = Vec::new();
    for tok in raw.split_whitespace() {
        let low = tok.to_lowercase();
        if low.starts_with("http://") || low.starts_with("https://") || low.starts_with("www.") {
            continue;
        }
        parts.push(tok);
    }
    let joined = parts.join(" ");
    joined
        .trim_matches(|c: char| matches!(c, '>' | ' ' | '\t' | '\n' | '\r'))
        .to_string()
}

pub fn extract_matching_sentences(
    raw_text: &str,
    query: &str,
    max_per_doc: usize,
) -> Vec<String> {
    let needle = query.trim().to_lowercase();
    if needle.len() < 2 {
        return Vec::new();
    }

    let plain = decode_html_entities_plain(raw_text);
    let mut sentences = Vec::new();

    for paragraph in plain.split('\n') {
        let trimmed_para = paragraph.trim();
        if trimmed_para.len() < 20 {
            continue;
        }
        // Split cleanly into sentences while preserving punctuation
        let mut current = String::new();
        let chars: Vec<char> = trimmed_para.chars().collect();
        let len = chars.len();
        for i in 0..len {
            let ch = chars[i];
            current.push(ch);
            let is_ender = matches!(ch, '.' | '!' | '?');
            let next_is_boundary = i + 1 >= len || chars[i + 1].is_whitespace();
            if is_ender && next_is_boundary {
                let lower_cur = current.to_lowercase();
                let is_abbrev = lower_cur.ends_with("e.g.")
                    || lower_cur.ends_with("i.e.")
                    || lower_cur.ends_with("dr.")
                    || lower_cur.ends_with("mr.")
                    || lower_cur.ends_with("ms.")
                    || lower_cur.ends_with("vs.")
                    || lower_cur.ends_with("etc.");
                if !is_abbrev {
                    let cleaned = clean_sentence_text(&current);
                    if cleaned.len() >= 24 && cleaned.len() <= 360 {
                        if cleaned.to_lowercase().contains(&needle) {
                            sentences.push(cleaned);
                            if sentences.len() >= max_per_doc {
                                return sentences;
                            }
                        }
                    }
                    current.clear();
                }
            }
        }
        if !current.trim().is_empty() {
            let cleaned = clean_sentence_text(&current);
            if cleaned.len() >= 24
                && cleaned.len() <= 360
                && cleaned.to_lowercase().contains(&needle)
            {
                sentences.push(cleaned);
                if sentences.len() >= max_per_doc {
                    return sentences;
                }
            }
        }
    }

    sentences
}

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

pub async fn search_sentences_in_context(
    query: String,
    wikipedia_languages: Option<Vec<String>>,
    max_results: Option<usize>,
    sources: Option<SentenceSourceConfig>,
) -> Result<Vec<SentenceMatchItem>, String> {
    let trimmed = query.trim();
    if trimmed.len() < 2 {
        return Ok(Vec::new());
    }
    let langs = normalize_wiki_langs(wikipedia_languages);
    let total_cap = max_results.unwrap_or(24).clamp(6, 50);
    let allow_hn = sources.as_ref().and_then(|s| s.hacker_news).unwrap_or(true);
    let allow_reddit = sources.as_ref().and_then(|s| s.reddit).unwrap_or(true);
    let allow_wiki = sources.as_ref().and_then(|s| s.wikipedia).unwrap_or(true);

    let client = http_client()?;
    let hn_fut = async {
        if allow_hn {
            search_hn_sentences(&client, trimmed).await
        } else {
            Vec::new()
        }
    };
    let reddit_fut = async {
        if allow_reddit {
            search_reddit_sentences(&client, trimmed).await
        } else {
            Vec::new()
        }
    };
    let wiki_fut = async {
        if allow_wiki {
            search_wikipedia_sentences(&client, trimmed, &langs).await
        } else {
            Vec::new()
        }
    };
    let (hn, reddit, wiki) = tokio::join!(hn_fut, reddit_fut, wiki_fut);

    let mut merged: Vec<SentenceMatchItem> = Vec::new();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();

    fn push_unique(
        merged: &mut Vec<SentenceMatchItem>,
        seen: &mut std::collections::HashSet<String>,
        item: SentenceMatchItem,
    ) {
        let key = item
            .sentence
            .to_lowercase()
            .chars()
            .filter(|c| c.is_alphanumeric() || c.is_whitespace())
            .collect::<String>();
        if key.len() >= 20 && seen.insert(key) {
            merged.push(item);
        }
    }

    let human_cap = if allow_wiki {
        (total_cap * 3 / 4).max(4)
    } else {
        total_cap
    };
    let max_human = hn.len().max(reddit.len());
    for i in 0..max_human {
        if let Some(item) = hn.get(i) {
            push_unique(&mut merged, &mut seen, item.clone());
        }
        if let Some(item) = reddit.get(i) {
            push_unique(&mut merged, &mut seen, item.clone());
        }
        if merged.len() >= human_cap {
            break;
        }
    }
    for item in wiki {
        if merged.len() >= total_cap {
            break;
        }
        push_unique(&mut merged, &mut seen, item);
    }

    Ok(merged)
}

fn trim_wiki_extract(raw: &str, max_chars: usize) -> String {
    let mut out = Vec::new();
    let mut total = 0usize;
    for line in raw.lines() {
        let t = line.trim();
        if t.is_empty() {
            continue;
        }
        let lower = t.to_lowercase();
        if lower == "== see also =="
            || lower == "== references =="
            || lower == "== external links =="
            || lower == "== notes =="
            || lower == "== further reading =="
        {
            break;
        }
        if total + t.len() > max_chars && !out.is_empty() {
            break;
        }
        total += t.len() + 2;
        out.push(t);
    }
    out.join("\n\n")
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_natural_sentences_containing_target_word() {
        let sample = "<p>Many patients describe depression as sadness. However, true anhedonia feels like complete emotional flatness even during good events! See https://example.com/ref for more.</p><p>E.g. clinicians ask about anticipatory anhedonia directly.</p>";
        let found = extract_matching_sentences(sample, "anhedonia", 3);
        assert_eq!(found.len(), 2);
        assert!(found[0].contains("anhedonia"));
        assert!(!found[0].contains("https://"));
        assert!(found[1].contains("anticipatory anhedonia"));
    }
}
