use crate::domain::models::{ArticleLink, ClippedArticle, PaperCitationsResponse, SearchResultItem};
use crate::kernel::http::extract_domain;
use crate::kernel::BoxFuture;
use crate::plugins::research::{ArticleFetcher, SearchContext, SearchProvider};
use chrono::Utc;
use reqwest::Client;
use serde_json::Value;

/// Reconstruct plain text from OpenAlex's inverted abstract index `{ "word": [pos1, pos2] }`.
pub fn reconstruct_inverted_abstract(inverted: &Value) -> Option<String> {
    let obj = inverted.as_object()?;
    if obj.is_empty() {
        return None;
    }
    let mut pairs: Vec<(usize, &str)> = Vec::new();
    for (word, positions) in obj {
        if let Some(arr) = positions.as_array() {
            for pos in arr {
                if let Some(idx) = pos.as_u64() {
                    pairs.push((idx as usize, word.as_str()));
                }
            }
        }
    }
    if pairs.is_empty() {
        return None;
    }
    pairs.sort_by_key(|(idx, _)| *idx);
    let text = pairs
        .into_iter()
        .map(|(_, word)| word)
        .collect::<Vec<_>>()
        .join(" ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

pub fn extract_openalex_short_id(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_end_matches('/');
    let seg = trimmed.rsplit('/').next()?;
    let upper = seg.to_ascii_uppercase();
    if upper.starts_with('W') && upper.len() >= 4 && upper[1..].chars().all(|c| c.is_ascii_digit()) {
        Some(upper)
    } else {
        None
    }
}

fn clean_doi(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let stripped = trimmed
        .strip_prefix("https://doi.org/")
        .or_else(|| trimmed.strip_prefix("http://doi.org/"))
        .or_else(|| trimmed.strip_prefix("https://dx.doi.org/"))
        .or_else(|| trimmed.strip_prefix("doi:"))
        .unwrap_or(trimmed)
        .trim();
    if stripped.contains('/') && stripped.len() >= 5 {
        Some(stripped.to_string())
    } else {
        None
    }
}

pub fn parse_openalex_work_to_result(work: &Value, idx: usize) -> Option<SearchResultItem> {
    let title = work
        .get("display_name")
        .or_else(|| work.get("title"))
        .and_then(|v| v.as_str())
        .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|s| !s.is_empty())?;

    let raw_id = work.get("id").and_then(|v| v.as_str()).unwrap_or("");
    let short_id = extract_openalex_short_id(raw_id);
    let doi = work
        .get("doi")
        .and_then(|v| v.as_str())
        .and_then(clean_doi);

    let pdf_url = work
        .pointer("/best_oa_location/pdf_url")
        .or_else(|| work.pointer("/primary_location/pdf_url"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| s.starts_with("http://") || s.starts_with("https://"));

    let oa_url = work
        .pointer("/open_access/oa_url")
        .or_else(|| work.pointer("/best_oa_location/landing_page_url"))
        .or_else(|| work.pointer("/primary_location/landing_page_url"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| s.starts_with("http://") || s.starts_with("https://"));

    let is_oa = work
        .pointer("/open_access/is_oa")
        .and_then(|v| v.as_bool())
        .unwrap_or(pdf_url.is_some());

    let url = if let Some(ref wid) = short_id {
        format!("https://openalex.org/{}", wid)
    } else if let Some(ref link) = oa_url {
        link.clone()
    } else if let Some(ref d) = doi {
        format!("https://doi.org/{}", d)
    } else {
        return None;
    };

    let authors_vec: Vec<String> = work
        .get("authorships")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|a| a.pointer("/author/display_name").and_then(|v| v.as_str()))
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

    let published = work
        .get("publication_date")
        .and_then(|v| v.as_str())
        .map(|s| s.chars().take(10).collect::<String>())
        .or_else(|| {
            work.get("publication_year")
                .and_then(|v| v.as_i64())
                .map(|y| y.to_string())
        });

    let venue = work
        .pointer("/primary_location/source/display_name")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let citation_count = work.get("cited_by_count").and_then(|v| v.as_u64());

    let abstract_text = work
        .get("abstract_inverted_index")
        .and_then(reconstruct_inverted_abstract);

    let snippet = if let Some(abs) = abstract_text {
        abs.chars().take(320).collect()
    } else {
        let mut parts = Vec::new();
        if let Some(ref a) = authors {
            parts.push(a.clone());
        }
        if let Some(ref v) = venue {
            parts.push(v.clone());
        }
        if let Some(ref p) = published {
            parts.push(p.clone());
        }
        if let Some(c) = citation_count {
            parts.push(format!("{} citations", c));
        }
        parts.join(" · ")
    };

    let domain = oa_url
        .as_deref()
        .map(extract_domain)
        .unwrap_or_else(|| "openalex.org".to_string());

    Some(SearchResultItem {
        id: format!("openalex-{}", short_id.as_deref().unwrap_or(&idx.to_string())),
        title,
        url,
        snippet,
        source_kind: "openalex".to_string(),
        domain,
        authors,
        published,
        pdf_url,
        citation_count,
        doi,
        venue,
        open_access: is_oa,
        tldr: None,
        openalex_id: short_id,
    })
}

async fn search_openalex(client: &Client, query: &str, max_results: usize) -> Vec<SearchResultItem> {
    let encoded = urlencoding::encode(query);
    let per_page = max_results.clamp(3, 25);
    let url = format!(
        "https://api.openalex.org/works?search={}&per-page={}&select=id,display_name,doi,publication_year,publication_date,cited_by_count,open_access,best_oa_location,primary_location,authorships,abstract_inverted_index",
        encoded, per_page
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

    let Some(results) = json.get("results").and_then(|v| v.as_array()) else {
        return Vec::new();
    };

    results
        .iter()
        .enumerate()
        .filter_map(|(idx, work)| parse_openalex_work_to_result(work, idx))
        .collect()
}

async fn fetch_openalex_article(client: &Client, url: &str) -> Option<ClippedArticle> {
    let short_id = extract_openalex_short_id(url)?;
    let api_url = format!("https://api.openalex.org/works/{}", short_id);
    let resp = client
        .get(&api_url)
        .header("Accept", "application/json")
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let work: Value = resp.json().await.ok()?;
    let item = parse_openalex_work_to_result(&work, 0)?;

    let full_abstract = work
        .get("abstract_inverted_index")
        .and_then(reconstruct_inverted_abstract)
        .unwrap_or_else(|| "No abstract indexed by OpenAlex for this work.".to_string());

    let mut md = Vec::new();
    if let Some(ref authors) = item.authors {
        md.push(format!("**Authors:** {}", authors));
    }
    let mut meta_bits = Vec::new();
    if let Some(ref venue) = item.venue {
        meta_bits.push(format!("**Venue:** {}", venue));
    }
    if let Some(ref published) = item.published {
        meta_bits.push(format!("**Published:** {}", published));
    }
    if let Some(citations) = item.citation_count {
        meta_bits.push(format!("**Citations:** {}", citations));
    }
    if let Some(ref doi) = item.doi {
        meta_bits.push(format!("**DOI:** [{}](https://doi.org/{})", doi, doi));
    }
    if !meta_bits.is_empty() {
        md.push(meta_bits.join(" · "));
    }

    let mut outbound_links = Vec::new();
    if let Some(ref pdf) = item.pdf_url {
        md.push(format!("**Open-Access PDF:** [Download PDF]({})", pdf));
        outbound_links.push(ArticleLink {
            title: "Open-Access PDF".to_string(),
            url: pdf.clone(),
        });
    }
    if let Some(landing) = work
        .pointer("/primary_location/landing_page_url")
        .and_then(|v| v.as_str())
    {
        if landing.starts_with("http") {
            outbound_links.push(ArticleLink {
                title: "Publisher Landing Page".to_string(),
                url: landing.to_string(),
            });
        }
    }

    // Include key concepts/topics if indexed
    let topics: Vec<String> = work
        .get("topics")
        .or_else(|| work.get("concepts"))
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|t| t.get("display_name").and_then(|v| v.as_str()))
                .take(6)
                .map(|s| format!("`{}`", s))
                .collect()
        })
        .unwrap_or_default();
    if !topics.is_empty() {
        md.push(format!("**Topics:** {}", topics.join(" ")));
    }

    md.push(String::new());
    md.push("## Abstract".to_string());
    md.push(String::new());
    md.push(full_abstract.clone());

    let markdown = md.join("\n\n");
    let word_count = markdown.split_whitespace().count();
    let excerpt: String = full_abstract.chars().take(280).collect();

    Some(ClippedArticle {
        title: item.title,
        url: item.url,
        domain: "openalex.org".to_string(),
        source_kind: "openalex".to_string(),
        excerpt,
        markdown,
        word_count,
        fetched_at: Utc::now().to_rfc3339(),
        outbound_links,
        wiki_complete: false,
    })
}

