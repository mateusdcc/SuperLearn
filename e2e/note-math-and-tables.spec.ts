import { expect, test, type Page } from "@playwright/test";
import type { useInvestigationStore } from "../src/store/useInvestigationStore";

const storeUrl = "/src/store/useInvestigationStore.ts";
type Store = typeof useInvestigationStore;
const prose = (page: Page) => page.locator(".tiptap-editor .ProseMirror");

async function openNote(page: Page, html = "<p></p>") {
  await page.goto("/");
  await page.locator(".react-flow__pane").waitFor();
  const noteId = await page.evaluate(async ({ url, html }) => {
    const loaded = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === url);
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(loaded?.name ?? url);
    const state = store.getState();
    const note = state.createFieldNote("Notebook", undefined, { x: 180, y: 140 });
    state.updateFieldNote(note.id, { html });
    state.setSelectedItem({ type: "note", id: note.id });
    state.setRightPanelOpen(true);
    return note.id;
  }, { url: storeUrl, html });
  await expect(prose(page)).toBeVisible();
  return noteId;
}

async function selectOption(page: Page, label: string, option: string) {
  await page.getByRole("combobox", { name: label, exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function settings(page: Page) {
  await page.evaluate(async (url) => {
    const loaded = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === url);
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(loaded?.name ?? url);
    store.getState().setSettingsOpen(true, "editor");
  }, storeUrl);
}

async function typeBlock(page: Page, block: string) {
  await page.keyboard.type(`/${block}`);
  const menu = page.getByTestId("note-slash-menu");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(menu).toBeHidden();
}

test("renders typed and multiline LaTeX, honors the Typst default and per-note override, and saves settings", async ({ page }) => {
  const id = await openNote(page);
  const editor = prose(page);
  await editor.click();
  await page.keyboard.type("Inline $x^2$");
  await expect(editor.locator('[data-math-renderer="LaTeX"] .katex')).toHaveCount(1);
  await page.keyboard.press("Enter");
  await page.keyboard.type("$$");
  await page.keyboard.press("Enter");
  await page.keyboard.type(String.raw`\begin{aligned}a &= b \\ `);
  await page.keyboard.press("Enter");
  await page.keyboard.type(String.raw`c &= d\end{aligned}`);
  await page.keyboard.press("Enter");
  await page.keyboard.type("$$");
  await page.keyboard.press("Enter");
  await page.keyboard.type("After equation");
  await expect(editor.locator('[data-math-display="true"] .katex')).toHaveCount(1);
  const display = editor.getByRole("button", { name: /Edit equation:.*begin/ });
  await display.click();
  await expect(display).toBeHidden();
  await expect(page.getByTestId("note-live-math").locator(".katex-display")).toBeVisible();
  await page.keyboard.press("Control+End");
  await page.getByPlaceholder("Untitled note").click();
  await expect(editor.locator('[data-math-display="true"] .katex')).toHaveCount(1);
  await expect(page.locator(`.react-flow__node[data-id="${id}"] [data-math-display="true"] .katex`)).toHaveCount(1);

  await settings(page);
  await expect(page.getByRole("combobox", { name: "Default math renderer" })).toBeVisible();
  await page.getByRole("textbox", { name: "LaTeX preamble", exact: true }).fill(String.raw`\newcommand{\RR}{\mathbb{R}}`);
  await page.getByRole("textbox", { name: "Typst preamble", exact: true }).fill("#let half = $frac(1, 2)$");
  await selectOption(page, "Default math renderer", "Typst");
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await expect(editor.locator('[data-math-renderer="Typst"] img').first()).toHaveJSProperty("complete", true, { timeout: 20_000 });

  await editor.getByText("After equation", { exact: true }).click();
  await page.keyboard.press("Meta+ArrowRight");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Typst $half$");
  const half = editor.locator('[data-math-renderer="Typst"] img[alt="half"]');
  await expect(half).toBeVisible({ timeout: 20_000 });
  await expect(half).toHaveCSS("display", "inline-block");
  expect(await half.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);

  await page.keyboard.press("Enter");
  await typeBlock(page, "display equation");
  await page.keyboard.type("a &= frac(1, 2) \\");
  await page.keyboard.press("Enter");
  await page.keyboard.type("b &= half");
  await page.getByPlaceholder("Untitled note").click();
  await expect(editor.locator('[data-math-renderer="Typst"][data-math-display="true"] img[alt^="a &="]')).toBeVisible();

  await selectOption(page, "Math Renderer", "LaTeX");
  await editor.locator("> p").last().click({ position: { x: 2, y: 6 } });
  await page.keyboard.press("Meta+ArrowRight");
  await page.keyboard.press("Enter");
  await page.keyboard.type(String.raw`Macro $\RR$`);
  await expect(editor.getByRole("button", { name: /Edit equation:.*RR/ }).locator(".katex")).toBeVisible();
  await expect(page.locator(`.react-flow__node[data-id="${id}"]`)).toContainText("Macro");
  await page.reload();
  await page.locator(`.react-flow__node[data-id="${id}"]`).dblclick();
  await expect(page.getByRole("combobox", { name: "Math Renderer" })).toHaveText("LaTeX");
  await expect(prose(page).getByRole("button", { name: /Edit equation:.*RR/ }).locator(".katex")).toBeVisible();
  await settings(page);
  await expect(page.getByRole("combobox", { name: "Default math renderer" })).toHaveText("Typst");
  await expect(page.getByRole("textbox", { name: "Typst preamble", exact: true })).toHaveValue("#let half = $frac(1, 2)$");
});

test("previews inline and multiline math inside the editor before closing delimiters", async ({ page }) => {
  const noteId = await openNote(page);
  const editor = prose(page);
  const live = page.getByTestId("note-live-math");
  await editor.click();
  await page.keyboard.type("Inline $x");
  await expect(live.locator("annotation")).toHaveText("x");
  await expect(live.locator("..")).toHaveCSS("position", "fixed");
  await expect(editor.getByTestId("note-live-math")).toHaveCount(0);
  await page.keyboard.type("^2");
  await expect(live.locator("annotation")).toHaveText("x^2");
  await page.keyboard.type("$");
  await expect(live).toBeHidden();
  await expect(editor.getByRole("button", { name: "Edit equation: x^2" })).toBeVisible();

  await selectOption(page, "Math Renderer", "Typst");
  await editor.locator("> p").last().click({ position: { x: 2, y: 6 } });
  await page.keyboard.press("Meta+ArrowRight");
  await page.keyboard.press("Enter");
  await page.keyboard.type("$$");
  await page.keyboard.press("Enter");
  await page.keyboard.type("a = 1");
  await expect(live.locator('[data-math-display="true"] img[alt="a = 1"]')).toBeVisible();
  await page.keyboard.type(" + 2");
  await expect(live.locator('img[alt="a = 1 + 2"]')).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.type("$$");
  await page.keyboard.press("Enter");
  await expect(live).toBeHidden();
  await expect(editor.getByRole("button", { name: "Edit equation: a = 1 + 2" }).locator("img")).toBeVisible();
  await expect(page.locator(`.react-flow__node[data-id="${noteId}"]`).getByTestId("note-live-math")).toHaveCount(0);
});

test("anchors both menus to a caret near the bottom of a scrolling note", async ({ page }) => {
  await openNote(page, Array.from({ length: 32 }, (_, i) => `<p>Paragraph ${i + 1}</p>`).join("") + "<p></p>");
  const last = prose(page).locator("> p").last();
  await last.scrollIntoViewIfNeeded();
  await last.click();
  await page.keyboard.type("@");
  const mention = page.getByTestId("note-vault-mention-menu");
  await expect(mention).toBeVisible();
  const box = (await mention.boundingBox())!;
  const caret = (await last.boundingBox())!;
  expect(Math.min(Math.abs(box.y - (caret.y + caret.height)), Math.abs(box.y + box.height - caret.y))).toBeLessThan(35);
  expect(box.y + box.height).toBeLessThanOrEqual(900);
  await page.keyboard.press("Escape");
  await expect(mention).toBeHidden();
  await page.keyboard.press("Backspace");
  await typeBlock(page, "heading 2");
  await page.keyboard.type("New section");
  await expect(prose(page).getByRole("heading", { name: "New section", level: 2 })).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.type("/table");
  await expect(page.getByTestId("note-slash-menu").getByRole("option", { name: "Table" })).toBeVisible();
});

test("edits typed table cells, sorts and filters rows, and keeps the table editable after reload", async ({ page }) => {
  const id = await openNote(page);
  await prose(page).click();
  await typeBlock(page, "table");
  const table = page.getByTestId("note-table");
  await expect(table).toBeVisible();
  await table.getByRole("textbox", { name: "Name, row 1" }).fill("Zebra");
  await table.getByRole("textbox", { name: "Name, row 1" }).press("Enter");
  await table.getByRole("button", { name: "Add row" }).click();
  await table.getByRole("textbox", { name: "Name, row 2" }).fill("Ant");
  await table.getByRole("textbox", { name: "Name, row 2" }).press("Enter");

  await table.getByRole("button", { name: "Edit Column 2 column" }).click();
  await page.getByLabel("Column name", { exact: true }).fill("Done");
  await selectOption(page, "Column type", "Checkbox");
  await page.keyboard.press("Escape");
  await table.getByRole("checkbox", { name: "Done, row 1" }).check();

  await table.getByRole("button", { name: "Column", exact: true }).click();
  await page.getByLabel("Column name", { exact: true }).fill("Status");
  await selectOption(page, "Column type", "Select");
  await page.keyboard.press("Escape");
  await table.getByRole("button", { name: "Status, row 1" }).click();
  await page.getByLabel("Find or create an option").fill("Ready");
  await page.getByLabel("Find or create an option").press("Enter");
  await expect(table.getByRole("button", { name: "Status, row 1" })).toHaveText("Ready");

  await table.getByRole("button", { name: "Sort", exact: true }).click();
  await page.getByRole("button", { name: "Add sort" }).click();
  await page.keyboard.press("Escape");
  await expect(table.getByRole("textbox", { name: "Name, row 1" })).toHaveValue("Ant");
  await table.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("button", { name: "Add filter" }).click();
  await selectOption(page, "Filter column 1", "Done");
  await selectOption(page, "Filter value 1", "Checked");
  await page.keyboard.press("Escape");
  await expect(table.getByRole("textbox", { name: "Name, row 1" })).toHaveValue("Zebra");
  await expect(table.getByText("1 of 2 rows")).toBeVisible();

  await expect(page.locator(`.react-flow__node[data-id="${id}"] table`)).toContainText("Ready");
  await page.reload();
  await page.locator(`.react-flow__node[data-id="${id}"]`).dblclick();
  await expect(table.getByRole("checkbox", { name: "Done, row 1" })).toBeChecked();
  await expect(table.getByText("1 of 2 rows")).toBeVisible();
  await table.getByRole("button", { name: /^Filter/ }).click();
  await page.getByRole("button", { name: "Remove filter 1" }).click();
  await page.keyboard.press("Escape");
  await expect(table.getByRole("textbox", { name: "Name, row 1" })).toHaveValue("Ant");
  await table.getByRole("button", { name: "Manage row 1" }).click();
  await page.getByRole("button", { name: "Duplicate row" }).click();
  await expect(table.getByText("3 rows")).toBeVisible();
});

test("imports a Markdown pipe table and registers note insertion in the command palette", async ({ page }) => {
  await openNote(page);
  await prose(page).click();
  await prose(page).evaluate((element) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "| Course | Score |\n| --- | ---: |\n| Algebra | 10 |\n| Geometry | 2 |");
    element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
  });
  const table = page.getByTestId("note-table");
  await expect(table.getByRole("textbox", { name: "Course, row 1" })).toHaveValue("Algebra");
  await table.getByRole("button", { name: "Edit Score column" }).click();
  await selectOption(page, "Column type", "Number");
  await page.keyboard.press("Escape");
  await expect(table.getByRole("spinbutton", { name: "Score, row 2" })).toHaveValue("2");

  await prose(page).locator("> p").last().click();
  await page.keyboard.press("Meta+k");
  const palette = page.getByRole("dialog");
  await expect(palette).toBeVisible();
  await palette.locator("input").fill("Note: Table");
  await palette.getByText("Note: Table", { exact: true }).click();
  await expect(table).toHaveCount(2);
});

test("editable notes created by AI render its LaTeX even with Typst as the workspace default", async ({ page }) => {
  await openNote(page);
  const id = await page.evaluate(async (url) => {
    const load = (path: string) => {
      const found = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === path);
      return import(found?.name ?? path);
    };
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await load(url);
    const { applyAiCanvasCommandPlan } = await load("/src/services/aiCanvasCommand.ts");
    const state = store.getState();
    state.updateAppSettings({ noteMath: { ...state.appSettings.noteMath, renderer: "Typst" } });
    const [{ id }] = applyAiCanvasCommandPlan({
      summary: "Equation",
      engineLabel: "Test model",
      usedExternalAi: true,
      actions: [{ type: "create_note", title: "AI equation", markdown: String.raw`Where \(n=18\), use \[x=\frac{1}{2}\].` }],
    }, { x: 450, y: 140 });
    state.setSelectedItem({ type: "note", id });
    return id;
  }, storeUrl);
  const card = page.locator(`.react-flow__node[data-id="${id}"]`);
  await expect(card.locator(".katex")).toHaveCount(2);
  await expect(prose(page).locator(".katex")).toHaveCount(2);
  await expect(page.getByRole("combobox", { name: "Math Renderer" })).toHaveText("LaTeX");
});
