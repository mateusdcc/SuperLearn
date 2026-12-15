use crate::domain::models::ArticleLink;
use crate::kernel::http::resolve_href;
use scraper::{ElementRef, Html, Node};

pub fn strip_html_tags(input: &str) -> String {
    let doc = Html::parse_fragment(input);
    doc.root_element()
        .text()
        .collect::<Vec<_>>()
        .join(" ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn render_inline_markdown(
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

pub fn sanitize_wiki_lang(raw: &str) -> Option<String> {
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

pub fn normalize_wiki_langs(raw: Option<Vec<String>>) -> Vec<String> {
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

pub fn extract_wiki_lang_from_url(url: &str) -> String {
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


pub fn extract_xml_tag(block: &str, tag: &str) -> Option<String> {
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

pub fn extract_all_xml_tags(block: &str, tag: &str) -> Vec<String> {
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


pub fn decode_html_entities_plain(raw: &str) -> String {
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

pub fn clean_sentence_text(raw: &str) -> String {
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


pub fn trim_wiki_extract(raw: &str, max_chars: usize) -> String {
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

