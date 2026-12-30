pub mod arxiv;
pub mod community;
pub mod duckduckgo;
pub mod generic_web;
pub mod html;
pub mod openalex;
pub mod openlibrary;
pub mod searxng;
pub mod semantic_scholar;
pub mod wikipedia;

use crate::domain::models::{
    ClippedArticle, EnabledWebProviders, LinkPreviewData, PaperCitationsResponse, SearchResultItem,
    SentenceMatchItem, SentenceSourceConfig,
};
use crate::kernel::http::http_client;
use crate::kernel::BoxFuture;
use crate::plugins::research::arxiv::ArxivProvider;
use crate::plugins::research::community::{HackerNewsSentenceProvider, RedditSentenceProvider};
use crate::plugins::research::duckduckgo::DuckDuckGoProvider;
use crate::plugins::research::generic_web::{
    fetch_generic_html_article, fetch_link_preview, fetch_remote_pdf,
};
use crate::plugins::research::html::normalize_wiki_langs;
use crate::plugins::research::openalex::{fetch_openalex_citations, OpenAlexProvider};
use crate::plugins::research::openlibrary::OpenLibraryProvider;
use crate::plugins::research::searxng::{normalize_searxng_base, SearXngProvider};
use crate::plugins::research::semantic_scholar::SemanticScholarProvider;
use crate::plugins::research::wikipedia::WikipediaProvider;
use reqwest::Client;
use std::collections::HashSet;
use std::sync::Arc;

#[derive(Debug, Clone)]
pub struct SearchContext {
    pub query: String,
    pub wiki_langs: Vec<String>,
    pub max_results: usize,
    pub searxng_url: Option<String>,
}

#[derive(Debug, Clone)]
pub struct SentenceContext {
    pub query: String,
    pub wiki_langs: Vec<String>,
    pub max_results: usize,
}

pub trait SearchProvider: Send + Sync {
    fn id(&self) -> &'static str;
    fn search<'a>(
        &'a self,
        client: &'a Client,
        ctx: &'a SearchContext,
    ) -> BoxFuture<'a, Vec<SearchResultItem>>;
}

pub trait SentenceProvider: Send + Sync {
    fn id(&self) -> &'static str;
    fn search_sentences<'a>(
        &'a self,
        client: &'a Client,
        ctx: &'a SentenceContext,
    ) -> BoxFuture<'a, Vec<SentenceMatchItem>>;
}

pub trait ArticleFetcher: Send + Sync {
    fn can_handle(&self, url: &str) -> bool;
    fn fetch<'a>(
        &'a self,
        client: &'a Client,
        url: &'a str,
    ) -> BoxFuture<'a, Option<ClippedArticle>>;
}

pub struct ResearchRegistry {
    search_providers: Vec<Arc<dyn SearchProvider>>,
    sentence_providers: Vec<Arc<dyn SentenceProvider>>,
    article_fetchers: Vec<Arc<dyn ArticleFetcher>>,
}

impl ResearchRegistry {
    pub fn new() -> Self {
        Self {
            search_providers: Vec::new(),
            sentence_providers: Vec::new(),
            article_fetchers: Vec::new(),
        }
    }

    pub fn register_search_provider(&mut self, provider: Arc<dyn SearchProvider>) {
        self.search_providers.push(provider);
    }

    pub fn register_sentence_provider(&mut self, provider: Arc<dyn SentenceProvider>) {
        self.sentence_providers.push(provider);
    }

    pub fn register_article_fetcher(&mut self, fetcher: Arc<dyn ArticleFetcher>) {
        self.article_fetchers.push(fetcher);
    }

    pub fn with_default_providers() -> Self {
        let mut reg = Self::new();
        reg.register_search_provider(Arc::new(WikipediaProvider));
        reg.register_search_provider(Arc::new(OpenAlexProvider));
        reg.register_search_provider(Arc::new(SemanticScholarProvider));
        reg.register_search_provider(Arc::new(OpenLibraryProvider));
        reg.register_search_provider(Arc::new(ArxivProvider));
        reg.register_search_provider(Arc::new(SearXngProvider));
        reg.register_search_provider(Arc::new(DuckDuckGoProvider));

        reg.register_sentence_provider(Arc::new(HackerNewsSentenceProvider));
        reg.register_sentence_provider(Arc::new(RedditSentenceProvider));
        reg.register_sentence_provider(Arc::new(WikipediaProvider));

        reg.register_article_fetcher(Arc::new(WikipediaProvider));
        reg.register_article_fetcher(Arc::new(OpenAlexProvider));
        reg.register_article_fetcher(Arc::new(OpenLibraryProvider));
        reg.register_article_fetcher(Arc::new(ArxivProvider));
        reg
    }

