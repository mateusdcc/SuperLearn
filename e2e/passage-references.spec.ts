import { expect, test, type Page } from "@playwright/test";
import type { useInvestigationStore } from "../src/store/useInvestigationStore";

type Store = typeof useInvestigationStore;
const editor = (page: Page) => page.locator(".tiptap-editor .ProseMirror");
const inspector = (page: Page) => page.getByTestId("right-inspector-panel");

async function selectFilter(page: Page, name: string, value: string) {
  await page.getByRole("combobox", { name, exact: true }).click();
  await page.getByRole("option", { name: value, exact: true }).click();
}

async function boot(page: Page) {
  await page.goto("/");
  await page.locator(".react-flow__pane").waitFor();
  return page.evaluate(() => performance.getEntriesByType("resource")
    .find(entry => new URL(entry.name).pathname === "/src/store/useInvestigationStore.ts")!.name);
}

async function paste(page: Page, text: string) {
  await editor(page).click();
  await page.keyboard.press("End");
  await page.evaluate(text => {
    const transfer = new DataTransfer();
    transfer.setData("text/plain", text);
    document.querySelector(".tiptap-editor .ProseMirror")!.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: transfer }));
  }, text);
}

async function selectNote(page: Page, storeUrl: string, id: string, caseId?: string) {
  await page.evaluate(async ({ storeUrl, id, caseId }) => {
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(storeUrl);
    if (caseId) store.getState().selectCase(caseId);
    store.getState().setSelectedItem({ type: "note", id });
    store.getState().setRightPanelOpen(true);
  }, { storeUrl, id, caseId });
  await expect(editor(page)).toBeVisible();
}