async fn resolve_openalex_work(client: &Client, identifier: &str) -> Option<Value> {
    let trimmed = identifier.trim();
    if trimmed.is_empty() {
        return None;
    }

    // 1. Direct OpenAlex work URL or ID
    if let Some(short_id) = extract_openalex_short_id(trimmed) {
        let url = format!("https://api.openalex.org/works/{}", short_id);
        if let Ok(resp) = client.get(&url).send().await {
            if resp.status().is_success() {
                if let Ok(v) = resp.json::<Value>().await {
                    return Some(v);
                }
            }
        }
    }

    // 2. DOI or doi.org URL
    if let Some(doi) = clean_doi(trimmed) {
        if doi.starts_with("10.") {
            let url = format!(
                "https://api.openalex.org/works/https://doi.org/{}",
                urlencoding::encode(&doi)
            );
            if let Ok(resp) = client.get(&url).send().await {
                if resp.status().is_success() {
                    if let Ok(v) = resp.json::<Value>().await {
                        return Some(v);
                    }
                }
            }
        }
    }

    // 3. Fallback search by title/URL string
    let search_q = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
        .unwrap_or(trimmed);
    let url = format!(
        "https://api.openalex.org/works?search={}&per-page=1",
        urlencoding::encode(search_q)
    );
    let resp = client.get(&url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let json: Value = resp.json().await.ok()?;
    json.pointer("/results/0").cloned()
}

pub async fn fetch_openalex_citations(
    client: &Client,
    identifier: &str,
    limit: usize,
) -> Result<PaperCitationsResponse, String> {
    let work = resolve_openalex_work(client, identifier)
        .await
        .ok_or_else(|| "Could not find this paper in OpenAlex".to_string())?;

    let short_id = work
        .get("id")
        .and_then(|v| v.as_str())
        .and_then(extract_openalex_short_id)
        .ok_or_else(|| "OpenAlex record missing work ID".to_string())?;

    let paper_title = work
        .get("display_name")
        .or_else(|| work.get("title"))
        .and_then(|v| v.as_str())
        .unwrap_or("Untitled Paper")
        .to_string();
    let paper_url = format!("https://openalex.org/{}", short_id);
    let doi = work.get("doi").and_then(|v| v.as_str()).and_then(clean_doi);
    let citation_count = work.get("cited_by_count").and_then(|v| v.as_u64());

    let capped = limit.clamp(4, 20);

    // Fetch cited-by works (most cited first)
    let citing_url = format!(
        "https://api.openalex.org/works?filter=cites:{}&sort=cited_by_count:desc&per-page={}&select=id,display_name,doi,publication_year,publication_date,cited_by_count,open_access,best_oa_location,primary_location,authorships,abstract_inverted_index",
        short_id, capped
    );

    // Fetch referenced works (foundational papers this work cites)
    let ref_ids: Vec<String> = work
        .get("referenced_works")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().and_then(extract_openalex_short_id))
                .take(capped)
                .collect()
        })
        .unwrap_or_default();

    let refs_url = if ref_ids.is_empty() {
        None
    } else {
        Some(format!(
            "https://api.openalex.org/works?filter=openalex:{}&sort=cited_by_count:desc&per-page={}&select=id,display_name,doi,publication_year,publication_date,cited_by_count,open_access,best_oa_location,primary_location,authorships,abstract_inverted_index",
            ref_ids.join("|"),
            capped
        ))
    };

    let citing_fut = async {
        let resp = client.get(&citing_url).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let json: Value = resp.json().await.ok()?;
        let arr = json.get("results")?.as_array()?;
        Some(
            arr.iter()
                .enumerate()
                .filter_map(|(i, w)| parse_openalex_work_to_result(w, i))
                .collect::<Vec<_>>(),
        )
    };

    let refs_fut = async {
        let url = refs_url?;
        let resp = client.get(&url).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let json: Value = resp.json().await.ok()?;
        let arr = json.get("results")?.as_array()?;
        Some(
            arr.iter()
                .enumerate()
                .filter_map(|(i, w)| parse_openalex_work_to_result(w, i))
                .collect::<Vec<_>>(),
        )
    };

    let (citations_opt, references_opt) = tokio::join!(citing_fut, refs_fut);

    Ok(PaperCitationsResponse {
        paper_title,
        paper_url,
        doi,
        openalex_id: Some(short_id),
        citation_count,
        references: references_opt.unwrap_or_default(),
        citations: citations_opt.unwrap_or_default(),
    })
}

