import { expect, test, type Page } from "@playwright/test";
import type { useInvestigationStore } from "../src/store/useInvestigationStore";

type Workspace = typeof useInvestigationStore;
const storeUrl = "/src/store/useInvestigationStore.ts";
const canvasMenu = (page: Page) => page.getByRole("menu", { name: "Canvas context menu" });
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);

async function setupBlankCanvas(page: Page, title: string) {
  await page.goto("/");
  await page.locator(".react-flow__pane").waitFor();
  await page.evaluate(
    async ({ url, folderTitle }) => {
      const loaded = performance
        .getEntriesByType("resource")
        .find((entry) => new URL(entry.name).pathname === url);
      const { useInvestigationStore: store }: { useInvestigationStore: Workspace } =
        await import(loaded?.name ?? url);
      const s = store.getState();
      s.createVaultFolder(folderTitle);
      s.setRightPanelOpen(false);
      s.setSubgoalsHudOpen(false);
    },
    { url: storeUrl, folderTitle: title }
  );
}

test("AI Canvas Command dialog does not crop Run, Done, or overlap the Close button", async ({
  page,
}) => {
  await setupBlankCanvas(page, "Anxiety Assessment");

  await page.evaluate(async (url) => {
    const loaded = performance
      .getEntriesByType("resource")
      .find((entry) => new URL(entry.name).pathname === url);
    const { useInvestigationStore: store }: { useInvestigationStore: Workspace } =
      await import(loaded?.name ?? url);
    store.getState().createFieldNote("Questionnaires", undefined, { x: 160, y: 140 });
  }, storeUrl);

  await page.locator(".react-flow__pane").click({ position: { x: 700, y: 400 } });
  await page.keyboard.press("ControlOrMeta+j");

  const dialog = page.getByTestId("ai-canvas-command-dialog");
  await expect(dialog).toBeVisible();

  const dialogBox = await dialog.boundingBox();
  const runBtn = dialog.getByRole("button", { name: "Run" });
  const closeBtn = dialog.getByRole("button", { name: "Close" });
  const providerBtn = dialog.getByTitle("Configure local AI CLI or endpoint");

  const runBox = await runBtn.boundingBox();
  const closeBox = await closeBtn.boundingBox();
  const providerBox = await providerBtn.boundingBox();

  expect(dialogBox && runBox && closeBox && providerBox).toBeTruthy();
  // Run button must sit completely inside dialog right boundary
  expect(runBox!.x + runBox!.width).toBeLessThanOrEqual(dialogBox!.x + dialogBox!.width - 4);
  // Provider button must NOT overlap the Close (X) button
  expect(providerBox!.x + providerBox!.width).toBeLessThanOrEqual(closeBox!.x + 1);

  await dialog
    .getByTestId("ai-canvas-command-input")
    .fill("Generate a flashcard stack of the key concepts");
  await runBtn.click();

  const doneBtn = dialog.getByRole("button", { name: "Done" });
  await expect(doneBtn).toBeVisible();
  const doneBox = await doneBtn.boundingBox();
  expect(doneBox).toBeTruthy();
  expect(doneBox!.x + doneBox!.width).toBeLessThanOrEqual(
    dialogBox!.x + dialogBox!.width - 4
  );
});

test("hides nodes via right-click, shows Hidden: True metadata, and reveals only while holding Command", async ({
  page,
}) => {
  await setupBlankCanvas(page, "Hidden Node Lab");

  const noteId = await page.evaluate(async (url) => {
    const loaded = performance
      .getEntriesByType("resource")
      .find((entry) => new URL(entry.name).pathname === url);
    const { useInvestigationStore: store }: { useInvestigationStore: Workspace } =
      await import(loaded?.name ?? url);
    const note = store
      .getState()
      .createFieldNote("Secret Synthesis", undefined, { x: 340, y: 180 });
    return note.id;
  }, storeUrl);

  const card = node(page, noteId);
  await expect(card).toBeVisible();

  // Right-click node -> Hide node
  await card.locator("[data-node-header]").click({ button: "right" });
  await canvasMenu(page).getByRole("menuitem", { name: "Hide node", exact: true }).click();

  // Node is no longer rendered on the canvas
  await expect(card).toHaveCount(0);

  // Check metadata displays Hidden: True in the note inspector
  await page.evaluate(
    async ({ url, id }) => {
      const loaded = performance
        .getEntriesByType("resource")
        .find((entry) => new URL(entry.name).pathname === url);
      const { useInvestigationStore: store }: { useInvestigationStore: Workspace } =
        await import(loaded?.name ?? url);
      store.getState().setSelectedItem({ type: "note", id });
      store.getState().setRightPanelOpen(true);
    },
    { url: storeUrl, id: noteId }
  );
  await expect(page.getByTestId("node-hidden-boolean-value")).toHaveText("True");

  // Close right panel and hold Command (Meta) to peek hidden node on canvas
  await page.getByTitle("Collapse panel").click();
  await expect(card).toHaveCount(0);

  await page.keyboard.down("Meta");
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("data-hidden-node", "true");
  await expect(page.getByTestId("hidden-peek-banner")).toContainText("1 hidden node");

  // Right-click while peeking, release Meta, and click Unhide node
  await card.locator("[data-node-header]").click({ button: "right" });
  await page.keyboard.up("Meta");
  await canvasMenu(page).getByRole("menuitem", { name: "Unhide node", exact: true }).click();

  // Node stays visible without holding Command and Hidden metadata is False
  await expect(card).toBeVisible();
  await expect(card).not.toHaveAttribute("data-hidden-node", "true");

  await card.getByRole("button", { name: /Edit in note sheet/ }).click();
  await expect(page.getByTestId("node-hidden-boolean-value")).toHaveText("False");
});

