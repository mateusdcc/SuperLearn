export const CHAT_SKILLS = [
  { id: "chatResearch", command: "/research", description: "Search external sources and cite them" },
  { id: "chatPapers", command: "/papers", description: "Find and synthesize scholarly papers" },
  { id: "chatExplain", command: "/explain", description: "Explain using general knowledge, without web search" },
] as const;
export type ChatSkill = typeof CHAT_SKILLS[number];

export function parseChatSkill(prompt: string) {
  const match = /^\s*(\/[^\s]+)(?:\s+|$)/.exec(prompt);
  const skill = CHAT_SKILLS.find(({ command }) => command === match?.[1].toLowerCase());
  return { skill, text: skill ? prompt.slice(match![0].length).trim() : prompt };
}


let sourcePromptQueued = false;
export function queueAiSourcePrompt() { sourcePromptQueued = true; }
export function consumeAiSourcePrompt() {
  const prompt = sourcePromptQueued ? "Add sources on " : "";
  sourcePromptQueued = false;
  return prompt;
}