test("paragraph links and live embeds survive edits, folder moves, backlinks, and reload", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const storeUrl = await boot(page);
  const ids = await page.evaluate(async url => {
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(url);
    const s = store.getState();
    const original = s.createVaultFolder("Original research");
    const note = s.createFieldNote("Source note");
    s.updateFieldNote(note.id, { html: "<p>Repeated beginning</p><p>Exact paragraph to cite</p>" });
    const destination = s.createVaultFolder("New research folder");
    const synth = s.createFieldNote("Synthesis");
    s.updateFieldNote(synth.id, { html: "<p>My reasoning </p>" });
    s.selectCase(original);
    s.setSelectedItem({ type: "note", id: note.id });
    s.setRightPanelOpen(true);
    return { original, destination, note: note.id, synth: synth.id };
  }, storeUrl);

  const paragraph = editor(page).getByText("Exact paragraph to cite", { exact: true });
  await paragraph.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Copy paragraph link", exact: true }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain("superlearn://passage?");
  const anchor = new URL(link).searchParams.get("anchor");
  expect(anchor).toBeTruthy();
  await paragraph.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Copy paragraph embed", exact: true }).click();
  const embed = await page.evaluate(() => navigator.clipboard.readText());
  expect(embed).toBe("!" + link);

  await selectNote(page, storeUrl, ids.synth, ids.destination);
  await paste(page, link);
  await paste(page, embed);
  await expect(editor(page).locator("[data-passage-link]")).toHaveCount(2);
  await page.waitForTimeout(500);

  await page.evaluate(async ({ url, ids, anchor }) => {
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(url);
    const s = store.getState();
    s.selectCase(ids.original);
    const note = s.getActiveSession().notes.find(n => n.id === ids.note)!;
    s.updateFieldNote(ids.note, { title: "Renamed note", html: note.html.replace("Exact paragraph to cite", "Updated exact paragraph") });
    s.moveItemToFolder("note", ids.note, ids.original, ids.destination, null);
    s.selectCase(ids.destination);
    s.setSelectedItem({ type: "note", id: ids.synth });
    s.setRightPanelOpen(true);
  }, { url: storeUrl, ids, anchor });
  await expect(editor(page).locator('[data-passage-embed="true"]')).toContainText("Updated exact paragraph");
  await editor(page).locator('[data-passage-embed="false"] button').click();
  await expect(editor(page).locator(`[data-passage-block="${anchor}"]`)).toHaveAttribute("data-passage-located", "true");
  await expect(editor(page)).toContainText("Updated exact paragraph");

  await inspector(page).getByRole("button", { name: "Backlinks", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("2 incoming references");
  await dialog.getByRole("button", { name: /Synthesis.*Passage link/ }).click();
  await expect(editor(page)).toContainText("My reasoning");
  await expect(editor(page).locator('[data-passage-located="true"]')).toHaveCount(1);

  await page.reload();
  await selectNote(page, storeUrl, ids.synth, ids.destination);
  await expect(editor(page).locator('[data-passage-embed="true"]')).toContainText("Updated exact paragraph");
  await editor(page).locator('[data-passage-embed="false"] button').click();
  await expect(editor(page).locator(`[data-passage-block="${anchor}"]`)).toHaveAttribute("data-passage-located", "true");
});

test("highlight library offers filters, durable saved views, exact note and source jumps", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const storeUrl = await boot(page);
  const ids = await page.evaluate(async url => {
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(url);
    const s = store.getState();
    const caseId = s.createVaultFolder("Highlights research");
    const note = s.createFieldNote("Evidence note");
    s.updateFieldNote(note.id, { html: "<p>Unmarked text <mark>Important note highlight</mark></p>" });
    const source = s.addClippedSource({ title: "Research article", url: "https://example.org/article", domain: "example.org", sourceKind: "web", excerpt: "Repeated evidence", markdown: "Repeated evidence. Middle sentence. Repeated evidence.", wordCount: 7, linkedSubgoalIds: [], pinnedToCanvas: true });
    const first = s.addSourceHighlight(source.id, "Repeated evidence", "yellow", 0)!;
    const second = s.addSourceHighlight(source.id, "Repeated evidence", "blue", 1)!;
    s.setSelectedItem({ type: "note", id: note.id });
    s.setRightPanelOpen(true);
    return { caseId, note: note.id, source: source.id, first: first.id, second: second.id };
  }, storeUrl);
  await inspector(page).getByRole("button", { name: "Highlights", exact: true }).click();
  let dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Important note highlight");
  await selectFilter(page, "Highlight color", "Blue");
  await dialog.getByLabel("Search highlights").fill("Repeated");
  await expect(dialog).toContainText("1 highlights");
  await dialog.getByLabel("View name").fill("Blue evidence");
  await dialog.getByRole("button", { name: "Save view" }).click();
  await expect(dialog.getByRole("combobox", { name: "Saved highlight views" })).toContainText("Blue evidence");
  await dialog.getByRole("button", { name: /Research article.*Repeated evidence/ }).click();
  const reader = inspector(page).getByTestId("inspector-source-markdown");
  await expect(reader.locator(`[data-sl-hl="${ids.second}"]`)).toHaveAttribute("data-passage-located", "true");
  await expect(reader.locator(`[data-sl-hl="${ids.first}"]`)).not.toHaveAttribute("data-passage-located", "true");
  await page.waitForTimeout(500);
  await page.reload();
  await selectNote(page, storeUrl, ids.note, ids.caseId);
  await inspector(page).getByRole("button", { name: "Highlights", exact: true }).click();
  dialog = page.getByRole("dialog");
  await selectFilter(page, "Saved highlight views", "Blue evidence");
  await expect(dialog.getByRole("combobox", { name: "Highlight color" })).toContainText("Blue");
  await expect(dialog.getByLabel("Search highlights")).toHaveValue("Repeated");
  await selectFilter(page, "Saved highlight views", "New view");
  await dialog.getByRole("button", { name: /Evidence note.*Important note highlight/ }).click();
  await expect(editor(page).locator('[data-passage-located="true"]')).toContainText("Important note highlight");
});

