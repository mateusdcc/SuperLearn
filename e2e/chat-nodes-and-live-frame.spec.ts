import { createServer } from "node:http";
import { expect, test, type Page } from "@playwright/test";
import type { useInvestigationStore } from "../src/store/useInvestigationStore";
import type { AiPromptImage } from "../src/types/ai";

type Store = typeof useInvestigationStore;
const storePath = "/src/store/useInvestigationStore.ts";
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);

async function blankCanvas(page: Page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.locator(".react-flow__pane").waitFor();
  await page.evaluate(async (path) => {
    const loaded = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === path);
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(loaded?.name ?? path);
    store.getState().createVaultFolder("Chat workflows");
    store.getState().setRightPanelOpen(false);
    store.getState().setSubgoalsHudOpen(false);
  }, storePath);
}

function paperPdf() {
  const stream = "BT /F1 14 Tf 40 700 Td (The trial improved sleep in 18 participants.) Tj ET\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
  ];
  let output = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = output.length;
    output += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  const begin = output.length;
  output += `xref\n0 6\n0000000000 65535 f \n${offsets.join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${begin}\n%%EOF\n`;
  return `data:application/pdf;base64,${Buffer.from(output).toString("base64")}`;
}

test("streams connected PDF and mentioned context, then produces only explicitly requested children", async ({ page }) => {
  const calls: { model: string; reasoning_effort?: string; messages: { role: string; content: string }[] }[] = [];
  let finishFirst: () => void = () => undefined;
  const waitForFirst = new Promise<void>((resolve) => { finishFirst = resolve; });
  const server = createServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    if (req.method === "OPTIONS") { res.end(); return; }
    if (req.method === "GET" && req.url === "/v1/models") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: [
        ...Array.from({ length: 50 }, (_, index) => ({ id: `provider-model-${index + 1}` })),
        { id: "research-test" },
      ] }));
      return;
    }
    const bytes = [];
    for await (const part of req) bytes.push(part);
    calls.push(JSON.parse(Buffer.concat(bytes).toString()));
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const chunk = (content: string) => res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
    if (calls.length === 1) {
      chunk("## Interim findings\n");
      await waitForFirst;
      chunk("\nThe study improved sleep.\n\n");
      chunk(String.raw`For every \(n = 18\), the estimate was \[x = \frac{1}{2}\].`);
      chunk("\n\n`\\(keep this as code\\)`");
    } else {
      chunk("## Next steps\nTwo descriptions follow.\n");
      chunk("<!-- superlearn:child 1 -->\n**Biology answer.**\n");
      chunk(String.raw`The result is \(x^2\).`);
      chunk("\n");
      chunk("<!-- superlearn:child 2 -->\n**Design answer.**");
      chunk("<!-- superlearn:child 3 -->\nUnexpected extra output");
    }
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await blankCanvas(page);
    const endpoint = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByPlaceholder(/Search commands/).fill("Configure Chat Nodes");
    await page.getByRole("option", { name: /Configure Chat Nodes/ }).click();
    // Chat Nodes no longer have separate endpoint/model fields — they use the shared AI provider
    await expect(page.getByLabel("Chat endpoint", { exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Chat model", { exact: true })).toHaveCount(0);
    await page.getByRole("combobox", { name: "Active AI provider" }).click();
    await page.getByRole("option", { name: "OpenAI-compatible endpoint" }).click();
    await page.getByLabel("AI endpoint", { exact: true }).fill(endpoint);
    await page.getByRole("combobox", { name: "AI provider model", exact: true }).click();
    await page.getByRole("option", { name: "research-test", exact: true }).click();
    await page.getByRole("combobox", { name: "Reasoning level", exact: true }).click();
    await page.getByRole("option", { name: "High", exact: true }).click();
    await page.getByRole("dialog", { name: "SuperLearn Settings" }).getByRole("button", { name: "Close", exact: true }).click();

    const inputs = await page.evaluate(async ({ path, pdfSrc }) => {
      const loaded = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === path);
      const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(loaded?.name ?? path);
      const s = store.getState();
      const pdf = s.createPdfNode({ title: "Sleep study", src: pdfSrc, pageCount: 1, x: -550, y: -300 });
      const note = s.createFieldNote("Methods note", undefined, { x: -550, y: 170 });
      s.updateFieldNote(note.id, { html: "<p>Participants wore activity monitors.</p>" });
      const unrelated = s.createFieldNote("Unrelated", undefined, { x: -550, y: 540 });
      s.updateFieldNote(unrelated.id, { html: "<p>Unrelated private context.</p>" });
      return { pdf: pdf.id, note: note.id };
    }, { path: storePath, pdfSrc: paperPdf() });

    await page.keyboard.press("ControlOrMeta+k");
    await page.getByPlaceholder(/Search commands/).fill("New Chat Node");
    await page.getByRole("option", { name: /New Chat Node/ }).click();
    const first = page.locator(".react-flow__node-chatCard").first();
    await expect(first.getByRole("textbox", { name: "Chat prompt", exact: true })).toBeVisible();
    const firstId = await first.getAttribute("data-id");
    await page.evaluate(async ({ path, pdf, chat }) => {
      const loaded = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === path);
      const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(loaded?.name ?? path);
      store.getState().addEvidenceEdge(pdf, chat, "SUPPORTS");
    }, { path: storePath, pdf: inputs.pdf, chat: firstId! });
    await first.getByRole("textbox", { name: "Chat prompt", exact: true }).fill("Summarize the trial using @Meth");
    await first.getByRole("option", { name: /Methods note/ }).click();
    await first.getByRole("button", { name: "Send Chat prompt" }).click();
    await expect(first.getByRole("heading", { name: "Interim findings" })).toBeVisible();
    await expect(first.getByRole("status")).toBeVisible();
    finishFirst();
    await expect(first.getByText("The study improved sleep.")).toBeVisible();
    await expect(first.getByRole("status")).toHaveCount(0);
    await expect(page.getByText("AI description", { exact: true })).toHaveCount(0);
    await expect(first.getByTestId("chat-markdown").locator(".katex")).toHaveCount(2);
    await expect(first.getByTestId("chat-markdown").locator(".katex-display")).toHaveCount(1);
    await expect(first.getByTestId("chat-markdown").locator("code")).toHaveText(String.raw`\(keep this as code\)`);
    await first.getByRole("button", { name: /open.*(inspector|reader)/i }).click();
    await expect(page.getByTestId("inspector-source-markdown").locator(".katex")).toHaveCount(2);
    expect(calls[0].model).toBe("research-test");
    expect(calls[0].reasoning_effort).toBe("high");
    expect(calls[0].messages[1].content).toContain("The trial improved sleep in 18 participants.");
    expect(calls[0].messages[1].content).toContain("Participants wore activity monitors.");
    expect(calls[0].messages[1].content).not.toContain("Unrelated private context.");

    const secondId = await page.evaluate(async ({ path, firstId, pdf }) => {
      const loaded = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === path);
      const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(loaded?.name ?? path);
      const s = store.getState();
      for (const edge of s.getActiveSession().edges) {
        if (edge.source === pdf && edge.target === firstId) s.removeEvidenceEdge(edge.id);
      }
      const second = s.createChatNode({ x: 625, y: 210 });
      s.addEvidenceEdge(firstId, second.id, "DERIVES");
      window.dispatchEvent(new CustomEvent("superlearn:focus-node", { detail: { nodeId: second.id } }));
      return second.id;
    }, { path: storePath, firstId: firstId!, pdf: inputs.pdf });
    const second = node(page, secondId);
    await second.getByRole("textbox", { name: "Chat prompt", exact: true }).fill("Produce @child:Biology notes and @child:Study design");
    await second.getByRole("textbox", { name: "Chat prompt", exact: true }).press("Enter");
    await expect(second.getByRole("heading", { name: "Next steps" })).toBeVisible();
    await expect(page.getByText("AI description", { exact: true })).toHaveCount(2);
    const descriptions = page.locator(".react-flow__node-browserCard");
    await expect(descriptions.getByText("Biology notes", { exact: true })).toBeVisible();
    await expect(descriptions.getByText("Study design", { exact: true })).toBeVisible();
    await expect(descriptions.locator(".katex")).toHaveCount(1);
    expect(calls[1].reasoning_effort).toBe("high");
    await expect(page.getByText("Unexpected extra output", { exact: true })).toHaveCount(0);
    expect(calls[1].messages[1].content).toContain("The trial improved sleep in 18 participants.");
    expect(calls[1].messages[1].content).toContain("Participants wore activity monitors.");
    expect(calls[1].messages[1].content).not.toContain("Unrelated private context.");
  } finally {
    finishFirst();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("Chat Nodes use the shared local CLI AI provider and model configured for AI Organize", async ({ page }) => {
  await blankCanvas(page);
  const setup = await page.evaluate(async (path) => {
    const loadModule = async (modulePath: string) => {
      const loaded = performance
        .getEntriesByType("resource")
        .find((entry) => new URL(entry.name).pathname === modulePath);
      return import(loaded?.name ?? modulePath);
    };
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await loadModule(path);
    const platformMod = await loadModule("/src/kernel/platform/index.ts");
    const streamedRequests: Array<{ provider_id: string; model?: string; prompt: string; system_prompt?: string }> = [];
    (window as unknown as { __CHAT_CLI_CALLS__: typeof streamedRequests }).__CHAT_CLI_CALLS__ = streamedRequests;

    const base = platformMod.getPlatform();
    platformMod.setPlatformAdapter({
      ...base,
      cli: {
        ...base.cli,
        streamPrompt: async (request: { provider_id: string; model?: string; prompt: string; system_prompt?: string }, onDelta: (text: string) => void) => {
          streamedRequests.push(request);
          onDelta("## Shared CLI Answer\n\nAnswered via shared provider.");
        },
      },
    });

    const s = store.getState();
    s.setCliProviders([
      {
        id: "claude",
        name: "Claude Code CLI",
        binary: "claude",
        resolved_path: "/usr/local/bin/claude",
        available: true,
        version: "1.0.0",
        models: ["sonnet", "opus"],
        description: "Claude Code CLI",
        invocation_hint: "claude -p <prompt>",
      },
    ]);
    s.updateCliSettings({ mode: "claude", modelOverride: "sonnet", reasoningEffort: "high" });

    const note = s.createFieldNote("Clinical note", undefined, { x: -300, y: 80 });
    s.updateFieldNote(note.id, { html: "<p>Lithium stabilizes circadian rhythm.</p>" });
    const chat = s.createChatNode({ x: 180, y: 80 });
    s.addEvidenceEdge(note.id, chat.id, "SUPPORTS");
    return { chatId: chat.id };
  }, storePath);

  const chatCard = node(page, setup.chatId);
  await chatCard.getByRole("textbox", { name: "Chat prompt", exact: true }).fill("Summarize the mechanism");
  await chatCard.getByRole("button", { name: "Send Chat prompt" }).click();

  await expect(chatCard.getByRole("heading", { name: "Shared CLI Answer" })).toBeVisible();
  await expect(chatCard.getByText("Answered via shared provider.")).toBeVisible();

  const calls = await page.evaluate(
    () => (window as unknown as { __CHAT_CLI_CALLS__: Array<{ provider_id: string; model?: string; prompt: string; reasoning_effort?: string }> }).__CHAT_CLI_CALLS__
  );
  expect(calls).toHaveLength(1);
  expect(calls[0].provider_id).toBe("claude");
  expect(calls[0].model).toBe("sonnet");
  expect(calls[0].reasoning_effort).toBe("high");
  expect(calls[0].prompt).toContain("Lithium stabilizes circadian rhythm.");
});

test("connected image cards and embedded note images reach the endpoint as vision inputs", async ({ page }) => {
  await blankCanvas(page);
  const requests: Array<{ messages: Array<{ role: string; content: unknown }> }> = [];
  await page.route("https://vision.example.test/v1/chat/completions", async (route) => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: 'data: {"choices":[{"delta":{"content":"## Images analyzed"}}]}\n\ndata: [DONE]\n\n',
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
  const input = await page.evaluate(async (path) => {
    const loaded = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === path);
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(loaded?.name ?? path);
    const s = store.getState();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 8;
    const context = canvas.getContext("2d")!;
    const png = (color: string) => {
      context.fillStyle = color;
      context.fillRect(0, 0, 8, 8);
      return canvas.toDataURL("image/png");
    };
    const diagram = png("red");
    const noteImage = png("blue");
    const unrelatedImage = png("green");
    const image = s.createImageNode("Red diagram", diagram, { x: -500, y: -300 });
    const note = s.createFieldNote("Image-only note", undefined, { x: -500, y: 120 });
    s.updateFieldNote(note.id, { html: '<p><img src="' + noteImage + '" alt="Blue figure"></p>' });
    s.createImageNode("Unconnected image", unrelatedImage, { x: -500, y: 500 });
    const chat = s.createChatNode({ x: 200, y: 50 });
    s.addEvidenceEdge(image.id, chat.id, "SUPPORTS");
    s.addEvidenceEdge(chat.id, note.id, "SUPPORTS");
    s.updateCliSettings({ mode: "endpoint", endpoint: "https://vision.example.test/v1", modelOverride: "vision-test" });
    return { chatId: chat.id, diagram, noteImage, unrelatedImage };
  }, storePath);

  const chat = node(page, input.chatId);
  await chat.getByRole("textbox", { name: "Chat prompt", exact: true }).fill("Compare the two images.");
  await chat.getByRole("button", { name: "Send Chat prompt" }).click();
  await expect(chat.getByRole("heading", { name: "Images analyzed" })).toBeVisible();
  expect(requests).toHaveLength(1);
  const content = requests[0].messages.find((message) => message.role === "user")?.content as Array<{
    type: string; text?: string; image_url?: { url: string };
  }>;
  expect(content[0].text).toContain("Red diagram");
  expect(content[0].text).toContain("Image-only note");
  const attached = content.filter((part) => part.type === "image_url").map((part) => part.image_url?.url);
  expect(attached).toEqual([input.diagram, input.noteImage]);
  expect(attached).not.toContain(input.unrelatedImage);
});

test("shared CLI receives the bytes of connected images including vault-relative note assets", async ({ page }) => {
  await blankCanvas(page);
  const pixel = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 4;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#834acd";
    ctx.fillRect(0, 0, 4, 4);
    return canvas.toDataURL("image/png");
  });
  await page.route("**/assets/chat-figure.png", (route) => route.fulfill({
    contentType: "image/png",
    body: Buffer.from(pixel.split(",")[1], "base64"),
  }));
  const input = await page.evaluate(async ({ path, pixel }) => {
    const loadModule = async (modulePath: string) => {
      const loaded = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === modulePath);
      return import(loaded?.name ?? modulePath);
    };
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await loadModule(path);
    const { getPlatform, setPlatformAdapter } = await loadModule("/src/kernel/platform/index.ts");
    const calls: Array<{ provider_id: string; prompt: string; images?: AiPromptImage[] }> = [];
    Object.assign(window, { chatImageRequests: calls });
    const platform = getPlatform();
    setPlatformAdapter({
      ...platform,
      cli: { ...platform.cli, streamPrompt: async (request: typeof calls[number], emit: (text: string) => void) => {
        calls.push(request);
        emit("## Visual answer");
      } },
    });
    const s = store.getState();
    s.setCliProviders([{ id: "agy", name: "Antigravity", binary: "agy", resolved_path: "/usr/bin/agy",
      available: true, version: "1.6.1", models: ["vision-test"], description: "", invocation_hint: "" }]);
    s.updateCliSettings({ mode: "agy", modelOverride: "vision-test" });
    const image = s.createImageNode("Purple figure", pixel, { x: -450, y: -220 });
    const note = s.createFieldNote("Experiment", undefined, { x: -450, y: 180 });
    s.updateFieldNote(note.id, { html: '<p>Experimental findings.</p><p><img src="assets/chat-figure.png" alt="Chart"></p><img src="assets/chat-figure.png">' });
    const chat = s.createChatNode({ x: 160, y: 50 });
    s.addEvidenceEdge(image.id, chat.id, "SUPPORTS");
    s.addEvidenceEdge(note.id, chat.id, "SUPPORTS");
    return { chatId: chat.id };
  }, { path: storePath, pixel });
  const chat = node(page, input.chatId);
  await chat.getByRole("textbox", { name: "Chat prompt", exact: true }).fill("Analyze the visuals.");
  await chat.getByRole("button", { name: "Send Chat prompt" }).click();
  await expect(chat.getByRole("heading", { name: "Visual answer" })).toBeVisible();
  const calls = await page.evaluate(() => (window as unknown as {
    chatImageRequests: Array<{ provider_id: string; prompt: string; images: AiPromptImage[] }>;
  }).chatImageRequests);
  expect(calls).toHaveLength(1);
  expect(calls[0].provider_id).toBe("agy");
  expect(calls[0].prompt).toContain("Experimental findings.");
  expect(calls[0].images.map((image) => image.dataUrl)).toEqual([pixel, pixel]);
  expect(calls[0].images.map((image) => image.label)).toEqual(["Image 1: Purple figure", "Image 2: Experiment — Chart"]);
});

