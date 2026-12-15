import { expect, test, type Page } from "@playwright/test";
import type { useInvestigationStore } from "../src/store/useInvestigationStore";

type Workspace = typeof useInvestigationStore;
const storeUrl = "/src/store/useInvestigationStore.ts";
const canvasMenu = (page: Page) => page.getByRole("menu", { name: "Canvas context menu" });
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);

async function openNewCanvas(page: Page) {
  await page.goto("/");
  await page.locator(".react-flow__pane").waitFor();
  await page.evaluate(async (url) => {
    const loadedModule = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === url);
    const { useInvestigationStore: store }: { useInvestigationStore: Workspace } = await import(loadedModule?.name ?? url);
    const state = store.getState();
    state.createVaultFolder("Psychology");
    state.setRightPanelOpen(false);
    state.setSubgoalsHudOpen(false);
  }, storeUrl);
}

async function seedArticle(page: Page, introduction = "") {
  return page.evaluate(async ({ url, introduction }) => {
    const loadedModule = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === url);
    const { useInvestigationStore: store }: { useInvestigationStore: Workspace } = await import(loadedModule?.name ?? url);
    return store.getState().spawnBrowserCardFromArticle({
      title: "Anxiety research",
      url: "https://en.wikipedia.org/wiki/Anxiety",
      domain: "en.wikipedia.org",
      source_kind: "wikipedia",
      excerpt: "Automatic threat responses and associated cognitive activity.",
      markdown: `Automatic threat responses and associated cognitive activity.\n\n${introduction}\n\n## Biology\n\nNeural circuits coordinate threat responses.\n\n## Psychology\n\nCognitive appraisal changes how anxiety is experienced.`,
      word_count: 25,
      fetched_at: new Date().toISOString(),
    }, undefined, { x: 110, y: 130 }).id;
  }, { url: storeUrl, introduction });
}

test("aggregates nested note checklists into a chosen parent and inherits child subgoals", async ({ page }) => {
  await openNewCanvas(page);
  const noteId = await page.evaluate(async (url) => {
    const loadedModule = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === url);
    const { useInvestigationStore: store }: { useInvestigationStore: Workspace } = await import(loadedModule?.name ?? url);
    const state = store.getState();
    const archive = state.createVaultFolder("Anxiety", "__ROOT__");
    state.enterArchive(archive);
    state.addFolderSubgoal("Biology of Anxiety", undefined, archive);
    const note = state.createFieldNote("Literature to revisit", undefined, { x: 260, y: 140 });
    state.updateFieldNote(note.id, { html:
      '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Research anxiety authors</p><p>Motivation from Wikipedia</p><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>List cognitive activity</p></li></ul></li></ul><p>Ordinary prose</p>'
    });
    return note.id;
  }, storeUrl);
  await node(page, noteId).locator("[data-node-header]").click({ button: "right" });
  await canvasMenu(page).getByText("Convert to subgoal aggregator", { exact: true }).click();
  const task = page.getByRole("checkbox", { name: "Research anxiety authors", exact: true });
  await expect(task).toBeVisible();
  await expect(task.locator("..")).toHaveAttribute("title", /Motivation from Wikipedia/);
  await expect(page.getByRole("checkbox", { name: "Ordinary prose" })).toHaveCount(0);
  const originalTitle = page.getByRole("button", { name: "Biology of Anxiety", exact: true });
  const titleBox = await originalTitle.boundingBox();
  const checkBox = await page.getByRole("button", { name: /Toggle SG/ }).first().boundingBox();
  expect(Math.abs(titleBox!.y - checkBox!.y)).toBeLessThan(4);
  await page.getByRole("checkbox", { name: "List cognitive activity" }).check();

  await node(page, noteId).locator("[data-node-header]").click({ button: "right" });
  await canvasMenu(page).getByText("Subgoal note metadata", { exact: true }).click();
  await page.getByLabel("Subgoal destination").selectOption({ label: "Parent · Psychology" });
  await expect(task).toHaveCount(0);

  await page.evaluate(async (url) => {
    const loadedModule = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === url);
    const { useInvestigationStore: store }: { useInvestigationStore: Workspace } = await import(loadedModule?.name ?? url);
    store.getState().setRightPanelOpen(false);
    store.getState().exitToArchive(null);
  }, storeUrl);
  await expect(task).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "List cognitive activity" })).toBeChecked();
  await page.locator("summary").getByText("Anxiety", { exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Biology of Anxiety" })).toBeVisible();
  await page.getByRole("button", { name: "Jump to Literature to revisit" }).first().click();
  await expect(node(page, noteId)).toBeVisible();
  await node(page, noteId).locator("[data-node-header]").click({ button: "right" });
  await canvasMenu(page).getByText("Convert to regular note", { exact: true }).click();
  await expect(node(page, noteId).getByText("Ordinary prose")).toBeVisible();
});

