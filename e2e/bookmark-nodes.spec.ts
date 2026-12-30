import { expect, test, type Page } from "@playwright/test";
import type { useInvestigationStore } from "../src/store/useInvestigationStore";

type Store = typeof useInvestigationStore;
const storePath = "/src/store/useInvestigationStore.ts";
async function live<T>(page: Page, fn: (store: Store) => T): Promise<T> {
  return page.evaluate(async ({ code, path }) => {
    const loaded = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === path);
    const { useInvestigationStore: store } = await import(loaded?.name ?? path);
    return new Function("store", `return (${code})(store)`)(store);
  }, { code: fn.toString(), path: storePath });
}

async function setup(page: Page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.locator(".react-flow__pane").waitFor();
  return live(page, (store) => {
    const state = store.getState();
    const caseId = state.createVaultFolder("Bookmark origin");
    state.setRightPanelOpen(false);
    state.setSubgoalsHudOpen(false);
    const note = state.createFieldNote("Reference material", undefined, { x: 160, y: 100 });
    state.updateFieldNote(note.id, { html: "<p>Initial version of the note.</p>" });
    return { caseId, id: note.id };
  });
}

async function command(page: Page, label: string) {
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder(/Search commands/).fill(label);
  await page.getByRole("option", { name: new RegExp(label, "i") }).click();
}