function twoPagePdf() {
  const page1 = "BT /F1 16 Tf 30 160 Td (First page) Tj ET";
  const page2 = "BT /F1 16 Tf 30 160 Td (Exact cited passage) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 240 220] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 240 220] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${page1.length} >>\nstream\n${page1}\nendstream`,
    `<< /Length ${page2.length} >>\nstream\n${page2}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return "data:application/pdf;base64," + Buffer.from(pdf).toString("base64");
}

test("PDF extraction creates an exact linked highlight and resolves it after a move and reload", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const storeUrl = await boot(page);
  const ids = await page.evaluate(async ({ url, src }) => {
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(url);
    const s = store.getState();
    const original = s.createVaultFolder("Papers");
    const pdf = s.createPdfNode({ title: "Original PDF", src, pageCount: 2, fileName: "paper.pdf" });
    const highlight = s.addPdfHighlight(pdf.id, { page: 2, text: "Exact cited passage", color: "green", rects: [{ x: .125, y: .20, w: .65, h: .1 }] })!;
    s.setSelectedItem({ type: "pdf", id: pdf.id });
    s.setRightPanelOpen(true);
    return { original, pdf: pdf.id, highlight: highlight.id };
  }, { url: storeUrl, src: twoPagePdf() });

  await expect(inspector(page).getByRole("button", { name: "p.2 Exact cited passage" })).toBeVisible();
  await inspector(page).getByTitle("Copy passage link", { exact: true }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(link).searchParams.get("anchor")).toBe(ids.highlight);
  await inspector(page).getByTitle("Extract highlight to linked Note").click();
  await expect(editor(page).locator("[data-passage-link]")).toHaveCount(1);
  const noteId = await page.evaluate(async url => {
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(url);
    return store.getState().selectedItem!.id;
  }, storeUrl);

  const destination = await page.evaluate(async ({ url, ids }) => {
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(url);
    const s = store.getState();
    s.updatePdfNode(ids.pdf, { title: "Renamed paper" });
    const target = s.createVaultFolder("Processed papers");
    s.moveItemToFolder("pdf", ids.pdf, ids.original, target, null);
    return target;
  }, { url: storeUrl, ids });
  await selectNote(page, storeUrl, noteId, ids.original);
  await editor(page).locator("[data-passage-link] button").click();
  await expect(inspector(page).getByLabel("PDF title")).toHaveValue("Renamed paper");
  await expect(inspector(page).locator(`[data-pdf-highlight="${ids.highlight}"]`)).toHaveAttribute("data-passage-located", "true");
  await inspector(page).getByRole("button", { name: "Backlinks", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Passage link");
  await page.getByRole("dialog").getByRole("button", { name: /Original PDF · p.2.*Passage link/ }).click();
  await expect(editor(page)).toContainText("Exact cited passage");

  await page.reload();
  await selectNote(page, storeUrl, noteId, ids.original);
  await editor(page).locator("[data-passage-link] button").click();
  await expect(inspector(page).locator(`[data-pdf-highlight="${ids.highlight}"]`)).toHaveAttribute("data-passage-located", "true");
  const active = await page.evaluate(async url => {
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(url);
    return store.getState().activeCaseId;
  }, storeUrl);
  expect(active).toBe(destination);
});

test("selecting a repeated web passage copies the particular occurrence and Quick Switcher reopens it", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const storeUrl = await boot(page);
  const ids = await page.evaluate(async url => {
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(url);
    const s = store.getState();
    s.createVaultFolder("Repeated passages");
    const source = s.addClippedSource({ title: "Paired findings", url: "https://example.org/findings", domain: "example.org",
      sourceKind: "web", excerpt: "Same sentence", markdown: "Same sentence\n\nOther material\n\nSame sentence", wordCount: 6, linkedSubgoalIds: [], pinnedToCanvas: true });
    s.setSelectedItem({ type: "source", id: source.id });
    s.setRightPanelOpen(true);
    return { source: source.id };
  }, storeUrl);
  const second = inspector(page).getByTestId("inspector-source-markdown").locator("p").filter({ hasText: "Same sentence" }).last();
  await second.evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    element.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  });
  await inspector(page).getByTitle("Copy passage link", { exact: true }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const anchor = new URL(link).searchParams.get("anchor")!;
  const marks = inspector(page).getByTestId("inspector-source-markdown").locator(`[data-sl-hl="${anchor}"]`);
  await expect(marks).toHaveCount(1);
  await expect(second.locator("mark")).toHaveAttribute("data-sl-hl", anchor);
  await page.evaluate(async url => {
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(url);
    store.getState().setQuickSwitcherOpen(true);
  }, storeUrl);
  const search = page.getByRole("textbox", { name: "Universal search" });
  await search.fill(link);
  await search.press("Enter");
  await expect(marks).toHaveAttribute("data-passage-located", "true");
  expect(await page.evaluate(async ({ url, id }) => {
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(url);
    return store.getState().getActiveSession().sources.find(s => s.id === id)?.highlights?.[0].occurrence;
  }, { url: storeUrl, id: ids.source })).toBe(1);
});

test("highlights in a sentence stack retain their entry when the active sentence changes", async ({ page }) => {
  const url = await boot(page);
  const ids = await page.evaluate(async url => {
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(url);
    const s = store.getState();
    s.createVaultFolder("Sentence stack references");
    const makeEntry = (id: string, title: string) => ({
      id, title, query: "shared", sentence: "The shared finding", url: `https://example.org/${id}`,
      domain: "example.org", sourceKind: "corpus", markdown: "The shared finding",
    });
    const source = s.addClippedSource({ title: "Sentence collection", url: "https://example.org/first", domain: "example.org", sourceKind: "web", excerpt: "The shared finding",
      markdown: "The shared finding", wordCount: 3, linkedSubgoalIds: [], pinnedToCanvas: true,
      stackEntries: [makeEntry("first", "First source"), makeEntry("second", "Second source")], activeStackIndex: 1 });
    const highlight = s.addSourceHighlight(source.id, "shared finding", "blue", 0, "second")!;
    s.cycleStackedWebNote(source.id, 0, true);
    s.setSelectedItem({ type: "source", id: source.id });
    s.setRightPanelOpen(true);
    return { source: source.id, highlight: highlight.id };
  }, url);
  await inspector(page).getByRole("button", { name: "Highlights", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Sentence collection.*shared finding/ }).click();
  await expect(inspector(page).locator('[data-passage-stack-entry="second"] mark')).toHaveAttribute("data-passage-located", "true");
  await expect(inspector(page).locator('[data-passage-stack-entry="first"] mark')).toHaveCount(0);
  expect(await page.evaluate(async ({ url, id }) => {
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(url);
    return store.getState().getActiveSession().sources.find(source => source.id === id)?.activeStackIndex;
  }, { url, id: ids.source })).toBe(1);
});