test("saves a selected Wikipedia passage and uses editable chapter views in a stack", async ({ page }) => {
  await openNewCanvas(page);
  const sourceId = await seedArticle(page);
  const source = node(page, sourceId);
  const passage = source.getByText("Automatic threat responses and associated cognitive activity.", { exact: true });
  await passage.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    element.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  });
  await source.getByRole("button", { name: "See later", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Revisit passage from Anxiety research" })).toBeVisible();

  await page.getByRole("button", { name: "Hide subgoals (S)" }).click();
  await source.locator("[data-node-header]").click({ button: "right" });
  await canvasMenu(page).getByText("Split Wikipedia into chapter stack", { exact: true }).click();
  const stack = page.locator(".react-flow__node-stackCard");
  await expect(stack).toBeVisible();
  await stack.getByRole("button", { name: "Next stack card" }).click();
  const chapter = page.locator(".stack-member.react-flow__node-browserCard");
  await expect(chapter.getByText("Neural circuits coordinate threat responses.")).toBeVisible();
  await expect(chapter.getByText("Cognitive appraisal changes how anxiety is experienced.")).toHaveCount(0);
  await chapter.getByText("Neural circuits coordinate threat responses.").click({ button: "right" });
  await canvasMenu(page).getByText("Show full Wikipedia article", { exact: true }).click();
  await expect(chapter.getByText("Cognitive appraisal changes how anxiety is experienced.")).toBeAttached();
  await chapter.getByText("Neural circuits coordinate threat responses.").click({ button: "right" });
  await canvasMenu(page).getByText("Show chapter only", { exact: true }).click();
  await expect(chapter.getByText("Cognitive appraisal changes how anxiety is experienced.")).toHaveCount(0);

  await stack.getByRole("button", { name: "Remove card from stack", exact: true }).click();
  await expect(stack.getByRole("button", { name: "Biology", exact: true })).toHaveCount(0);
  await expect(page.locator(".react-flow__node-browserCard:not(.stack-member)")).toHaveCount(1);
});

test("scrolls a Wikipedia chapter without turning the stack on trackpad drift", async ({ page }) => {
  await openNewCanvas(page);
  const introduction = Array.from({ length: 30 }, (_, i) =>
    `Paragraph ${i + 1}. Researchers discuss how attention and learning shape responses to uncertainty.`).join("\n\n");
  const sourceId = await seedArticle(page, introduction);
  await node(page, sourceId).locator("[data-node-header]").click({ button: "right" });
  await canvasMenu(page).getByText("Split Wikipedia into chapter stack", { exact: true }).click();
  const stack = page.locator(".react-flow__node-stackCard");
  const chapter = page.locator(".stack-member.react-flow__node-browserCard");
  const reader = chapter.locator(".nowheel").filter({ hasText: "Paragraph 1." });

  await reader.hover();
  await page.mouse.wheel(0, 140);
  await expect.poll(() => reader.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await reader.evaluate((element) => {
    // A vertical trackpad gesture can end with a small horizontal-only event.
    element.dispatchEvent(new WheelEvent("wheel", { deltaY: 30, bubbles: true, cancelable: true }));
    element.dispatchEvent(new WheelEvent("wheel", { deltaX: -12, bubbles: true, cancelable: true }));
  });
  await expect(stack.getByText("1/3", { exact: true })).toBeVisible();

  await stack.locator("[data-stack-header]").hover();
  await page.mouse.wheel(0, 100);
  await expect(stack.getByText("1/3", { exact: true })).toBeVisible();
  await page.waitForTimeout(310);
  await reader.hover();
  await page.mouse.wheel(100, 0);
  await expect(chapter.getByText("Neural circuits coordinate threat responses.")).toBeVisible();
});

test("drops mixed cards after the stack unlocks and exposes individually hideable outputs", async ({ page }) => {
  await openNewCanvas(page);
  const ids = await page.evaluate(async (url) => {
    const loadedModule = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === url);
    const { useInvestigationStore: store }: { useInvestigationStore: Workspace } = await import(loadedModule?.name ?? url);
    const state = store.getState();
    const note = state.createFieldNote("Test card", undefined, { x: 90, y: 140 });
    const goal = state.createGoalNode("Test goal", undefined, { x: 90, y: 460 });
    const stack = state.createStack({ x: 475, y: 125 })!;
    return { note: note.id, goal: goal.id, stack: stack.id, goalTitle: goal.title };
  }, storeUrl);
  const stack = node(page, ids.stack);
  await expect(stack).toBeVisible();
  // Fit the mixed group into the viewport without moving its nodes.
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("superlearn:fit-canvas")));
  await page.waitForTimeout(260);
  await page.locator(".react-flow__pane").click({ position: { x: 8, y: 8 } });
  await expect(stack.locator("[data-stack-id]")).toHaveAttribute("data-stack-unlocked", "false");
  const dropTarget = await stack.boundingBox();
  expect(dropTarget).toBeTruthy();
  for (const id of [ids.note, ids.goal]) {
    const sourceBox = await node(page, id).boundingBox();
    expect(sourceBox).toBeTruthy();
    const x = dropTarget!.x + dropTarget!.width - 38;
    const y = dropTarget!.y + 32;
    await page.mouse.move(sourceBox!.x + 18, sourceBox!.y + 14);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 15 });
    await expect(stack.locator("[data-stack-id]")).toHaveAttribute("data-stack-unlocked", "true");
    await page.mouse.up();
    await expect(node(page, id)).toHaveClass(/stack-member/);
    await expect(stack.locator("[data-stack-id]")).toHaveAttribute("data-stack-unlocked", "false");
  }
  await expect(stack.getByRole("button", { name: "Test card", exact: true })).toBeVisible();
  await expect(stack.getByRole("button", { name: ids.goalTitle, exact: true })).toBeVisible();
  await stack.getByText("Stack Note", { exact: true }).hover();
  await page.mouse.wheel(0, 110);
  await expect(node(page, ids.note)).toBeVisible();
  await node(page, ids.note).locator("[data-node-header]").click({ button: "right" });
  await canvasMenu(page).getByText("Hide output", { exact: true }).click();
  await expect(stack.getByRole("button", { name: "Test card", exact: true })).toHaveCount(0);
  await expect(node(page, ids.note)).toBeVisible();
  await stack.getByRole("button", { name: "Unlock stack", exact: true }).click();
  await expect(stack.getByRole("button", { name: "Lock stack", exact: true })).toBeVisible();
  await stack.getByRole("button", { name: "Lock stack", exact: true }).click();
  await expect(stack.getByRole("button", { name: "Unlock stack", exact: true })).toBeVisible();
});

