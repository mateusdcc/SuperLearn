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
    if html.trim().is_empty() {
        return plain_fallback.to_string();
    }
    let mut out = html.to_string();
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

    // Strip any remaining HTML tags cleanly
    let mut stripped = String::with_capacity(out.len());
    let mut in_tag = false;
    for ch in out.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => stripped.push(ch),
            _ => {}
        }
    }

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
    let final_md = lines.join("\n").trim().to_string();
    if final_md.is_empty() {
        plain_fallback.to_string()
    } else {
        final_md
    }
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
    fn converts_simple_html_to_markdown() {
        let md = html_to_markdown_simple("<h2>Heading</h2><p>Hello <strong>world</strong></p>", "");
        assert!(md.contains("## Heading"));
        assert!(md.contains("**world**"));
    }
}