test("customizes right-click context menu options hierarchically with base inheritance and child overrides", async ({
  page,
}) => {
  await setupBlankCanvas(page, "Context Menu Hierarchy");

  const ids = await page.evaluate(async (url) => {
    const loaded = performance
      .getEntriesByType("resource")
      .find((entry) => new URL(entry.name).pathname === url);
    const { useInvestigationStore: store }: { useInvestigationStore: Workspace } =
      await import(loaded?.name ?? url);
    const s = store.getState();
    const note = s.createFieldNote("Regular Note", undefined, { x: 140, y: 160 });
    const source = s.spawnBrowserCardFromArticle(
      {
        title: "Web Research Note",
        url: "https://en.wikipedia.org/wiki/Anxiety",
        domain: "en.wikipedia.org",
        source_kind: "wikipedia",
        excerpt: "Clinical research overview.",
        markdown: "Clinical research overview.",
        word_count: 5,
        fetched_at: new Date().toISOString(),
      },
      undefined,
      { x: 520, y: 160 }
    );
    return { noteId: note.id, sourceId: source.id };
  }, storeUrl);

  // Open Settings -> Context Menus
  await page.keyboard.press("ControlOrMeta+,");
  const settings = page.getByTestId("obsidian-settings-dialog");
  await expect(settings).toBeVisible();
  await settings.getByRole("button", { name: "Context Menus" }).click();
  await expect(settings.getByTestId("context-menus-settings-editor")).toBeVisible();

  // 1. On All Nodes (Base), turn OFF "Create symlink here"
  await settings.getByTestId("context-menu-tree-node").click();
  await settings
    .getByRole("switch", { name: "Toggle Create symlink here in All Nodes (Base)" })
    .click();

  // Close Settings and verify BOTH Note and Web cards inherited the hidden item!
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();

  await node(page, ids.noteId).locator("[data-node-header]").click({ button: "right" });
  await expect(
    canvasMenu(page).getByRole("menuitem", { name: "Create symlink here" })
  ).toHaveCount(0);
  await page.keyboard.press("Escape");

  await node(page, ids.sourceId).locator("[data-node-header]").click({ button: "right" });
  await expect(
    canvasMenu(page).getByRole("menuitem", { name: "Create symlink here" })
  ).toHaveCount(0);
  await expect(
    canvasMenu(page).getByRole("menuitem", { name: "Highlight selected text" })
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // 2. Re-open Settings -> Context Menus -> Web / Article Card:
  //    - Override "Create symlink here" back ON for Web cards only
  //    - Disable Web-specific "Highlight selected text"
  await page.keyboard.press("ControlOrMeta+,");
  await settings.getByRole("button", { name: "Context Menus" }).click();
  await settings.getByTestId("context-menu-tree-browser").click();

  const inheritedSymlinkRow = settings.getByTestId(
    "context-menu-item-row-browser-node.symlinkHere"
  );
  await expect(inheritedSymlinkRow).toContainText("Inherited (All Nodes): Off");
  await inheritedSymlinkRow.getByRole("switch").click();
  await expect(inheritedSymlinkRow).toContainText("Override");

  await settings
    .getByRole("switch", {
      name: "Toggle Highlight selected text in Web / Article Card",
    })
    .click();

  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();

  // Verify Web card now shows "Create symlink here" (override) and hides "Highlight selected text"
  await node(page, ids.sourceId).locator("[data-node-header]").click({ button: "right" });
  await expect(
    canvasMenu(page).getByRole("menuitem", { name: "Create symlink here" })
  ).toBeVisible();
  await expect(
    canvasMenu(page).getByRole("menuitem", { name: "Highlight selected text" })
  ).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Verify Note card STILL hides "Create symlink here" from All Nodes (Base)
  await node(page, ids.noteId).locator("[data-node-header]").click({ button: "right" });
  await expect(
    canvasMenu(page).getByRole("menuitem", { name: "Create symlink here" })
  ).toHaveCount(0);
});