function pdfFixture() {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [4 0 R 6 0 R 8 0 R] /Count 3 >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (const [index, chapter] of ["Beginning", "Middle", "End"].entries()) {
    const stream = `BT /F1 18 Tf 48 720 Td (${chapter} of the test PDF) Tj ET\n`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + index * 2} 0 R >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
  }
  objects.push(`<< /Length 80000 >>\nstream\n${" ".repeat(80000)}\nendstream`);
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = body.length;
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  body += `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  body += `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return [...Buffer.from(body)];
}

test("drops a multi-page PDF, pinches within the reader, and creates restorable page ranges", async ({ page }) => {
  await openNewCanvas(page);
  const transfer = await page.evaluateHandle((data) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(data)], "anxiety-reader.pdf", { type: "application/pdf" }));
    return transfer;
  }, pdfFixture());
  await page.locator(".react-flow__pane").dispatchEvent("dragover", { dataTransfer: transfer });
  await page.locator(".react-flow__pane").dispatchEvent("drop", { dataTransfer: transfer, clientX: 800, clientY: 440 });
  const pdf = page.locator(".react-flow__node-pdfCard");
  await expect(pdf.getByText("Beginning of the test PDF")).toBeVisible();
  const viewport = await page.locator(".react-flow__viewport").getAttribute("style");
  await pdf.getByTestId("pdf-page-scroll").dispatchEvent("wheel", { ctrlKey: true, deltaY: -100, cancelable: true });
  await expect(pdf.getByText("152%", { exact: true })).toBeVisible();
  await expect(page.locator(".react-flow__viewport")).toHaveAttribute("style", viewport!);
  await pdf.getByRole("button", { name: "Next PDF page" }).click();
  await expect(pdf.getByText("Middle of the test PDF")).toBeVisible();
  await pdf.getByRole("button", { name: "Split PDF", exact: true }).click();
  const first = page.locator(".stack-member.react-flow__node-pdfCard");
  await expect(first.getByText("Beginning of the test PDF")).toBeVisible();
  await expect(first.getByRole("button", { name: "Next PDF page" })).toBeDisabled();
  await page.getByRole("button", { name: "Next stack card" }).click();
  await expect(first.getByText("Middle of the test PDF")).toBeVisible();
  await expect(first.getByRole("button", { name: "Previous PDF page" })).toBeDisabled();
  await first.getByRole("button", { name: "Full PDF", exact: true }).click();
  await expect(first.getByRole("button", { name: "Previous PDF page" })).toBeEnabled();
  await first.getByRole("button", { name: "Split PDF", exact: true }).click({ button: "right" });
  await first.getByRole("button", { name: "Split PDF by page range…" }).click();
  const dialog = page.getByRole("dialog", { name: "Split PDF by page range" });
  await dialog.getByLabel("PDF page ranges").fill("7");
  await dialog.getByRole("button", { name: "Create PDF stack" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByLabel("PDF page ranges").fill("3, 1–2");
  await dialog.getByRole("button", { name: "Create PDF stack" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".react-flow__node-stackCard")).toHaveCount(2);
});