pub struct OpenAlexProvider;

impl SearchProvider for OpenAlexProvider {
    fn id(&self) -> &'static str {
        "openalex"
    }

    fn search<'a>(
        &'a self,
        client: &'a Client,
        ctx: &'a SearchContext,
    ) -> BoxFuture<'a, Vec<SearchResultItem>> {
        Box::pin(async move { search_openalex(client, &ctx.query, ctx.max_results).await })
    }
}

impl ArticleFetcher for OpenAlexProvider {
    fn can_handle(&self, url: &str) -> bool {
        url.contains("openalex.org/W") || url.contains("openalex.org/w")
    }

    fn fetch<'a>(
        &'a self,
        client: &'a Client,
        url: &'a str,
    ) -> BoxFuture<'a, Option<ClippedArticle>> {
        Box::pin(async move { fetch_openalex_article(client, url).await })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reconstructs_inverted_abstract_in_word_order() {
        let inverted = json!({
            "Knowledge": [0],
            "spaces": [1],
            "model": [2],
            "human": [3],
            "competence": [4]
        });
        assert_eq!(
            reconstruct_inverted_abstract(&inverted).as_deref(),
            Some("Knowledge spaces model human competence")
        );
    }

    #[test]
    fn parses_openalex_work_with_pdf_and_citations() {
        let work = json!({
            "id": "https://openalex.org/W2012345678",
            "display_name": "Spaces for the Assessment of Knowledge",
            "doi": "https://doi.org/10.1016/S0020-7373(85)80031-6",
            "publication_year": 1985,
            "cited_by_count": 742,
            "open_access": { "is_oa": true, "oa_url": "https://example.edu/kst.pdf" },
            "best_oa_location": { "pdf_url": "https://example.edu/kst.pdf" },
            "primary_location": { "source": { "display_name": "Int. J. Man-Machine Studies" } },
            "authorships": [
                { "author": { "display_name": "Jean-Paul Doignon" } },
                { "author": { "display_name": "Jean-Claude Falmagne" } }
            ],
            "abstract_inverted_index": {
                "Formal": [0],
                "theory": [1],
                "of": [2],
                "knowledge": [3],
                "assessment.": [4]
            }
        });
        let item = parse_openalex_work_to_result(&work, 0).expect("parsed work");
        assert_eq!(item.title, "Spaces for the Assessment of Knowledge");
        assert_eq!(item.source_kind, "openalex");
        assert_eq!(item.citation_count, Some(742));
        assert_eq!(item.pdf_url.as_deref(), Some("https://example.edu/kst.pdf"));
        assert_eq!(item.openalex_id.as_deref(), Some("W2012345678"));
        assert_eq!(item.doi.as_deref(), Some("10.1016/S0020-7373(85)80031-6"));
        assert_eq!(item.snippet, "Formal theory of knowledge assessment.");
        assert!(item.open_access);
    }
}
