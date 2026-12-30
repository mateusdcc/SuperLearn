use std::collections::{HashMap, HashSet};

pub fn sanitize_fs_name(raw: &str, fallback: &str) -> String {
    let cleaned: String = raw
        .trim()
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '-',
            c if c.is_control() => ' ',
            other => other,
        })
        .collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed = collapsed.trim_matches(|c| c == '.' || c == ' ' || c == '-');
    if trimmed.is_empty() {
        fallback.to_string()
    } else if trimmed.len() > 80 {
        trimmed.chars().take(80).collect::<String>().trim().to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn unique_fs_name(base: &str, ext: &str, used: &mut HashSet<String>) -> String {
    let mut candidate = format!("{}{}", base, ext);
    let mut counter = 2;
    while !used.insert(candidate.to_lowercase()) {
        candidate = format!("{} ({}){}", base, counter, ext);
        counter += 1;
    }
    candidate
}


pub fn parse_frontmatter(raw: &str) -> (HashMap<String, String>, String) {
    let mut meta = HashMap::new();
    let normalized = raw.replace("\r\n", "\n");
    if let Some(rest) = normalized.strip_prefix("---\n") {
        if let Some(end_idx) = rest.find("\n---\n") {
            let fm = &rest[..end_idx];
            let body = &rest[end_idx + 5..];
            for line in fm.lines() {
                if let Some((k, v)) = line.split_once(':') {
                    let key = k.trim().to_lowercase();
                    let val = v.trim().trim_matches('"').trim_matches('\'').to_string();
                    if !key.is_empty() {
                        meta.insert(key, val);
                    }
                }
            }
            return (meta, body.trim().to_string());
        }
    }
    (meta, normalized.trim().to_string())
}


pub fn html_to_markdown_simple(html: &str, plain_fallback: &str) -> String {
    // Native note tables are self-contained HTML blocks with typed columns and view settings.
    let mut parts = Vec::new();
    let mut rest = html;
    while let Some(start) = rest.find("<table data-note-table=\"") {
        let Some(end) = rest[start..].find("</table>").map(|end| start + end + "</table>".len()) else {
            break;
        };
        parts.push(convert_plain_html(&rest[..start]));
        parts.push(rest[start..end].to_string());
        rest = &rest[end..];
    }
    parts.push(convert_plain_html(rest));
    let result = parts.into_iter().filter(|part| !part.is_empty()).collect::<Vec<_>>().join("\n\n");
    if result.is_empty() { plain_fallback.to_string() } else { result }
}

fn convert_plain_html(html: &str) -> String {
    let mut out = preserve_passage_markup(html);
    // Preserve images in clean Markdown syntax with relative vault paths
    let mut result = String::new();
    let mut cursor = out.as_str();
    while let Some(img_start) = cursor.find("<img") {
        result.push_str(&cursor[..img_start]);
        let after = &cursor[img_start..];
        if let Some(tag_end) = after.find('>') {
            let tag = &after[..=tag_end];
            let src = extract_html_attr(tag, "data-vault-src")
                .or_else(|| extract_html_attr(tag, "src"))
                .unwrap_or_default();
            let clean_src = src
                .strip_prefix("slvault://localhost/")
                .unwrap_or(&src);
            let alt = extract_html_attr(tag, "alt").unwrap_or_default();
            if !clean_src.is_empty() {
                result.push_str(&format!("\n\n![{}]({})\n\n", alt, clean_src));
            }
            cursor = &after[tag_end + 1..];
        } else {
            break;
        }
    }
    result.push_str(cursor);
    out = result;

    // Convert basic block tags to readable markdown line breaks
    let replacements = [
        ("<h1>", "\n# "),
        ("</h1>", "\n\n"),
        ("<h2>", "\n## "),
        ("</h2>", "\n\n"),
        ("<h3>", "\n### "),
        ("</h3>", "\n\n"),
        ("<blockquote>", "\n> "),
        ("</blockquote>", "\n\n"),
        ("<p>", ""),
        ("</p>", "\n\n"),
        ("<br>", "\n"),
        ("<br/>", "\n"),
        ("<br />", "\n"),
        ("<li>", "- "),
        ("</li>", "\n"),
        ("<strong>", "**"),
        ("</strong>", "**"),
        ("<em>", "*"),
        ("</em>", "*"),
        ("<code>", "`"),
        ("</code>", "`"),
        ("<mark>", "=="),
        ("</mark>", "=="),
    ];
    for (from, to) in replacements {
        out = out.replace(from, to);
    }

    // Keep generated passage anchors while removing other HTML.
    let mut stripped = String::with_capacity(out.len());
    let mut rest = out.as_str();
    while let Some(start) = rest.find('<') {
        stripped.push_str(&rest[..start]);
        let tag = &rest[start..];
        if let Some(end) = tag.find('>') {
            if tag.starts_with("<!--sl:block:") || tag.starts_with("<!--sl:highlight:") {
                stripped.push_str(&tag[..=end]);
            }
            rest = &tag[end + 1..];
        } else {
            rest = tag;
            break;
        }
    }
    stripped.push_str(rest);

    let decoded = stripped
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&nbsp;", " ");

    // Collapse excessive blank lines
    let mut lines: Vec<&str> = Vec::new();
    let mut blank_run = 0;
    for line in decoded.lines() {
        if line.trim().is_empty() {
            blank_run += 1;
            if blank_run <= 1 {
                lines.push("");
            }
        } else {
            blank_run = 0;
            lines.push(line.trim_end());
        }
    }
    lines.join("\n").trim().to_string()
}

/// Keep durable links and anchors in the readable Markdown mirror of a vault note.
fn preserve_passage_markup(html: &str) -> String {
    let mut output = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(start) = rest.find('<') {
        output.push_str(&rest[..start]);
        let tag_rest = &rest[start..];
        let Some(end) = tag_rest.find('>') else {
            output.push_str(tag_rest);
            return output;
        };
        let tag = &tag_rest[..=end];
        let after = &tag_rest[end + 1..];
        if tag.starts_with("<span ") {
            if let Some(href) = extract_html_attr(tag, "data-passage-link") {
                if href.starts_with("superlearn://passage?") {
                    if let Some(close) = after.find("</span>") {
                        let label = after[..close].replace('[', "\\[").replace(']', "\\]");
                        let embed = extract_html_attr(tag, "data-passage-embed").as_deref() == Some("true");
                        if embed { output.push('!'); }
                        output.push_str(&format!("[{}]({})", label, href));
                        rest = &after[close + "</span>".len()..];
                        continue;
                    }
                }
            }
        }
        if let Some(id) = extract_html_attr(tag, "data-passage-block") {
            let name = tag[1..].split_whitespace().next().unwrap_or("");
            if matches!(name, "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "pre") {
                output.push_str(&format!("<!--sl:block:{}--><{}>", id, name));
            } else {
                output.push_str(tag);
            }
        } else if let Some(id) = extract_html_attr(tag, "data-passage-highlight") {
            output.push_str(&format!("<!--sl:highlight:{}--><mark>", id));
        } else {
            output.push_str(tag);
        }
        rest = after;
    }
    output.push_str(rest);
    output
}

fn extract_html_attr(tag: &str, attr_name: &str) -> Option<String> {
    let needle = format!("{}=\"", attr_name);
    let idx = tag.find(&needle)?;
    let rest = &tag[idx + needle.len()..];
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_passage_links_and_ids_in_markdown() {
        let html = r#"<p data-passage-block="block-1">Read <mark data-passage-highlight="hl-1">this</mark> <span data-passage-link="superlearn://passage?kind=pdf&amp;card=pdf-1" data-passage-embed="false">source</span></p>"#;
        assert_eq!(html_to_markdown_simple(html, ""), "<!--sl:block:block-1-->Read <!--sl:highlight:hl-1-->==this== [source](superlearn://passage?kind=pdf&card=pdf-1)");
    }

    #[test]
    fn sanitizes_filesystem_names() {
        assert_eq!(sanitize_fs_name("Hello / World: Test?", "fallback"), "Hello - World- Test");
        assert_eq!(sanitize_fs_name("   ...  ", "fallback"), "fallback");
    }

    #[test]
    fn parses_yaml_frontmatter() {
        let raw = "---\ntitle: Sample Note\ntags: [a, b]\n---\nBody text here.";
        let (meta, body) = parse_frontmatter(raw);
        assert_eq!(meta.get("title").map(String::as_str), Some("Sample Note"));
        assert_eq!(body.trim(), "Body text here.");
    }

    #[test]
    fn retains_note_tables_and_math_in_markdown() {
        let table = r#"<table data-note-table="{&quot;columns&quot;:[]}"><tbody><tr><td>A</td></tr></tbody></table>"#;
        let html = format!("<p>$x &lt; y$</p>{table}<p>End</p>");
        assert_eq!(html_to_markdown_simple(&html, ""), format!("$x < y$\n\n{table}\n\nEnd"));
    }

    #[test]
    fn converts_simple_html_to_markdown() {
        let md = html_to_markdown_simple("<h2>Heading</h2><p>Hello <strong>world</strong></p>", "");
        assert!(md.contains("## Heading"));
        assert!(md.contains("**world**"));
    }
}