test("bookmarks a node by right-click; moves the shelf and drags a live reference into another canvas", async ({ page }) => {
  const origin = await setup(page);
  const original = page.locator(`.react-flow__node[data-id="${origin.id}"]`);
  await original.locator("[data-node-header]").click({ button: "right" });
  await page.getByRole("menu", { name: "Canvas context menu" }).getByText("Bookmark node", { exact: true }).click();
  const shelf = page.getByTestId("bookmark-tray");
  const item = shelf.getByRole("button", { name: "Place bookmark: Reference material" });
  await expect(item).toBeVisible();
  // Move the floating shelf independently of the canvas.
  const before = (await shelf.boundingBox())!;
  const handle = (await page.getByTestId("bookmark-tray-handle").boundingBox())!;
  await page.mouse.move(handle.x + 20, handle.y + 10);
  await page.mouse.down();
  await page.mouse.move(handle.x - 150, handle.y + 100, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => (await shelf.boundingBox())!.y).toBeGreaterThan(before.y + 50);
  const moved = (await shelf.boundingBox())!;
  const dest = await live(page, (store) => store.getState().createVaultFolder("Bookmark destination"));
  await expect(original).toHaveCount(0);
  await expect(item).toBeVisible();
  const itemBox = (await item.boundingBox())!;
  const paneBox = (await page.locator(".react-flow__pane").boundingBox())!;
  await page.mouse.move(itemBox.x + 25, itemBox.y + itemBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(paneBox.x + paneBox.width * 0.35, paneBox.y + paneBox.height * 0.6, { steps: 15 });
  await page.mouse.up();
  const bookmark = page.locator("[data-bookmark-node=true]");
  await expect(bookmark).toHaveCount(1);
  await expect(bookmark).toContainText("Reference material");
  await expect(bookmark).toHaveAttribute("data-symlink-target-id", origin.id);
  expect(await live(page, (store) => ({ notes: store.getState().getActiveSession().notes.length, links: store.getState().getActiveSession().symlinks.length }))).toEqual({ notes: 0, links: 1 });

  // Shelf persists, and jumping from a reference takes us back to the actual original.
  await page.reload();
  await expect(bookmark).toBeVisible();
  await expect(item).toBeVisible();
  await expect.poll(async () => Math.abs((await shelf.boundingBox())!.y - moved.y)).toBeLessThan(2);
  await bookmark.getByRole("button", { name: "Go to original bookmark node" }).click();
  await expect(original).toBeVisible();
  await expect.poll(() => live(page, (store) => store.getState().selectedCanvasIds)).toEqual([origin.id]);
  await live(page, (store) => {
    const state = store.getState();
    const note = state.getActiveSession().notes[0];
    state.updateFieldNote(note.id, { title: "Updated reference", html: "<p>Updated live context, not the old copy.</p>" });
    const newCase = state.createVaultFolder("Moved original");
    state.moveItemToFolder("note", note.id, state.cases.find((c) => c.title === "Bookmark origin")!.id, newCase, null);
    state.selectCase(state.cases.find((c) => c.title === "Bookmark destination")!.id);
  });
  await expect(bookmark).toContainText("Updated reference");
  const updatedItem = shelf.getByRole("button", { name: "Place bookmark: Updated reference" });
  await expect(updatedItem).toBeVisible();

  const aiCalls: Array<{ messages: { content: string }[] }> = [];
  await page.route("**/v1/chat/completions", async (route) => {
    aiCalls.push(route.request().postDataJSON());
    await route.fulfill({ contentType: "text/event-stream",
      body: 'data: ' + JSON.stringify({ choices: [{ delta: { content: "## Live bookmark answer" } }] }) + '\n\ndata: [DONE]\n\n' });
  });
  await live(page, (store) => {
    const state = store.getState();
    state.updateCliSettings({ mode: "endpoint", endpoint: "http://localhost:1420/v1", modelOverride: "mock" });
  });
  await command(page, "New Chat Node");
  const chat = page.locator(".react-flow__node-chatCard").first();
  await expect(chat).toBeVisible();
  await live(page, (store) => {
    const state = store.getState();
    const session = state.getActiveSession();
    const chat = session.sources.find((src) => src.chat)!;
    const chatLayout = session.cardLayouts[chat.id];
    state.updateCardLayout(session.symlinks[0].id, { x: chatLayout.x - 300, y: chatLayout.y + 65 });
  });
  await command(page, "Fit All Cards in View");
  const from = bookmark.locator('.react-flow__handle[data-handleid="right"]');
  const to = chat.locator('.react-flow__handle[data-handleid="left"]');
  await expect(from).toBeVisible();
  await expect(to).toBeVisible();
  // Wait for both ports to be directly reachable after fitting the board.
  await from.hover();
  await to.hover();
  const fromBox = (await from.boundingBox())!;
  const toBox = (await to.boundingBox())!;
  await page.mouse.move(fromBox.x + fromBox.width / 2, fromBox.y + fromBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(toBox.x + toBox.width / 2, toBox.y + toBox.height / 2, { steps: 15 });
  await page.mouse.up();
  await expect.poll(() => live(page, (store) => store.getState().getActiveSession().edges.length)).toBe(1);
  await chat.getByRole("textbox", { name: "Chat prompt", exact: true }).fill("Summarize this bookmark");
  await chat.getByRole("button", { name: "Send Chat prompt" }).click();
  await expect(chat.getByRole("heading", { name: "Live bookmark answer" })).toBeVisible();
  expect(aiCalls[0].messages[1].content).toContain("Updated live context, not the old copy.");
  expect(aiCalls[0].messages[1].content).not.toContain("Initial version");

  // Unbookmarking does not remove an existing reference or its connection.
  await updatedItem.hover();
  await shelf.getByRole("button", { name: "Unbookmark Updated reference" }).click();
  await expect(updatedItem).toHaveCount(0);
  await expect(bookmark).toContainText("Updated reference");
  expect(await live(page, (store) => store.getState().getActiveSession().edges.length)).toBe(1);
  await bookmark.getByRole("button", { name: "Remove bookmark reference" }).click();
  await expect(bookmark).toHaveCount(0);
  expect(await live(page, (store) => store.getState().sessions[store.getState().cases.find((c) => c.title === "Moved original")!.id].notes.length)).toBe(1);
  expect(await live(page, (store) => store.getState().activeCaseId)).toBe(dest);
});

test("bookmark actions are accessible from the command palette and rebindable, broken refs show a warning", async ({ page }) => {
  const origin = await setup(page);
  const original = page.locator(`.react-flow__node[data-id="${origin.id}"]`);
  await original.locator("[data-node-header]").click();
  await command(page, "Toggle Bookmark on Selected Node");
  const shelf = page.getByTestId("bookmark-tray");
  await expect(shelf.getByTestId("bookmark-item")).toHaveCount(1);
  const expanded = (await shelf.boundingBox())!;
  await command(page, "Toggle Bookmark Shelf");
  await expect(shelf.getByTestId("bookmark-item")).toHaveCount(0);
  expect((await shelf.boundingBox())!.width).toBe(expanded.width);
  expect((await shelf.boundingBox())!.x).toBeCloseTo(expanded.x, 0);
  await shelf.getByRole("button", { name: "Expand bookmarks" }).click();
  await expect(shelf.getByTestId("bookmark-item")).toHaveCount(1);
  expect((await shelf.boundingBox())!.width).toBe(expanded.width);
  expect((await shelf.boundingBox())!.x).toBeCloseTo(expanded.x, 0);
  await page.keyboard.press("ControlOrMeta+,");
  const settings = page.getByTestId("obsidian-settings-dialog");
  await settings.getByRole("button", { name: "Hotkeys", exact: true }).click();
  await settings.getByRole("button", { name: "Rebind Place Bookmark Reference", exact: true }).click();
  await page.keyboard.press("Alt+KeyB");
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();
  await page.keyboard.press("Alt+KeyB");
  const bookmark = page.locator("[data-bookmark-node=true]");
  await expect(bookmark).toHaveCount(1);
  await live(page, (store) => {
    const state = store.getState();
    state.deleteFieldNote(state.getActiveSession().notes[0].id);
  });
  await expect(shelf.getByTestId("bookmark-item")).toHaveCount(0);
  await expect(bookmark).toContainText("Original node missing");
  await expect(bookmark.getByRole("button", { name: "Go to original bookmark node" })).toBeDisabled();
});

test("graph and section nodes can be bookmarked and placed as references", async ({ page }) => {
  await setup(page);
  await live(page, (store) => {
    const state = store.getState();
    state.deleteFieldNote(state.getActiveSession().notes[0].id);
    const graph = state.createGraphNode({ x: 100, y: 100 });
    state.updateGraphNode(graph.id, { title: "Graph data" });
    state.createGroupFromSelection([], "My section", {x: 800, y: 100});
  });
  await command(page, "Fit All Cards in View");
  const graph = page.getByTestId("graph-node");
  await graph.locator("[data-node-header]").click({ button: "right" });
  await page.getByRole("menu", { name: "Canvas context menu" }).getByText("Bookmark node", { exact: true }).click();
  const shelf = page.getByTestId("bookmark-tray");
  await shelf.getByRole("button", { name: "Place bookmark: Graph data" }).click();
  await expect(page.locator("[data-bookmark-node=true][data-symlink-target-kind=graph]")).toBeVisible();
  const group = page.locator(".react-flow__node-sectionGroup").first();
  await group.click({ button: "right", position: { x: 25, y: 35 } });
  await page.getByRole("menu", { name: "Canvas context menu" }).getByText("Bookmark node", { exact: true }).click();
  await shelf.getByRole("button", { name: "Place bookmark: My section" }).click();
  await expect(page.locator("[data-bookmark-node=true][data-symlink-target-kind=group]")).toBeVisible();
});