test("turns typed and existing Markdown bullets into checkboxes and chains notes left and right", async ({ page }) => {
  await blankCanvas(page);
  const original = await page.evaluate(async (path) => {
    const loaded = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === path);
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(loaded?.name ?? path);
    const s = store.getState();
    const note = s.createFieldNote("Study checklist", undefined, { x: 150, y: 120 });
    s.updateFieldNote(note.id, { html: "<ul><li><p>[ ] Older bullet task</p></li></ul><p></p>" });
    return note.id;
  }, storePath);
  await node(page, original).getByRole("button", { name: /Edit in note sheet/ }).click();
  const editor = page.locator(".tiptap-editor .ProseMirror");
  await expect(editor.getByRole("checkbox")).toHaveCount(1);
  await editor.press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- [ ] New task");
  await expect(editor.getByRole("checkbox")).toHaveCount(2);
  await expect(editor.getByText("New task", { exact: true })).toBeVisible();
  await editor.getByRole("checkbox").last().check();

  await page.getByTitle("Collapse panel").click();
  for (const key of ["Tab", "Shift+Tab"]) {
    await node(page, original).locator("[data-node-header]").click({ position: { x: 6, y: 15 } });
    await page.keyboard.press(key);
    await page.getByTitle("Collapse panel").click();
  }
  const positions = await page.evaluate(async ({ path, id }) => {
    const loaded = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === path);
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(loaded?.name ?? path);
    const s = store.getState().getActiveSession();
    return s.edges.filter((edge) => edge.source === id).map((edge) => ({
      kind: edge.kind, x: s.cardLayouts[edge.target].x - s.cardLayouts[id].x,
      y: s.cardLayouts[edge.target].y - s.cardLayouts[id].y,
    }));
  }, { path: storePath, id: original });
  expect(positions).toHaveLength(2);
  expect(positions[0].x).toBeGreaterThan(0);
  expect(positions[1].x).toBeLessThan(0);
  expect(positions.every((item) => item.kind === "DERIVES" && Math.abs(item.y) < 100)).toBeTruthy();
});

