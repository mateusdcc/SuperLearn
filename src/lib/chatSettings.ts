import type { ChatSettings } from "@/types/investigation";

export const DEFAULT_AI_ENDPOINT = "http://127.0.0.1:11434/v1";

export const DEFAULT_CHAT_SETTINGS: ChatSettings = {
  systemPrompt: "",
  contextCharacters: 28000,
  pdfPages: 40,
  maxOutputTokens: 4000,
  temperature: 0.3,
};

export function getChatSettings(settings?: Partial<ChatSettings>): ChatSettings {
  const merged = { ...DEFAULT_CHAT_SETTINGS, ...settings };
  const limit = (number: number, fallback: number, min: number, max: number) =>
    Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
  return {
    systemPrompt: typeof merged.systemPrompt === "string" ? merged.systemPrompt : "",
    contextCharacters: Math.round(limit(merged.contextCharacters, 28000, 1000, 200000)),
    pdfPages: Math.round(limit(merged.pdfPages, 40, 1, 300)),
    maxOutputTokens: Math.round(limit(merged.maxOutputTokens, 4000, 128, 32000)),
    temperature: limit(merged.temperature, 0.3, 0, 2),
  };
}

export function getAiEndpoint(value: string) {
  const url = new URL(value.trim());
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.username || url.password || url.hash || url.search ||
      (url.protocol !== "https:" && !(local && url.protocol === "http:"))) {
    throw new Error("Use an HTTPS model endpoint or a local HTTP endpoint without credentials in the URL.");
  }
  url.pathname = url.pathname.replace(/\/+$/, "");
  if (!url.pathname.endsWith("/chat/completions")) url.pathname += "/chat/completions";
  return url.href;
}

export const getChatEndpoint = getAiEndpoint;