    pub async fn search_web_sources(
        &self,
        query: String,
        source_filter: String,
        wikipedia_languages: Option<Vec<String>>,
        max_results: Option<usize>,
        enabled_providers: Option<EnabledWebProviders>,
    ) -> Result<Vec<SearchResultItem>, String> {
        let trimmed = query.trim().to_string();
        if trimmed.is_empty() {
            return Ok(Vec::new());
        }
        let client = http_client()?;
        let langs = normalize_wiki_langs(wikipedia_languages);
        let limit = max_results.unwrap_or(8).clamp(4, 32);
        let allow_wiki = enabled_providers.as_ref().and_then(|p| p.wikipedia).unwrap_or(true);
        let allow_arxiv = enabled_providers.as_ref().and_then(|p| p.arxiv).unwrap_or(true);
        let allow_openalex = enabled_providers.as_ref().and_then(|p| p.openalex).unwrap_or(true);
        let allow_s2 = enabled_providers.as_ref().and_then(|p| p.semantic_scholar).unwrap_or(true);
        let allow_books = enabled_providers.as_ref().and_then(|p| p.books).unwrap_or(true);
        let allow_web = enabled_providers.as_ref().and_then(|p| p.web).unwrap_or(true);
        let searxng_url = enabled_providers
            .as_ref()
            .and_then(|p| p.searxng_url.as_deref())
            .and_then(normalize_searxng_base);

        let is_enabled = |id: &str| match id {
            "wikipedia" => allow_wiki,
            "arxiv" => allow_arxiv,
            "openalex" => allow_openalex,
            "semantic_scholar" => allow_s2,
            "books" => allow_books,
            "web" => allow_web,
            _ => true,
        };

        let active_providers: Vec<Arc<dyn SearchProvider>> = self
            .search_providers
            .iter()
            .filter(|p| {
                let id = p.id();
                if source_filter == "all" || source_filter == "harvest" {
                    is_enabled(id)
                } else if source_filter == "papers" {
                    matches!(id, "openalex" | "semantic_scholar" | "arxiv") && is_enabled(id)
                } else {
                    id == source_filter && is_enabled(id)
                }
            })
            .cloned()
            .collect();

        if active_providers.is_empty() {
            return Ok(Vec::new());
        }

        let per_provider_limit = if source_filter == "harvest" {
            limit.clamp(5, 10)
        } else if source_filter == "all" || source_filter == "papers" {
            ((limit + active_providers.len() - 1) / active_providers.len()).max(4)
        } else {
            limit
        };

        let ctx = SearchContext {
            query: trimmed,
            wiki_langs: langs,
            max_results: per_provider_limit,
            searxng_url,
        };

        let mut tasks = Vec::with_capacity(active_providers.len());
        for provider in active_providers {
            let c = client.clone();
            let q = ctx.clone();
            tasks.push(tokio::spawn(async move { provider.search(&c, &q).await }));
        }

        let mut buckets: Vec<Vec<SearchResultItem>> = Vec::with_capacity(tasks.len());
        for handle in tasks {
            if let Ok(items) = handle.await {
                buckets.push(items);
            }
        }

        let mut merged = Vec::new();
        let max_len = buckets.iter().map(|b| b.len()).max().unwrap_or(0);
        for i in 0..max_len {
            for bucket in &buckets {
                if let Some(item) = bucket.get(i) {
                    if !merged.iter().any(|existing: &SearchResultItem| existing.url == item.url) {
                        merged.push(item.clone());
                    }
                }
            }
        }
        Ok(merged)
    }

