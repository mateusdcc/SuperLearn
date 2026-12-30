import { expect, test, type Page } from "@playwright/test";
import type { useInvestigationStore } from "../src/store/useInvestigationStore";

type Store = typeof useInvestigationStore;
const wikiUrl = "https://en.wikipedia.org/wiki/Bipolar_disorder";
const paperUrl = "https://europepmc.org/article/MED/12345";

async function live<T>(page: Page, fn: (store: Store) => T): Promise<T> {
  return page.evaluate(async (code) => {
    const path = "/src/store/useInvestigationStore.ts";
    const loaded = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === path);
    const { useInvestigationStore: store } = await import(loaded?.name ?? path);
    return new Function("store", `return (${code})(store)`)(store);
  }, fn.toString());
}

async function setup(page: Page) {
  const searches: string[] = [];
  const aiCalls: Array<{ messages: { content: string }[] }> = [];
  await page.route(/wikipedia\.org\/w\/api\.php/, async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("action") === "parse") {
      await route.fulfill({ json: { parse: { title: "Bipolar disorder", text: "<p>Genetic liability and environmental factors may both contribute to bipolar disorder risk. This overview discusses associations and limitations.</p>" } } });
    } else {
      searches.push(url.searchParams.get("srsearch") || "");
      await route.fulfill({ json: { query: { search: [{ pageid: 123, title: "Bipolar disorder", snippet: "Genetic and environmental factors." }] } } });
    }
  });
  await page.route(/ebi\.ac\.uk\/europepmc\/webservices\/rest\/search/, async (route) => {
    await route.fulfill({ json: { resultList: { result: [{
      id: "12345", source: "MED", title: "Gene-environment interactions in bipolar disorder",
      abstractText: "This review describes evidence for genetic susceptibility and environmental associations, without establishing individual causality.",
      authorString: "A Researcher", firstPublicationDate: "2024-01-01",
    }] } } });
  });
  await page.route(/api\.crossref\.org\/works/, (route) => route.fulfill({ json: { message: { items: [] } } }));
  await page.route("**/v1/chat/completions", async (route) => {
    aiCalls.push(route.request().postDataJSON());
    await route.fulfill({
      contentType: "text/event-stream",
      body: 'data: ' + JSON.stringify({ choices: [{ delta: { content: "## Evidence overview\n\nGenetic and environmental factors contribute to risk. [S1]" } }] }) + '\n\ndata: [DONE]\n\n',
      headers: { "access-control-allow-origin": "*" },
    });
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.locator(".react-flow__pane").waitFor();
  await live(page, (store) => {
    const state = store.getState();
    state.createVaultFolder("AI research test");
    state.setRightPanelOpen(false);
    state.setSubgoalsHudOpen(false);
    state.updateAppSettings({
      wikipediaLanguages: ["en"],
      searchEnabledProviders: { wikipedia: true, openalex: false, semanticScholar: false, books: false, arxiv: false, literature: true, web: false },
    });
    state.updateCliSettings({ mode: "endpoint", endpoint: "http://localhost:1420/v1", modelOverride: "mock" });
  });
  return { searches, aiCalls };
}

async function newChat(page: Page) {
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder(/Search commands/).fill("New Chat Node");
  await page.getByRole("option", { name: /New Chat Node/ }).click();
  return page.locator(".react-flow__node-chatCard").first();
}

test("slash research obtains external evidence, stores an ordered stack, navigates citations and persists", async ({ page }) => {
  const { searches, aiCalls } = await setup(page);
  const chat = await newChat(page);
  const input = chat.getByRole("textbox", { name: "Chat prompt", exact: true });
  await input.fill("/");
  await expect(chat.getByRole("listbox", { name: "AI skills" })).toBeVisible();
  await chat.getByRole("option", { name: /\/research/ }).click();
  await expect(input).toHaveValue("/research ");
  await input.fill("/research Explain gene-environment relationships in bipolar disorder");
  await chat.getByRole("button", { name: "Send Chat prompt" }).click();
  const stack = page.locator(".react-flow__node-stackCard").first();
  await expect(stack).toBeVisible({ timeout: 20_000 });
  await expect(chat.getByRole("heading", { name: "Evidence overview" })).toBeVisible();
  await expect(chat.getByRole("heading", { name: "Retrieved sources" })).toBeVisible();
  const snapshot = await live(page, (store) => {
    const session = store.getState().getActiveSession();
    const stack = session.archives.find((item) => item.stack)!;
    return { id: stack.id, members: stack.memberIds.map((id) => session.sources.find((src) => src.id === id)), active: stack.stack?.activeMemberId };
  });
  expect(snapshot.members.map((item) => item?.url)).toEqual(["", wikiUrl, paperUrl]);
  expect(snapshot.active).toBe(snapshot.members[0]?.id);
  expect(snapshot.members[0]?.chat?.contextIds).toEqual(snapshot.members.slice(1).map((item) => item?.id));
  expect(searches[0]).toContain("gene-environment relationships");
  expect(aiCalls[0].messages[1].content).toContain(paperUrl);
  expect(aiCalls[0].messages[1].content).toContain("individual causality");
  await expect(chat.getByText("S1", { exact: true })).toBeVisible();
  await chat.getByText("1. Bipolar disorder", { exact: true }).click();
  await expect.poll(() => live(page, (store) => {
    const s = store.getState().getActiveSession();
    const stack = s.archives.find((a) => a.stack)!;
    return s.sources.find((source) => source.id === stack.stack?.activeMemberId)?.url;
  })).toBe(wikiUrl);
  await stack.getByRole("button", { name: "Previous stack card" }).click();
  await expect(chat.getByRole("heading", { name: "Evidence overview" })).toBeVisible();
  await page.reload();
  await expect(page.getByTestId(`stack-note-${snapshot.id}`)).toBeVisible();
  await expect(page.locator(".react-flow__node-chatCard").getByRole("heading", { name: "Retrieved sources" })).toBeVisible();
});

test("AI helper appends external cards without an AI provider and skips duplicates", async ({ page }) => {
  const { aiCalls } = await setup(page);
  await live(page, (store) => store.getState().updateCliSettings({ mode: "offline" }));
  await page.keyboard.press("ControlOrMeta+j");
  const dialog = page.getByTestId("ai-canvas-command-dialog");
  await expect(dialog).toBeVisible();
  const input = dialog.getByTestId("ai-canvas-command-input");
  await input.fill("Add sources on the biology of bipolarity so that I can read");
  await dialog.getByRole("button", { name: "Run", exact: true }).click();
  await expect(dialog.getByText("Appended 2 new reading sources to this canvas.")).toBeVisible();
  expect(aiCalls).toHaveLength(0);
  const urls = await live(page, (store) => store.getState().getActiveSession().sources.map((s) => s.url));
  expect(urls).toEqual([wikiUrl, paperUrl]);
  await dialog.getByRole("button", { name: "Run", exact: true }).click();
  await expect(dialog.getByText("All discovered sources are already on this canvas.")).toBeVisible();
  expect(await live(page, (store) => store.getState().getActiveSession().sources.length)).toBe(2);
});

test("papers restricts results to scholarly sources and explain does not search", async ({ page }) => {
  const { searches, aiCalls } = await setup(page);
  const chat = await newChat(page);
  await chat.getByRole("textbox", { name: "Chat prompt", exact: true }).fill("/papers bipolar disorder");
  await chat.getByRole("button", { name: "Send Chat prompt" }).click();
  await expect(chat.getByRole("heading", { name: "Retrieved sources" })).toBeVisible({ timeout: 20_000 });
  expect(await live(page, (store) => store.getState().getActiveSession().sources.filter((src) => src.url).map((src) => src.url))).toEqual([paperUrl]);
  const count = searches.length;
  await chat.getByRole("button", { name: "Edit Chat prompt" }).click();
  await chat.getByRole("textbox", { name: "Chat prompt", exact: true }).fill("/explain genetic association");
  await chat.getByRole("button", { name: "Send Chat prompt" }).click();
  await expect.poll(() => aiCalls.length).toBe(2);
  await expect(chat.getByRole("heading", { name: "Retrieved sources" })).toHaveCount(0);
  expect(searches.length).toBe(count);
  expect(aiCalls[1].messages[0].content).toContain("no external research was performed");
});


test("research preserves discovered sources when AI is offline, and palette opens source helper", async ({ page }) => {
  await setup(page);
  await live(page, (store) => store.getState().updateCliSettings({ mode: "offline" }));
  const chat = await newChat(page);
  await chat.getByRole("textbox", { name: "Chat prompt", exact: true }).fill("/research bipolar disorder");
  await chat.getByRole("button", { name: "Send Chat prompt" }).click();
  await expect(chat.getByRole("heading", { name: "Research materials" })).toBeVisible({ timeout: 20_000 });
  expect(await live(page, (store) => store.getState().getActiveSession().archives.find((a) => a.stack)?.memberIds.length)).toBe(3);
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder(/Search commands/).fill("AI: Add Research Sources");
  await page.getByRole("option", { name: /AI: Add Research Sources/ }).click();
  await expect(page.getByTestId("ai-canvas-command-input")).toHaveValue("Add sources on ");
});