test("turns modern stacks only after horizontal scrolling reaches the card boundary", async ({ page }) => {
  await page.route("**/fixture-wide-frame", (route) => route.fulfill({
    contentType: "text/html",
    body: "<!doctype html><main style='width:1900px;height:125px;background:#e4d9ff'>Wide live fixture</main>",
  }));
  await blankCanvas(page);
  const { stack, image, note } = await page.evaluate(async ({ path, pdf }) => {
    const loaded = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === path);
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(loaded?.name ?? path);
    const s = store.getState();
    const reader = s.createPdfNode({ src: pdf, title: "Wide PDF", pageCount: 1 });
    s.updatePdfNode(reader.id, { zoom: 2.2 });
    const other = s.createFieldNote("Next card");
    const live = s.spawnBrowserCardFromArticle({ title: "Wide live frame",
      url: `${location.origin}/fixture-wide-frame`, domain: "localhost",
      source_kind: "web", excerpt: "Wide", markdown: "Wide", word_count: 1, fetched_at: new Date().toISOString() });
    s.updateCardLayout(live.id, { viewMode: "live" });
    const binder = s.createStack({ x: 160, y: 125 })!;
    s.addCardToStack(binder.id, reader.id);
    s.addCardToStack(binder.id, other.id);
    s.addCardToStack(binder.id, live.id);
    s.setStackMember(binder.id, reader.id);
    return { stack: binder.id, image: reader.id, note: other.id };
  }, { path: storePath, pdf: paperPdf() });
  await expect(node(page, stack).locator(".stack-binding")).toHaveCount(0);
  const pdfScroll = node(page, image).getByTestId("pdf-page-scroll");
  await expect(pdfScroll.getByText("The trial improved sleep in 18 participants.")).toBeVisible();
  await expect.poll(() => pdfScroll.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeGreaterThan(30);
  await pdfScroll.hover();
  await page.mouse.wheel(45, 0);
  await expect.poll(() => pdfScroll.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await expect(node(page, image)).toBeVisible();
  await pdfScroll.evaluate((element) => { element.scrollLeft = element.scrollWidth; });
  await page.mouse.wheel(90, 0);
  await expect(node(page, note)).toBeVisible();
  await page.waitForTimeout(300);
  await node(page, note).locator("[data-node-header]").hover();
  await page.mouse.wheel(-100, 0);
  await expect(node(page, image)).toBeVisible();
  await node(page, stack).getByRole("button", { name: "Wide live frame", exact: true }).click();
  const liveFrame = page.locator('iframe[title="Wide live frame"]');
  const documentScroller = page.frameLocator('iframe[title="Wide live frame"]').locator("html");
  await expect(page.frameLocator('iframe[title="Wide live frame"]').getByText("Wide live fixture")).toBeVisible();
  await page.waitForTimeout(310);
  await liveFrame.hover({ position: { x: 35, y: 35 } });
  await page.mouse.wheel(80, 0);
  await expect.poll(() => documentScroller.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await expect(liveFrame).toBeVisible();
  await documentScroller.evaluate((element) => { element.scrollLeft = element.scrollWidth; });
  await page.mouse.wheel(100, 0);
  await expect(node(page, image)).toBeVisible();
});

test("crops a live web frame into a linked image", async ({ page }) => {
  await page.route("**/fixture-live-frame", (route) => route.fulfill({
    contentType: "text/html",
    body: "<!doctype html><main style='height:200px;background:#beefd9'>Crop this live fixture</main>",
  }));
  await blankCanvas(page);
  const source = await page.evaluate(async (path) => {
    Object.defineProperty(navigator, "platform", { value: "MacIntel", configurable: true });
    const loaded = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === path);
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await import(loaded?.name ?? path);
    const module = "/node_modules/@tauri-apps/api/mocks.js";
    const { mockIPC } = await import(module);
    mockIPC(async (command: string, input: { region?: { width: number; height: number }; base64Data?: string }) => {
      if (command === "capture_web_region" && input.region) {
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(input.region.width);
        canvas.height = Math.round(input.region.height);
        const context = canvas.getContext("2d")!;
        context.fillStyle = "#beefd9";
        context.fillRect(0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob>((resolve) => canvas.toBlob((result) => resolve(result!)));
        return blob.arrayBuffer();
      }
      if (command === "save_vault_image") return input.base64Data;
    });
    const s = store.getState();
    const card = s.spawnBrowserCardFromArticle({ title: "Live fixture", url: `${location.origin}/fixture-live-frame`,
      source_kind: "web", domain: "localhost", markdown: "Reader fallback", excerpt: "Reader fallback",
      word_count: 2, fetched_at: new Date().toISOString() }, undefined, { x: 100, y: 130 });
    s.updateCardLayout(card.id, { viewMode: "live" });
    return card.id;
  }, storePath);
  const frameCard = node(page, source);
  await expect(frameCard.frameLocator("iframe").getByText("Crop this live fixture")).toBeVisible();
  await frameCard.getByRole("button", { name: "Crop live web image" }).click();
  const area = await frameCard.getByTestId("web-crop-overlay").boundingBox();
  expect(area).toBeTruthy();
  await page.mouse.move(area!.x + 20, area!.y + 20);
  await page.mouse.down();
  await page.mouse.move(area!.x + 120, area!.y + 90, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator(".react-flow__node-imageCard")).toBeVisible();
  await expect(page.getByText("web crop", { exact: true })).toBeVisible();
});

test("AI Chat node supports canceling edits, paginated prompt results (1/2), deleting extra results, highlighting, side note, and right panel reading", async ({ page }) => {
  await blankCanvas(page);

  const setup = await page.evaluate(async (path) => {
    const loadModule = async (modulePath: string) => {
      const loaded = performance
        .getEntriesByType("resource")
        .find((entry) => new URL(entry.name).pathname === modulePath);
      return import(loaded?.name ?? modulePath);
    };
    const { useInvestigationStore: store }: { useInvestigationStore: Store } = await loadModule(path);
    const platformMod = await loadModule("/src/kernel/platform/index.ts");

    let runCount = 0;
    const base = platformMod.getPlatform();
    platformMod.setPlatformAdapter({
      ...base,
      cli: {
        ...base.cli,
        streamPrompt: async (request: { prompt: string }, onDelta: (text: string) => void) => {
          runCount += 1;
          if (request.prompt.includes("FAIL_ME")) {
            throw new Error("Simulated provider failure");
          }
          if (runCount === 1) {
            onDelta("## First Result\n\nAlpha circadian findings demonstrate robust stability across participants.");
          } else {
            onDelta("## Second Result\n\nBeta melatonin response confirms phase advancement in evening trials.");
          }
        },
      },
    });

    const s = store.getState();
    s.setCliProviders([
      {
        id: "claude",
        name: "Claude Code CLI",
        binary: "claude",
        resolved_path: "/usr/local/bin/claude",
        available: true,
        version: "1.0.0",
        models: ["sonnet"],
        description: "Claude Code CLI",
        invocation_hint: "claude -p <prompt>",
      },
    ]);
    s.updateCliSettings({ mode: "claude", modelOverride: "sonnet" });

    const chat = s.createChatNode({ x: 200, y: 120 });
    return { chatId: chat.id };
  }, storePath);

  const chatCard = node(page, setup.chatId);

  // 1. First prompt generation
  await chatCard.getByRole("textbox", { name: "Chat prompt", exact: true }).fill("Explain circadian rhythm");
  await chatCard.getByRole("button", { name: "Send Chat prompt" }).click();
  await expect(chatCard.getByRole("heading", { name: "First Result" })).toBeVisible();
  await expect(chatCard.getByText("Alpha circadian findings demonstrate robust stability across participants.")).toBeVisible();
  // Only 1 result -> no pagination or delete result button
  await expect(chatCard.getByTestId(`chat-pagination-${setup.chatId}`)).toHaveCount(0);
  await expect(chatCard.getByRole("button", { name: "Delete AI result" })).toHaveCount(0);

  // 2. Press Edit -> can go back via Cancel button without losing result
  await chatCard.getByRole("button", { name: "Edit Chat prompt" }).click();
  const promptBox = chatCard.getByRole("textbox", { name: "Chat prompt", exact: true });
  await expect(promptBox).toBeVisible();
  await promptBox.fill("Temporary unsent draft");
  await chatCard.getByRole("button", { name: "Cancel editing prompt" }).click();
  await expect(chatCard.getByRole("heading", { name: "First Result" })).toBeVisible();

  // 3. Press Edit -> can go back via Escape key
  await chatCard.getByRole("button", { name: "Edit Chat prompt" }).click();
  await expect(promptBox).toBeVisible();
  await promptBox.press("Escape");
  await expect(chatCard.getByRole("heading", { name: "First Result" })).toBeVisible();

  // 4. Press Edit -> failing run shows error, Cancel clears error and returns to existing result
  await chatCard.getByRole("button", { name: "Edit Chat prompt" }).click();
  await promptBox.fill("FAIL_ME please");
  await chatCard.getByRole("button", { name: "Send Chat prompt" }).click();
  await expect(chatCard.getByRole("alert")).toContainText("Simulated provider failure");
  await chatCard.getByRole("button", { name: "Cancel editing prompt" }).click();
  await expect(chatCard.getByRole("heading", { name: "First Result" })).toBeVisible();

  // 5. Edit prompt and submit -> creates paginated 1/2 and 2/2 results!
  await chatCard.getByRole("button", { name: "Edit Chat prompt" }).click();
  await promptBox.fill("Compare melatonin phase response");
  await chatCard.getByRole("button", { name: "Send Chat prompt" }).click();
  await expect(chatCard.getByRole("heading", { name: "Second Result" })).toBeVisible();
  await expect(chatCard.getByTestId(`chat-result-counter-${setup.chatId}`)).toHaveText("2 / 2");
  await expect(chatCard.getByRole("button", { name: "Delete AI result" })).toBeVisible();

  // Paginate back to 1 / 2 and verify first result
  await chatCard.getByRole("button", { name: "Previous AI result" }).click();
  await expect(chatCard.getByTestId(`chat-result-counter-${setup.chatId}`)).toHaveText("1 / 2");
  await expect(chatCard.getByRole("heading", { name: "First Result" })).toBeVisible();

  // Paginate forward to 2 / 2 and verify second result
  await chatCard.getByRole("button", { name: "Next AI result" }).click();
  await expect(chatCard.getByTestId(`chat-result-counter-${setup.chatId}`)).toHaveText("2 / 2");
  await expect(chatCard.getByRole("heading", { name: "Second Result" })).toBeVisible();

  // 6. Highlighting inside AI node (inherited from Web node) & per-result persistence
  const selectedOk = await chatCard.evaluate((el) => {
    const p = el.querySelector('[data-testid="chat-markdown"] p');
    if (!p) return false;
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    const textNode = walker.nextNode() as Text | null;
    if (!textNode || !textNode.nodeValue) return false;
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, Math.min(24, textNode.nodeValue.length));
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    p.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    return (sel?.toString().trim().length || 0) >= 5;
  });
  expect(selectedOk).toBe(true);

  const hlBar = page.getByTestId(`highlight-bar-${setup.chatId}`);
  await expect(hlBar).toBeVisible();
  await hlBar.getByRole("button", { name: "Highlight Green" }).click();
  await expect(chatCard.locator('mark[data-sl-hl][data-sl-hl-color="green"]').first()).toBeVisible();

  // Switching to page 1/2 hides page 2's highlight; returning to 2/2 restores it
  await chatCard.getByRole("button", { name: "Previous AI result" }).click();
  await expect(chatCard.locator("mark[data-sl-hl]")).toHaveCount(0);
  await chatCard.getByRole("button", { name: "Next AI result" }).click();
  await expect(chatCard.locator('mark[data-sl-hl][data-sl-hl-color="green"]').first()).toBeVisible();

  // 7. Side Note drawer (inherited from Web node)
  await chatCard.getByRole("button", { name: /Toggle side note/i }).click();
  const sideNote = page.getByTestId(`browser-side-note-${setup.chatId}`);
  await expect(sideNote).toBeVisible();
  await sideNote.locator("textarea").fill("My personal synthesis on melatonin.");
  await sideNote.locator("textarea").blur();

  // 8. Right-click context menu has full Web node actions + AI actions
  await chatCard.locator("[data-node-header]").click({ button: "right", position: { x: 40, y: 16 } });
  await expect(page.getByRole("menuitem", { name: "Edit Chat prompt" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Open in side reader/i })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Highlight selected text/i })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Extract excerpt to note/i })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Collapse card/i })).toBeVisible();
  await page.getByRole("menuitem", { name: /Open in side reader/i }).click();

  // 9. Right Inspector reading, highlight sync, personal summary sync, and pagination
  const inspector = page.getByTestId("right-inspector-panel");
  await expect(inspector).toBeVisible();
  await expect(inspector.getByRole("heading", { name: "Second Result" })).toBeVisible();
  await expect(inspector.locator('mark[data-sl-hl][data-sl-hl-color="green"]').first()).toBeVisible();
  await expect(inspector.locator("textarea").last()).toHaveValue("My personal synthesis on melatonin.");
  await expect(inspector.getByTestId(`inspector-chat-counter-${setup.chatId}`)).toHaveText("2 / 2");

  // Can paginate in Right Inspector too
  await inspector.getByRole("button", { name: "Previous AI result" }).click();
  await expect(inspector.getByTestId(`inspector-chat-counter-${setup.chatId}`)).toHaveText("1 / 2");
  await expect(inspector.getByRole("heading", { name: "First Result" })).toBeVisible();

  // Can delete result 1 from Right Inspector when > 1 result -> leaves only Second Result and hides Delete button
  await inspector.getByRole("button", { name: "Delete AI result" }).click();
  await expect(inspector.getByRole("heading", { name: "Second Result" })).toBeVisible();
  await expect(inspector.getByTestId(`inspector-chat-counter-${setup.chatId}`)).toHaveCount(0);
  await expect(inspector.getByRole("button", { name: "Delete AI result" })).toHaveCount(0);
  await expect(chatCard.getByTestId(`chat-pagination-${setup.chatId}`)).toHaveCount(0);

  // Close Right Inspector and verify Collapse/Expand + Extract quote work on AI card
  await page.getByTitle("Collapse panel").click();
  await chatCard.getByRole("button", { name: "Collapse card (M)" }).click();
  await expect(chatCard.getByRole("button", { name: "Expand card (M)" })).toBeVisible();
  await chatCard.getByRole("button", { name: "Expand card (M)" }).click();
  await expect(chatCard.getByRole("heading", { name: "Second Result" })).toBeVisible();

  const noteCountBefore = await page.locator(".react-flow__node-noteCard").count();
  await chatCard.getByRole("button", { name: /Extract quote from/i }).click();
  await expect(page.locator(".react-flow__node-noteCard")).toHaveCount(noteCountBefore + 1);
});
