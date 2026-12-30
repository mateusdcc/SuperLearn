import { expect, test, type Page } from "@playwright/test";
import type { useInvestigationStore } from "../src/store/useInvestigationStore";
type Store = typeof useInvestigationStore;
const storePath = "/src/store/useInvestigationStore.ts";
async function live<T>(page: Page, fn: (store: Store) => T): Promise<T> {
  return page.evaluate(async ({ path, code }) => {
    const loaded = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === path);
    const { useInvestigationStore: store } = await import(loaded?.name ?? path);
    return new Function("store", `return (${code})(store)`)(store);
  }, { path: storePath, code: fn.toString() });
}
async function setup(page: Page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.locator(".react-flow__pane").waitFor();
  await live(page, (store) => {
    const state = store.getState();
    state.createVaultFolder("Split workflows");
    state.setRightPanelOpen(false);
    state.setSubgoalsHudOpen(false);
  });
}
async function command(page: Page, label: string) {
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder(/Search commands/).fill(label);
  await page.getByRole("option", { name: new RegExp(label, "i") }).click();
}
const selector = (id: string) => `.react-flow__node[data-id="${id}"]`;

// Six-page PDF with real nested outline destinations; a second variant has no
// embedded outline but contains text chapter/section headings.
function bookPdf(withOutline: boolean) {
  const objects: string[] = [
    `<< /Type /Catalog /Pages 2 0 R ${withOutline ? "/Outlines 3 0 R" : ""} >>`,
    "<< /Type /Pages /Kids [4 0 R 6 0 R 8 0 R 10 0 R 12 0 R 14 0 R] /Count 6 >>",
    "<< /Type /Outlines /First 16 0 R /Last 19 0 R /Count 6 >>",
  ];
  const titles = ["Chapter 1: Origins", "Section 1.1", "Section 1.2", "Chapter 2: Applications", "Section 2.1", "Section 2.2"];
  for (let index = 0; index < 6; index++) {
    const contentId = 5 + index * 2;
    const stream = `BT /F1 18 Tf 40 720 Td (${titles[index]}) Tj ET\nBT /F1 12 Tf 40 680 Td (Body text for this page.) Tj ET\n`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 22 0 R >> >> /Contents ${contentId} 0 R >>`, `<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
  }
  objects.push(
    "<< /Title (Chapter 1: Origins) /Parent 3 0 R /Next 19 0 R /First 17 0 R /Last 18 0 R /Count 2 /Dest [4 0 R /Fit] >>",
    "<< /Title (Section 1.1) /Parent 16 0 R /Next 18 0 R /Dest [6 0 R /Fit] >>",
    "<< /Title (Section 1.2) /Parent 16 0 R /Prev 17 0 R /Dest [8 0 R /Fit] >>",
    "<< /Title (Chapter 2: Applications) /Parent 3 0 R /Prev 16 0 R /First 20 0 R /Last 21 0 R /Count 2 /Dest [10 0 R /Fit] >>",
    "<< /Title (Section 2.1) /Parent 19 0 R /Next 21 0 R /Dest [12 0 R /Fit] >>",
    "<< /Title (Section 2.2) /Parent 19 0 R /Prev 20 0 R /Dest [14 0 R /Fit] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  );
  let output = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = output.length;
    output += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = output.length;
  output += `xref\n0 ${objects.length+1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return `data:application/pdf;base64,${Buffer.from(output).toString("base64")}`;
}
async function addPdf(page: Page, withOutline: boolean) {
  return page.evaluate(async ({ path, src }) => {
    const resource = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === path);
    const { useInvestigationStore: store } = await import(resource?.name ?? path);
    const pdf = store.getState().createPdfNode({ src, title: "Example book", fileName: "example.pdf", pageCount: 6, x: 80, y: 80 });
    return pdf.id as string;
  }, { path: storePath, src: bookPdf(withOutline) });
}
async function connectPdf(page: Page, sourceId: string, fnId: string) {
  await live(page, (store) => {
    const s = store.getState();
    const session = s.getActiveSession();
    s.updateCardLayout(session.pdfs[0].id, { x: 70, y: 70 });
    s.updateCardLayout(session.functions![0].id, { x: 640, y: 100 });
  });
  await command(page, "Fit All Cards in View");
  await page.waitForTimeout(500);
  const start = page.locator(selector(sourceId)).locator('.react-flow__handle[data-handleid="right"]');
  const end = page.locator(selector(fnId)).locator('.react-flow__handle[data-handleid="left"]');
  await expect(start).toBeVisible();
  await expect(end).toBeVisible();
  const a = (await start.boundingBox())!;
  const b = (await end.boundingBox())!;
  await page.mouse.move(a.x + a.width/2, a.y + a.height/2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width/2, b.y + b.height/2, { steps: 15 });
  await page.mouse.up();
  await expect.poll(() => live(page, (store) => store.getState().getActiveSession().edges.length)).toBe(1);
}

test("categorized Nodes menu creates Split, outlines preview exact chapter ranges and replaces only function with stack", async ({ page }) => {
  await setup(page);
  const pdfId = await addPdf(page, true);
  // Nodes are no longer top-level creation commands in the pane menu.
  await page.locator(".react-flow__pane").click({ button: "right", position: { x: 750, y: 280 } });
  const menu = page.getByRole("menu", { name: "Canvas context menu" });
  await expect(menu.getByRole("menuitem", { name: "New note here" })).toHaveCount(0);
  await menu.getByRole("menuitem", { name: "Nodes", exact: true }).click();
  const nodes = page.getByRole("menu", { name: "Nodes submenu" });
  await expect(nodes.getByRole("menuitem", { name: "Sources", exact: true })).toBeVisible();
  await expect(nodes.getByRole("menuitem", { name: "Notes & learning", exact: true })).toBeVisible();
  await nodes.getByRole("menuitem", { name: "Meta nodes", exact: true }).click();
  await page.getByRole("menu", { name: "Meta nodes submenu" }).getByRole("menuitem", { name: "Split", exact: true }).click();
  const fn = page.getByTestId("split-function-node");
  await expect(fn).toContainText("Connect a PDF");
  await expect(fn.locator("[data-node-header]")).toHaveText("Split");
  await expect(fn).toHaveClass(/shadow-(xs|md)/);
  await expect(fn).toHaveClass(/bg-white/);
  await expect(fn.getByRole("button", { name: "Run split" })).toHaveClass(/bg-primary/);
  await expect(fn.getByRole("button", { name: "Run split" })).toBeDisabled();
  const fnId = (await fn.getAttribute("data-function-id"))!;
  await connectPdf(page, pdfId, fnId);
  await expect(fn.getByTestId("split-output-count")).toHaveText("2 cards", { timeout: 20_000 });
  await expect(fn.getByTestId("split-preview-item").nth(0)).toContainText("pp. 1–3");
  await expect(fn.getByTestId("split-preview-item").nth(1)).toContainText("pp. 4–6");
  await fn.getByLabel("Split rule").selectOption("subchapters");
  await expect(fn.getByTestId("split-output-count")).toHaveText("4 cards");
  await fn.getByLabel("Split rule").selectOption("both");
  await expect(fn.getByTestId("split-output-count")).toHaveText("6 cards");
  const preview = await fn.getByTestId("split-preview-item").allTextContents();
  expect(preview[0]).toContain("Chapter 1: Origins");
  expect(preview[1]).toContain("Section 1.1");
  expect(preview[5]).toContain("p. 6");
  await page.reload();
  await expect(fn.getByLabel("Split rule")).toHaveValue("both");
  await expect(fn.getByTestId("split-output-count")).toHaveText("6 cards", { timeout: 20_000 });
  await fn.getByRole("button", { name: /Run split/ }).click();
  await expect(fn).toHaveCount(0);
  const stack = page.getByTestId(`stack-note-${fnId}`);
  await expect(stack).toBeVisible();
  const snapshot = await live(page, (store) => {
    const s = store.getState().getActiveSession();
    const stack = s.archives.find((a) => a.stack)!;
    return { members: stack.memberIds.map((id) => s.pdfs.find((pdf) => pdf.id === id)?.pageRange),
      originals: s.pdfs.filter((pdf) => !pdf.pageRange).length, edges: s.edges, functions: s.functions?.length };
  });
  expect(snapshot.originals).toBe(1);
  expect(snapshot.functions).toBe(0);
  expect(snapshot.members).toEqual(Array.from({ length: 6 }, (_, i) => ({ start: i+1, end: i+1 })));
  expect(snapshot.edges[0].target).toBe(fnId);
  await stack.getByRole("button", { name: "Next stack card" }).click();
  await expect(stack).toContainText("2/6");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(fn).toBeVisible();
  await expect(fn.getByTestId("split-output-count")).toHaveText("6 cards");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(stack).toBeVisible();

  // Deleting the generated stack removes its parts, not its external source.
  await stack.locator("[data-stack-header]").click({ button: "right", position: { x: 20, y: 15 } });
  const stackMenu = page.getByRole("menu", { name: "Canvas context menu" });
  await expect(stackMenu.getByRole("menuitem", { name: "Dissolve stack" })).toBeVisible();
  await stackMenu.getByRole("menuitem", { name: /Delete stack/ }).click();
  await expect(stack).toHaveCount(0);
  expect(await live(page, (store) => {
    const s = store.getState().getActiveSession();
    return { pdfs: s.pdfs.map((pdf) => pdf.id), edges: s.edges.length, stacks: s.archives.filter((archive) => archive.stack).length };
  })).toEqual({ pdfs: [pdfId], edges: 0, stacks: 0 });
  await page.keyboard.press("ControlOrMeta+z");
  await expect(stack).toBeVisible();
  await stack.locator("[data-stack-header]").click({ position: { x: 20, y: 15 } });
  await page.keyboard.press("Backspace");
  await expect(stack).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(stack).toBeVisible();
  await stack.locator("[data-stack-header]").click({ position: { x: 20, y: 15 } });
  await command(page, "Delete Stack");
  await expect(stack).toHaveCount(0);
});

test("PDF without outline supports estimated heading scan and exact manual or fixed-size ranges", async ({ page }) => {
  await setup(page);
  const pdf = await addPdf(page, false);
  await command(page, "New Split Function Node");
  const fn = page.getByTestId("split-function-node");
  const fnId = (await fn.getAttribute("data-function-id"))!;
  await connectPdf(page, pdf, fnId);
  await expect(fn.getByText(/No embedded chapter outline/)).toBeVisible({ timeout: 20_000 });
  await fn.getByRole("button", { name: "Detect text headings (estimated)" }).click();
  await expect(fn.getByTestId("split-output-count")).toHaveText("2 cards", { timeout: 20_000 });
  await expect(fn.getByText(/Estimated text headings/)).toBeVisible();
  await fn.getByLabel("Split rule").selectOption("pages");
  await fn.getByLabel("Pages per card").fill("2");
  await expect(fn.getByTestId("split-output-count")).toHaveText("3 cards");
  await fn.getByLabel("Split rule").selectOption("custom");
  await fn.getByLabel("Custom page ranges").fill("1-2, 8");
  await expect(fn.getByRole("button", { name: /Run split/ })).toBeDisabled();
  await fn.getByLabel("Custom page ranges").fill("1-2, 4-6");
  await expect(fn.getByTestId("split-output-count")).toHaveText("2 cards");
  await command(page, "Run Split Function");
  await expect(page.getByTestId(`stack-note-${fnId}`)).toBeVisible();
  expect(await live(page, (store) => store.getState().getActiveSession().pdfs.filter((pdf) => pdf.pageRange).map((pdf) => pdf.pageRange))).toEqual([{ start: 1, end: 2 }, { start: 4, end: 6 }]);
});

test("notes expose structural and paragraph rules, function commands rebind and multiple inputs block execution", async ({ page }) => {
  await setup(page);
  await command(page, "Open Nodes Menu");
  await page.getByRole("menu", { name: "Nodes submenu" }).getByRole("menuitem", { name: "Meta nodes", exact: true }).click();
  await page.getByRole("menu", { name: "Meta nodes submenu" }).getByRole("menuitem", { name: "Split", exact: true }).click();
  const fn = page.getByTestId("split-function-node");
  await expect(fn).toBeVisible();
  await live(page, (store) => {
    const s = store.getState();
    const fn = s.getActiveSession().functions![0];
    const note = s.createFieldNote("Structured note", undefined, { x: -300, y: -100 });
    s.updateFieldNote(note.id, { html: "<h2>One</h2><p>body one</p><h3>Subsection</h3><p>sub body</p><h2>Two</h2><p>body two</p>" });
    s.addEvidenceEdge(note.id, fn.id, "SUPPORTS");
    s.setSelectedCanvasIds([fn.id]);
  });
  await expect(fn.getByTestId("split-output-count")).toHaveText("2 cards");
  await fn.getByLabel("Split rule").selectOption("both");
  await expect(fn.getByTestId("split-output-count")).toHaveText("3 cards");
  await live(page, (store) => {
    const s = store.getState();
    const fn = s.getActiveSession().functions![0];
    const note = s.createFieldNote("Extra input");
    s.addEvidenceEdge(note.id, fn.id, "SUPPORTS");
  });
  await expect(fn.getByText("Split takes one input. Keep just one incoming connection.")).toBeVisible();
  await expect(fn.getByRole("button", { name: /Run split/ })).toBeDisabled();
  await live(page, (store) => {
    const s = store.getState();
    const session = s.getActiveSession();
    s.removeEvidenceEdge(session.edges[session.edges.length-1].id);
    s.setSelectedCanvasIds([session.functions![0].id]);
  });
  await fn.getByLabel("Split rule").selectOption("paragraphs");
  await fn.getByLabel("Paragraphs per card").fill("2");
  await expect(fn.getByTestId("split-output-count")).toHaveText("3 cards");
  await page.keyboard.press("ControlOrMeta+,");
  const settings = page.getByTestId("obsidian-settings-dialog");
  await settings.getByRole("button", { name: "Hotkeys", exact: true }).click();
  await settings.getByRole("button", { name: "Rebind Run Split Function", exact: true }).click();
  await page.keyboard.press("Alt+KeyR");
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();
  await page.keyboard.press("Alt+KeyR");
  await expect(fn).toHaveCount(0);
  expect(await live(page, (store) => store.getState().getActiveSession().notes.filter((note) => note.title.startsWith("Part ")).map((note) => note.plainText))).toEqual(["One body one", "Subsection sub body", "Two body two"]);
});


test("deleting a nested research stack removes all owned cards and undo restores them", async ({ page }) => {
  await setup(page);
  const ids = await live(page, (store) => {
    const state = store.getState();
    const outside = state.createFieldNote("Keep this note", undefined, { x: 70, y: 100 });
    const child = state.createFieldNote("Nested child", undefined, { x: 100, y: 400 });
    const inner = state.createStack({ x: 420, y: 100 })!;
    state.addCardToStack(inner.id, child.id);
    const outer = state.createStack({ x: 620, y: 100 })!;
    state.addCardToStack(outer.id, inner.id);
    const sibling = state.createFieldNote("Other stack card", undefined, { x: 120, y: 420 });
    state.addCardToStack(outer.id, sibling.id);
    state.addEvidenceEdge(outside.id, outer.id, "SUPPORTS");
    return { outside: outside.id, child: child.id, inner: inner.id, outer: outer.id, sibling: sibling.id };
  });
  await command(page, "Fit All Cards in View");
  const outer = page.getByTestId(`stack-note-${ids.outer}`);
  await outer.locator("[data-stack-header]").click({ button: "right", position: { x: 20, y: 15 } });
  await page.getByRole("menuitem", { name: /Delete stack/ }).click();
  await expect(outer).toHaveCount(0);
  expect(await live(page, (store) => {
    const session = store.getState().getActiveSession();
    return { notes: session.notes.map((note) => note.id), archives: session.archives.map((archive) => archive.id),
      layouts: Object.keys(session.cardLayouts), edges: session.edges.length };
  })).toEqual({ notes: [ids.outside], archives: [], layouts: [ids.outside], edges: 0 });
  await page.keyboard.press("ControlOrMeta+z");
  await expect(outer).toBeVisible();
  const restored = await live(page, (store) => {
    const session = store.getState().getActiveSession();
    return { notes: session.notes.map((note) => note.id), archives: session.archives.map((archive) => archive.id), edges: session.edges.length };
  });
  expect(restored.notes).toEqual(expect.arrayContaining([ids.outside, ids.sibling, ids.child]));
  expect(restored.archives).toEqual(expect.arrayContaining([ids.outer, ids.inner]));
  expect(restored.edges).toBe(1);
});

test("Select meta node chooses a single whole chapter, keeps its identity and links, and restores with undo", async ({ page }) => {
  await setup(page);
  await command(page, "Open Nodes Menu");
  const categories = page.getByRole("menu", { name: "Nodes submenu" });
  await categories.getByRole("menuitem", { name: "Meta nodes", exact: true }).click();
  await page.getByRole("menu", { name: "Meta nodes submenu" }).getByRole("menuitem", { name: "Select", exact: true }).click();
  const select = page.getByTestId("select-function-node");
  const id = (await select.getAttribute("data-function-id"))!;
  const inputs = await live(page, store => {
    const s = store.getState();
    const fn = s.getActiveSession().functions![0];
    const note = s.createFieldNote("Structured note", undefined, { x: 80, y: 80 });
    s.updateFieldNote(note.id, { html: "<h2>First chapter</h2><p>first body</p><h3>Nested subsection</h3><p>nested detail</p><h2>Second chapter</h2><p>second body</p>" });
    const next = s.createFieldNote("Next note");
    s.addEvidenceEdge(note.id, fn.id, "SUPPORTS");
    s.addEvidenceEdge(fn.id, next.id, "SUPPORTS");
    s.setSelectedCanvasIds([fn.id]);
    return { source: note.id, next: next.id };
  });
  await expect(select.getByTestId("select-preview-item")).toHaveCount(2);
  await expect(select.getByRole("button", { name: "Run select" })).toBeDisabled();
  await select.getByTestId("select-preview-item").filter({ hasText: "First chapter" }).click();
  await page.reload();
  await expect(select.getByRole("button", { name: "Run select" })).toBeEnabled();
  await select.getByRole("button", { name: "Run select" }).click();
  const output = page.locator(`.react-flow__node-noteCard[data-id="${id}"]`);
  await expect(output).toContainText("first body");
  await expect(output).toContainText("nested detail");
  await expect(output).not.toContainText("second body");
  expect(await live(page, store => store.getState().getActiveSession().edges.map(e => [e.source, e.target]))).toEqual([[inputs.source, id], [id, inputs.next]]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(select).toBeVisible();
  await expect(select.getByTestId("select-preview-item").filter({ hasText: "First chapter" })).toHaveAttribute("aria-pressed", "true");
});

test("Select transforms into exactly one PDF chapter instead of an archive stack", async ({ page }) => {
  await setup(page);
  const pdfId = await addPdf(page, true);
  await command(page, "New Select Meta Node");
  const select = page.getByTestId("select-function-node");
  const id = (await select.getAttribute("data-function-id"))!;
  await connectPdf(page, pdfId, id);
  await expect(select.getByTestId("select-preview-item")).toHaveCount(2);
  await select.getByTestId("select-preview-item").filter({ hasText: "Chapter 2" }).click();
  await expect(select.getByRole("button", { name: "Run select" })).toBeEnabled();
  await select.getByRole("button", { name: "Run select" }).click();
  await expect(page.locator(`.react-flow__node-pdfCard[data-id="${id}"]`)).toBeVisible();
  expect(await live(page, store => store.getState().getActiveSession().pdfs.find(pdf => pdf.title.includes("Chapter 2"))?.pageRange)).toEqual({ start: 4, end: 6 });
  expect(await live(page, store => store.getState().getActiveSession().archives.length)).toBe(0);
});

test("Select can extract one subsection or paragraph of connected web text", async ({ page }) => {
  await setup(page);
  await command(page, "New Select Meta Node");
  const select = page.getByTestId("select-function-node");
  const id = (await select.getAttribute("data-function-id"))!;
  await live(page, store => {
    const s = store.getState();
    const fn = s.getActiveSession().functions![0];
    const source = s.addClippedSource({
      title: "Source article", url: "https://example.org/source", domain: "example.org",
      sourceKind: "web", excerpt: "Article", markdown: "## Alpha\n\nIntroduction\n\n### First section\n\nFirst detail\n\n### Second section\n\nSecond detail\n\n## Beta\n\nBeta detail",
      wordCount: 14, linkedSubgoalIds: [], pinnedToCanvas: true,
    });
    s.addEvidenceEdge(source.id, fn.id, "SUPPORTS");
    s.setSelectedCanvasIds([fn.id]);
  });
  await select.getByLabel("Select rule").selectOption("subchapters");
  await expect(select.getByTestId("select-preview-item")).toHaveCount(2);
  await select.getByTestId("select-preview-item").filter({ hasText: "Second section" }).click();
  await select.getByRole("button", { name: "Run select" }).click();
  const output = page.locator(`.react-flow__node-browserCard[data-id="${id}"]`);
  await expect(output).toBeVisible();
  expect(await live(page, store => store.getState().getActiveSession().sources.find(source => source.title === "Second section")?.markdown)).toContain("Second detail");
  expect(await live(page, store => store.getState().getActiveSession().sources.find(source => source.title === "Second section")?.markdown)).not.toContain("Beta detail");
});

test("AI chat receives only selected PDF pages and the connected Wikipedia stack chapter even in full reader view", async ({ page }) => {
  await setup(page);
  const pdfId = await addPdf(page, true);
  await command(page, "New Select Meta Node");
  const select = page.getByTestId("select-function-node");
  const selectedId = (await select.getAttribute("data-function-id"))!;
  await connectPdf(page, pdfId, selectedId);
  await select.getByTestId("select-preview-item").filter({ hasText: "Chapter 2" }).click();
  await select.getByRole("button", { name: "Run select" }).click();
  await expect(page.locator(selector(selectedId))).toHaveClass(/pdfCard/);
  const calls: Array<{ messages: { content: string }[] }> = [];
  await page.route("**/v1/chat/completions", async route => {
    calls.push(route.request().postDataJSON());
    await route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify({ choices: [{ delta: { content: "## Scoped answer" } }] })}\n\ndata: [DONE]\n\n` });
  });
  await live(page, store => {
    const s = store.getState();
    s.updateCliSettings({ mode: "endpoint", endpoint: "http://localhost:1420/v1", modelOverride: "mock" });
    const selected = s.getActiveSession().pdfs.find(pdf => pdf.pageRange)!;
    s.updatePdfNode(selected.id, { showFullDocument: true });
    const originalPdf = s.getActiveSession().pdfs.find(pdf => !pdf.pageRange)!;
    const pdfStack = s.createStack({ x: -600, y: -600 }, { kind: "pdf", id: originalPdf.id, ranges: [{ start: 1, end: 1 }, { start: 2, end: 2 }, { start: 3, end: 3 }] })!;
    const splitPage = s.getActiveSession().pdfs.find(pdf => pdfStack.memberIds.includes(pdf.id) && pdf.pageRange?.start === 2)!;
    s.updatePdfNode(splitPage.id, { showFullDocument: true });
    const source = s.addClippedSource({
      title: "Encyclopedia article", url: "https://en.wikipedia.org/wiki/Example", domain: "en.wikipedia.org",
      sourceKind: "wikipedia", excerpt: "Example", markdown: "## First wiki section\n\nExcluded encyclopedia details.\n\n## Second wiki section\n\nIncluded encyclopedia details.",
      wordCount: 14, linkedSubgoalIds: [], pinnedToCanvas: true, userNote: "Full article annotation outside the chapter.",
    }, { x: -600, y: 50 });
    const stack = s.createStack({ x: -600, y: 50 }, { kind: "wikipedia", id: source.id })!;
    const section = s.getActiveSession().sources.find(src => src.title === "Second wiki section")!;
    s.toggleSourceSection(section.id);
    s.addSourceHighlight(section.id, "Excluded encyclopedia details.");
    s.setStackMember(stack.id, section.id);
  });
  await command(page, "New Chat Node");
  const chat = page.locator(".react-flow__node-chatCard");
  await live(page, store => {
    const s = store.getState();
    const session = s.getActiveSession();
    const chat = session.sources.find(src => src.chat)!;
    const selected = session.pdfs.find(pdf => pdf.pageRange?.start === 4)!;
    const splitPage = session.pdfs.find(pdf => pdf.pageRange?.start === 2)!;
    const section = session.sources.find(src => src.title === "Second wiki section")!;
    const pdfStack = session.archives.find(archive => archive.memberIds.includes(splitPage.id))!;
    const wikiStack = session.archives.find(archive => archive.memberIds.includes(section.id))!;
    s.addEvidenceEdge(selected.id, chat.id, "SUPPORTS", undefined, "right", "left", true);
    s.addEvidenceEdge(pdfStack.id, chat.id, "SUPPORTS", undefined, `stack-${splitPage.id}`, "left", true);
    s.addEvidenceEdge(chat.id, wikiStack.id, "SUPPORTS", undefined, "right", `stack-${section.id}`, true);
  });
  await chat.getByRole("textbox", { name: "Chat prompt", exact: true }).fill("Summarize my connected chapters");
  await chat.getByRole("button", { name: "Send Chat prompt" }).click();
  await expect(chat.getByRole("heading", { name: "Scoped answer" })).toBeVisible();
  expect(calls).toHaveLength(1);
  const prompt = calls[0].messages[1].content;
  expect(prompt).toContain("Chapter 2: Applications");
  expect(prompt).toContain("Section 2.2");
  expect(prompt).toContain("Section 1.1");
  expect(prompt).toContain("Included encyclopedia details.");
  expect(prompt).not.toContain("Chapter 1: Origins");
  expect(prompt).not.toContain("Section 1.2");
  expect(prompt).not.toContain("Excluded encyclopedia details.");
  expect(prompt).not.toContain("Full article annotation outside the chapter.");
});