test("shows language settings below the append hint and appends results from two scholarly sources", async ({ page }) => {
  await page.route("https://www.ebi.ac.uk/europepmc/webservices/rest/search?**", (route) => route.fulfill({
    json: { resultList: { result: [
      { id: "123", source: "MED", title: "Anxiety from Europe PMC", abstractText: "A review of anxiety mechanisms." },
    ] } },
  }));
  await page.route("https://api.crossref.org/works?**", (route) => route.fulfill({
    json: { message: { items: [
      { DOI: "10.1000/anxiety", title: ["Anxiety from Crossref"], abstract: "<p>A cognitive study.</p>" },
    ] } },
  }));
  await openNewCanvas(page);
  await page.keyboard.press("/");
  const omnibar = page.getByRole("dialog", { name: "Research Browser Omnibar" });
  const append = await omnibar.getByText(/append ·.*keep open/).boundingBox();
  const settings = await omnibar.getByTitle("Configure Wikipedia languages & search settings").boundingBox();
  expect(settings!.y).toBeGreaterThan(append!.y + append!.height);
  await omnibar.getByRole("button", { name: "Literature", exact: true }).click();
  await omnibar.getByRole("textbox").fill("anxiety");
  await expect(omnibar.getByText("Anxiety from Europe PMC")).toBeVisible();
  await omnibar.getByText("Anxiety from Crossref").click();
  await expect(page.locator(".react-flow__node-browserCard").getByText("A cognitive study.")).toBeVisible();
});

test("imports a Finder PDF through Tauri's native drop path", async ({ page }) => {
  await openNewCanvas(page);
  const result = await page.evaluate(async ({ url, pdf }) => {
    const loadedModule = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === url);
    const { useInvestigationStore: store }: { useInvestigationStore: Workspace } = await import(loadedModule?.name ?? url);
    const mocksModule = "/node_modules/@tauri-apps/api/mocks.js";
    const { mockIPC, mockWindows } = await import(mocksModule);
    mockWindows("main");
    const requested: string[] = [];
    mockIPC((command: string, args: { path?: string; base64Data?: string }) => {
      if (command === "read_dropped_pdf" && args.path) {
        requested.push(args.path);
        return Uint8Array.from(pdf).buffer;
      }
      if (command === "save_vault_image") return args.base64Data;
    }, { shouldMockEvents: true });
    type NativeRuntime = { invoke: (command: string, args: { event?: string }) => Promise<unknown> };
    const runtime = (window as Window & { __TAURI_INTERNALS__: NativeRuntime }).__TAURI_INTERNALS__;
    const invoke = runtime.invoke;
    let ready: () => void = () => undefined;
    const readyToDrop = new Promise<void>((resolve) => { ready = resolve; });
    runtime.invoke = async (command, args) => {
      const value = await invoke(command, args);
      if (command === "plugin:event|listen" && args.event === "tauri://drag-leave") ready();
      return value;
    };
    store.getState().setWorkspaceMode("flashcards");
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    store.getState().setWorkspaceMode("canvas");
    await readyToDrop;
    const eventModule = "/node_modules/@tauri-apps/api/event.js";
    const { emit } = await import(eventModule);
    await emit("tauri://drag-drop", {
      position: { x: 800 * devicePixelRatio, y: 420 * devicePixelRatio },
      paths: ["/Users/test/Downloads/Finder PDF.pdf", "/Users/test/Downloads/ignore.txt"],
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    return requested;
  }, { url: storeUrl, pdf: pdfFixture() });
  expect(result).toEqual(["/Users/test/Downloads/Finder PDF.pdf"]);
  await expect(page.locator(".react-flow__node-pdfCard")).toHaveCount(1);
  await expect(page.locator(".react-flow__node-pdfCard").getByText("Beginning of the test PDF")).toBeVisible();
});