    pub async fn search_sentences_in_context(
        &self,
        query: String,
        wikipedia_languages: Option<Vec<String>>,
        max_results: Option<usize>,
        sources: Option<SentenceSourceConfig>,
    ) -> Result<Vec<SentenceMatchItem>, String> {
        let trimmed = query.trim().to_string();
        if trimmed.len() < 2 {
            return Ok(Vec::new());
        }
        let client = http_client()?;
        let langs = normalize_wiki_langs(wikipedia_languages);
        let limit = max_results.unwrap_or(24).clamp(6, 50);

        let allow_wiki = sources.as_ref().and_then(|s| s.wikipedia).unwrap_or(true);
        let allow_hn = sources.as_ref().and_then(|s| s.hacker_news).unwrap_or(true);
        let allow_reddit = sources.as_ref().and_then(|s| s.reddit).unwrap_or(true);

        let active: Vec<Arc<dyn SentenceProvider>> = self
            .sentence_providers
            .iter()
            .filter(|p| match p.id() {
                "wikipedia" => allow_wiki,
                "hackerNews" => allow_hn,
                "reddit" => allow_reddit,
                _ => true,
            })
            .cloned()
            .collect();

        let ctx = SentenceContext {
            query: trimmed,
            wiki_langs: langs,
            max_results: limit,
        };

        let mut tasks = Vec::with_capacity(active.len());
        for provider in active {
            let c = client.clone();
            let q = ctx.clone();
            tasks.push(tokio::spawn(async move {
                (provider.id(), provider.search_sentences(&c, &q).await)
            }));
        }

        let mut buckets: Vec<(&'static str, Vec<SentenceMatchItem>)> = Vec::new();
        for handle in tasks {
            if let Ok(pair) = handle.await {
                buckets.push(pair);
            }
        }

        let mut merged = Vec::new();
        let mut seen = HashSet::new();
        let max_len = buckets.iter().map(|(_, v)| v.len()).max().unwrap_or(0);
        for i in 0..max_len {
            if merged.len() >= limit {
                break;
            }
            for (_, items) in &buckets {
                if merged.len() >= limit {
                    break;
                }
                if let Some(item) = items.get(i) {
                    let key: String = item
                        .sentence
                        .to_lowercase()
                        .chars()
                        .filter(|c| c.is_alphanumeric() || c.is_whitespace())
                        .collect();
                    if key.len() >= 20 && seen.insert(key) {
                        merged.push(item.clone());
                    }
                }
            }
        }
        Ok(merged)
    }

    pub async fn fetch_url_article(
        &self,
        url: String,
        use_jina_reader: Option<bool>,
    ) -> Result<ClippedArticle, String> {
        let trimmed = url.trim().to_string();
        if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
            return Err("URL must start with http:// or https://".to_string());
        }
        let client = http_client()?;

        for fetcher in &self.article_fetchers {
            if fetcher.can_handle(&trimmed) {
                if let Some(article) = fetcher.fetch(&client, &trimmed).await {
                    return Ok(article);
                }
            }
        }

        fetch_generic_html_article(&client, &trimmed, use_jina_reader.unwrap_or(true)).await
    }

    pub async fn fetch_remote_pdf(&self, url: String) -> Result<Vec<u8>, String> {
        let client = http_client()?;
        fetch_remote_pdf(&client, &url).await
    }

    pub async fn fetch_paper_citations(
        &self,
        identifier: String,
        limit: Option<usize>,
    ) -> Result<PaperCitationsResponse, String> {
        let client = http_client()?;
        fetch_openalex_citations(&client, &identifier, limit.unwrap_or(10)).await
    }

    pub async fn fetch_link_preview(&self, url: String) -> Result<LinkPreviewData, String> {
        fetch_link_preview(url).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plugins::research::html::extract_matching_sentences;

    #[test]
    fn extracts_complete_matching_sentences() {
        let sample = "First unrelated sentence. In biology, an evolutionary trap occurs when a rapid environmental change causes an organism to make a maladaptive choice. Final note here.";
        let res = extract_matching_sentences(sample, "evolutionary trap", 2);
        assert_eq!(res.len(), 1);
        assert!(res[0].contains("evolutionary trap"));
    }

    #[test]
    fn default_registry_registers_all_providers() {
        let reg = ResearchRegistry::with_default_providers();
        assert_eq!(reg.search_providers.len(), 7);
        assert_eq!(reg.sentence_providers.len(), 3);
        assert_eq!(reg.article_fetchers.len(), 4);
    }
}
