use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchResultItem {
    pub id: String,
    pub title: String,
    pub url: String,
    pub snippet: String,
    pub source_kind: String, // "wikipedia" | "arxiv" | "openalex" | "semantic_scholar" | "books" | "searxng" | "web"
    pub domain: String,
    pub authors: Option<String>,
    pub published: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pdf_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub citation_count: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub doi: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub venue: Option<String>,
    #[serde(default)]
    pub open_access: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tldr: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub openalex_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PaperCitationsResponse {
    pub paper_title: String,
    pub paper_url: String,
    pub doi: Option<String>,
    pub openalex_id: Option<String>,
    pub citation_count: Option<u64>,
    pub references: Vec<SearchResultItem>,
    pub citations: Vec<SearchResultItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArticleLink {
    pub title: String,
    pub url: String,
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
    #[serde(default)]
    pub wiki_complete: bool,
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

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct EnabledWebProviders {
    pub wikipedia: Option<bool>,
    pub arxiv: Option<bool>,
    pub openalex: Option<bool>,
    pub semantic_scholar: Option<bool>,
    pub books: Option<bool>,
    pub web: Option<bool>,
    pub searxng_url: Option<String>,
    pub use_jina_reader: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SentenceSourceConfig {
    pub wikipedia: Option<bool>,
    pub hacker_news: Option<bool>,
    pub reddit: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CliProviderInfo {
    pub id: String,
    pub name: String,
    pub binary: String,
    pub resolved_path: Option<String>,
    pub available: bool,
    pub version: Option<String>,
    pub models: Vec<String>,
    #[serde(skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub model_reasoning: std::collections::BTreeMap<String, Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_model: Option<String>,
    pub description: String,
    pub invocation_hint: String,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiPromptImage {
    pub label: String,
    pub data_url: String,
}

impl std::fmt::Debug for AiPromptImage {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.debug_struct("AiPromptImage").field("label", &self.label).finish_non_exhaustive()
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct CliPromptRequest {
    pub provider_id: String,
    pub prompt: String,
    #[serde(default)]
    pub images: Vec<AiPromptImage>,
    pub system_prompt: Option<String>,
    pub model: Option<String>,
    pub reasoning_effort: Option<String>,
    pub custom_command: Option<String>,
    pub timeout_secs: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CliPromptResponse {
    pub ok: bool,
    pub provider_id: String,
    pub output: String,
    pub stderr: String,
    pub duration_ms: u64,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultRegistryEntry {
    pub id: String,
    pub name: String,
    pub path: String,
    pub last_opened_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct VaultRegistry {
    pub active_vault_id: Option<String>,
    pub vaults: Vec<VaultRegistryEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedNote {
    #[serde(default)]
    pub math_renderer: Option<String>,
    pub id: String,
    pub title: String,
    pub body: String,
    pub color: Option<String>,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedFolder {
    pub name: String,
    pub notes: Vec<ImportedNote>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultLoadResult {
    pub vault: VaultRegistryEntry,
    pub workspace_json: Option<String>,
    pub config_json: Option<String>,
    pub imported_folders: Vec<ImportedFolder>,
    pub is_new_empty: bool,
}