test("PDF search references retain the matched text offset when reopening a result", async ({ page }) => {
  const url = await boot(page);
  const model = await page.evaluate(async ({ url, src }) => {
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(url);
    const assetsPath = performance.getEntriesByType("resource").find(entry => new URL(entry.name).pathname === "/src/lib/pdfAssets.ts")!.name;
    const { searchAcrossCanvasPdfs, pdfMatchReference } = await import(assetsPath);
    const modelPath = performance.getEntriesByType("resource").find(entry => new URL(entry.name).pathname === "/src/plugins/passages/passageModel.ts")!.name;
    const { passageLink } = await import(modelPath);
    const s = store.getState();
    s.createVaultFolder("Search passages");
    const pdf = s.createPdfNode({ title: "Offset source", fileName: "offset.pdf", src, pageCount: 2 });
    const [match] = await searchAcrossCanvasPdfs([pdf], new Set([pdf.id]), "cited passage");
    const ref = pdfMatchReference(match);
    const note = s.extractPdfQuoteToNote(pdf.id, match.page, match.excerpt, { offset: match.matchOffset, length: match.matchLength })!;
    s.setSelectedItem({ type: "note", id: note.id });
    s.setRightPanelOpen(true);
    return { href: passageLink(ref), noteId: note.id };
  }, { url, src: twoPagePdf() });
  expect(new URL(model.href).searchParams.get("offset")).toBe("6");
  await editor(page).locator("[data-passage-link] button").click();
  await expect(inspector(page).locator('[data-pdf-page="2"] [data-testid="pdf-text-layer"] [data-passage-located="true"]')).toHaveCount(1);
  await expect(inspector(page).locator('[data-pdf-page="1"] [data-passage-located="true"]')).toHaveCount(0);
});
