use crate::domain::models::{
    ClippedArticle, EnabledWebProviders, LinkPreviewData, SearchResultItem, SentenceMatchItem,
    SentenceSourceConfig,
};
use crate::kernel::KernelState;
use tauri::State;

#[tauri::command]
pub async fn search_web_sources(
    kernel: State<'_, KernelState>,
    query: String,
    source_filter: String,
    wikipedia_languages: Option<Vec<String>>,
    max_results: Option<usize>,
    enabled_providers: Option<EnabledWebProviders>,
) -> Result<Vec<SearchResultItem>, String> {
    kernel
        .research
        .search_web_sources(
            query,
            source_filter,
            wikipedia_languages,
            max_results,
            enabled_providers,
        )
        .await
}

#[tauri::command]
pub async fn search_sentences_in_context(
    kernel: State<'_, KernelState>,
    query: String,
    wikipedia_languages: Option<Vec<String>>,
    max_results: Option<usize>,
    sources: Option<SentenceSourceConfig>,
) -> Result<Vec<SentenceMatchItem>, String> {
    kernel
        .research
        .search_sentences_in_context(query, wikipedia_languages, max_results, sources)
        .await
}

#[tauri::command]
pub async fn fetch_url_article(
    kernel: State<'_, KernelState>,
    url: String,
) -> Result<ClippedArticle, String> {
    kernel.research.fetch_url_article(url).await
}

#[tauri::command]
pub async fn fetch_link_preview(
    kernel: State<'_, KernelState>,
    url: String,
) -> Result<LinkPreviewData, String> {
    kernel.research.fetch_link_preview(url).await
}
