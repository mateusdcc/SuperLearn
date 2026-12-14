import { test, expect, Page } from "@playwright/test";

function attachErrorGuard(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`PAGEERROR: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`CONSOLE_ERROR: ${msg.text()}`);
  });
  return errors;
}

test.describe("Zero-Lag Typing, Cursor Modes, English Sketch, Browser Side-Notes & Obsidian Settings — E2E", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
  });

  test("typing rapidly in a note is lag-free and syncs cleanly to canvas after debounce", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    // Open starter note in right-hand TipTap editor
    await page.getByText(/Hypomania often feels productive/i).click();
    const prose = page.locator(".tiptap-editor .ProseMirror");
    await expect(prose).toBeVisible();

    await prose.click();
    const longSentence =
      " Circadian clock disruption in CLOCK and BMAL1 drives affective instability and GSK-3beta inhibition by lithium restores mood homeostasis across episodes.";

    const t0 = Date.now();
    await page.keyboard.type(longSentence, { delay: 0 });
    const elapsedMs = Date.now() - t0;

    // Rapid typing must stay snappy without synchronous full-store serialization stalls
    expect(elapsedMs).toBeLessThan(3500);
    await expect(prose).toContainText("GSK-3beta inhibition by lithium");

    // Wait briefly past debounce (320ms) and verify the synced text appears on the canvas card itself
    await page.waitForTimeout(500);
    await expect(
      page.locator('[data-id="note-bip-1"]')
    ).toContainText("GSK-3beta inhibition by lithium");

    expect(errors).toEqual([]);
  });

  test("right-click context menu opens instantaneously without animation", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    await page
      .locator(".react-flow__pane")
      .click({ button: "right", position: { x: 640, y: 18 } });

    const menu = page.getByRole("menu", { name: "Canvas context menu" });
    await expect(menu).toBeVisible();

    const animInfo = await menu.evaluate((el) => {
      const style = window.getComputedStyle(el);
      return {
        animationName: style.animationName,
        className: el.className,
      };
    });

    expect(animInfo.animationName).toBe("none");
    expect(animInfo.className).not.toMatch(/animate-in|zoom-in|fade-in/);
    expect(errors).toEqual([]);
  });

  test("single cursor keybind (V) labeled 'cursor' toggles between Pan and Select modes cleanly", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    const canvasRoot = page.locator("[data-cursor-mode]");
    const panBtn = page.getByRole("button", { name: "Pan cursor" });
    const selectBtn = page.getByRole("button", { name: "Select cursor" });
    const whisperCursorBtn = page.getByRole("button", { name: "v cursor" });

    // Defaults to Pan (Hand) mode, whisper hint labeled "cursor" with keybind "v"
    await expect(canvasRoot).toHaveAttribute("data-cursor-mode", "pan");
    await expect(panBtn).toHaveAttribute("aria-pressed", "true");
    await expect(selectBtn).toHaveAttribute("aria-pressed", "false");
    await expect(whisperCursorBtn).toBeVisible();

    // Press V -> switches to Select / Marquee mode; hint stays "v cursor"
    await page.keyboard.press("v");
    await expect(canvasRoot).toHaveAttribute("data-cursor-mode", "select");
    await expect(selectBtn).toHaveAttribute("aria-pressed", "true");
    await expect(panBtn).toHaveAttribute("aria-pressed", "false");
    await expect(whisperCursorBtn).toBeVisible();

    // Press V again -> toggles right back to Pan / Hand mode
    await page.keyboard.press("v");
    await expect(canvasRoot).toHaveAttribute("data-cursor-mode", "pan");
    await expect(panBtn).toHaveAttribute("aria-pressed", "true");
    await expect(whisperCursorBtn).toBeVisible();

    // Clicking the whisper "v cursor" pill and toolbar buttons also toggle cleanly
    await whisperCursorBtn.click();
    await expect(canvasRoot).toHaveAttribute("data-cursor-mode", "select");
    await panBtn.click();
    await expect(canvasRoot).toHaveAttribute("data-cursor-mode", "pan");
    await selectBtn.click();
    await expect(canvasRoot).toHaveAttribute("data-cursor-mode", "select");

    // Dragging a marquee selection box across nodes in Select mode MUST NOT select text inside nodes
    const wikiNode = page.locator('[data-id="src-bip-wiki-1"]');
    const wBox = await wikiNode.boundingBox();
    expect(wBox).not.toBeNull();

    // Start drag on open canvas margin above the Wikipedia card, sweep right through its body text
    const startX = Math.max(12, wBox!.x - 24);
    const startY = Math.max(64, wBox!.y - 22);
    const endX = wBox!.x + wBox!.width * 0.72;
    const endY = wBox!.y + wBox!.height * 0.6;

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 10 });

    // Mid-drag: marquee guard active & zero text selected inside nodes
    await expect(canvasRoot).toHaveAttribute("data-marquee-dragging", "true");
    const midSelection = await page.evaluate(
      () => window.getSelection()?.toString().trim() || ""
    );
    expect(midSelection).toBe("");

    await page.mouse.up();
    await expect(canvasRoot).not.toHaveAttribute("data-marquee-dragging", "true");
    const endSelection = await page.evaluate(
      () => window.getSelection()?.toString().trim() || ""
    );
    expect(endSelection).toBe("");
    await expect(
      page.getByTestId("highlight-bar-src-bip-wiki-1")
    ).not.toBeVisible();

    expect(errors).toEqual([]);
  });

  test("Browser cards have a minimalist external sliding Note drawer that does not resize the card or header", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    const wikiNode = page.locator('[data-id="src-bip-wiki-1"]');
    const toggleBtn = page.getByRole("button", {
      name: "Toggle side note for Bipolar disorder",
    });
    const sidePanel = page.getByTestId("browser-side-note-src-bip-wiki-1");

    await expect(sidePanel).not.toBeVisible();

    const beforeBox = await wikiNode.boundingBox();
    expect(beforeBox).not.toBeNull();

    // Open minimalist external Note drawer on the Bipolar disorder browser card
    await toggleBtn.click();
    await expect(sidePanel).toBeVisible();
    // Wait briefly for spring slide-out drawer animation to settle
    await page.waitForTimeout(350);

    const afterBox = await wikiNode.boundingBox();
    const drawerBox = await sidePanel.boundingBox();
    expect(afterBox).not.toBeNull();
    expect(drawerBox).not.toBeNull();

    // Browser card & its header MUST NOT resize when the note drawer opens
    expect(Math.abs(afterBox!.width - beforeBox!.width)).toBeLessThan(2);
    // Note drawer MUST sit OUTSIDE to the right of the browser card with matching height
    expect(drawerBox!.x).toBeGreaterThanOrEqual(
      afterBox!.x + afterBox!.width - 2
    );
    expect(Math.abs(drawerBox!.height - afterBox!.height)).toBeLessThan(6);

    // Type researcher's personal opinion/summary directly in the minimalist drawer
    const summaryBox = page.getByLabel("Personal summary for Bipolar disorder");
    await summaryBox.fill(
      "Bipolar II requires hypomania without psychosis; unopposed SSRIs risk affective switch."
    );
    await summaryBox.blur();

    // Collapse drawer and verify it slides back and disappears cleanly
    await toggleBtn.click();
    await expect(sidePanel).not.toBeVisible();

    // Re-open via Browser card right-click menu and verify summary persisted
    await wikiNode.click({ button: "right", position: { x: 160, y: 18 } });
    await page
      .getByRole("menuitem", { name: /Show side summary note/i })
      .click();
    await expect(sidePanel).toBeVisible();
    await expect(summaryBox).toHaveValue(
      "Bipolar II requires hypomania without psychosis; unopposed SSRIs risk affective switch."
    );

    // Open Source Reader in Right Inspector -> verify personal summary box is synced there too
    await wikiNode.click({ button: "right", position: { x: 160, y: 18 } });
    await page.getByRole("menuitem", { name: /Open in side reader/i }).click();
    await expect(
      page.getByTestId("right-inspector-panel").locator("textarea")
    ).toHaveValue(
      "Bipolar II requires hypomania without psychosis; unopposed SSRIs risk affective switch."
    );

    expect(errors).toEqual([]);
  });

  test("Obsidian-like Settings panel opens with Cmd/Ctrl+, and customizes Editor, Canvas, and Hotkeys live", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    // Open Settings via Cmd+, / Ctrl+,
    await page.keyboard.press("ControlOrMeta+,");
    const dialog = page.getByTestId("obsidian-settings-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("General & Interface")).toBeVisible();

    // Search settings filter works like Obsidian
    const searchInput = dialog.getByLabel("Search settings");
    await searchInput.fill("font");
    await expect(dialog.getByText("Editor & Notes")).toBeVisible();
    await searchInput.fill("");

    // Switch to Canvas & Graph and change default cursor mode to Select (V)
    await dialog.getByRole("button", { name: "Canvas & Graph" }).click();
    await expect(dialog.getByText("Canvas & Graph Physics")).toBeVisible();
    await dialog.getByRole("combobox").first().click();
    await page.getByRole("option", { name: /Select \/ Marquee/i }).click();

    // Switch to Hotkeys and rebind "New personal field note" from N -> Q
    await dialog.getByRole("button", { name: "Hotkeys" }).click();
    const rebindNoteBtn = dialog.getByRole("button", {
      name: "Rebind New personal field note",
    });
    await rebindNoteBtn.click();
    await expect(rebindNoteBtn).toHaveText("Press key...");
    await page.keyboard.press("q");
    await expect(rebindNoteBtn).toHaveText("Q");

    // Close Settings with Escape
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();

    // Verify live Canvas settings applied: Select cursor mode active & custom `q` creates note!
    await expect(page.locator("[data-cursor-mode]")).toHaveAttribute(
      "data-cursor-mode",
      "select"
    );
    const notesBefore = await page
      .locator(".react-flow__node-noteCard")
      .count();
    await page.keyboard.press("q");
    await expect(page.locator(".react-flow__node-noteCard")).toHaveCount(
      notesBefore + 1
    );

    // Re-open Settings with Cmd+, -> Data & Reset -> Reset settings restores Pan mode & defaults
    await page.keyboard.press("ControlOrMeta+,");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Data & Reset" }).click();
    await dialog.getByRole("button", { name: "Reset settings" }).click();
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-cursor-mode]")).toHaveAttribute(
      "data-cursor-mode",
      "pan"
    );

    expect(errors).toEqual([]);
  });

  test("collapsing and uncollapsing Note & Wikipedia cards is instant and deleting linked goal items leaves no dangling edges", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    const noteNode = page.locator('[data-id="note-bip-1"]');
    const wikiNode = page.locator('[data-id="src-bip-wiki-1"]');

    // Rapidly collapse & uncollapse Note card via button and keyboard M
    await noteNode.hover();
    const t0 = Date.now();
    await noteNode.getByRole("button", { name: "Collapse note (M)" }).click();
    await expect(noteNode).toHaveCSS("height", "52px");
    await noteNode.getByRole("button", { name: "Expand note (M)" }).click();
    await expect(noteNode).not.toHaveCSS("height", "52px");
    await noteNode.getByText(/Hypomania often feels productive/i).click();
    await page.keyboard.press("m");
    await expect(noteNode).toHaveCSS("height", "52px");
    await page.keyboard.press("m");
    await expect(noteNode).not.toHaveCSS("height", "52px");
    const noteToggleMs = Date.now() - t0;
    expect(noteToggleMs).toBeLessThan(2000);

    // Rapidly collapse & uncollapse Wikipedia Browser card via its header chevron (keeps parsed Markdown mounted!)
    const collapseWikiBtn = wikiNode.getByRole("button", { name: /Collapse card/i });
    const t1 = Date.now();
    await collapseWikiBtn.click();
    await expect(wikiNode).toHaveCSS("height", "86px");
    await wikiNode.getByRole("button", { name: /Expand card/i }).click();
    await expect(wikiNode).not.toHaveCSS("height", "86px");
    await expect(wikiNode.getByText("Core Spectrum Subtypes")).toBeVisible();
    const wikiToggleMs = Date.now() - t1;
    expect(wikiToggleMs).toBeLessThan(2000);

    // Deleting a linked Goal item cleanly removes its attached edge with zero React Flow warnings/errors
    const goalEdge = page.getByTestId("edge-label-edge-bip-3");
    await expect(goalEdge).toBeVisible();
    const goalNode = page.locator('[data-id="goal-bip-1"]');
    await goalNode.getByTitle("Remove item").first().click({ force: true });
    await expect(goalEdge).not.toBeVisible();

    expect(errors).toEqual([]);
  });

  test("highlighting text directly on web/Wikipedia nodes persists, syncs to reader, and supports remove + undo", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    const wikiNode = page.locator('[data-id="src-bip-wiki-1"]');
    await expect(wikiNode).toBeVisible();

    // Select a real passage inside the Bipolar disorder article and fire mouseup
    const selectedOk = await wikiNode.evaluate((node) => {
      const p = node.querySelector(".prose p");
      if (!p) return false;
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      const textNodes: Text[] = [];
      let cur = walker.nextNode() as Text | null;
      while (cur) {
        if ((cur.nodeValue || "").trim().length > 0) textNodes.push(cur);
        cur = walker.nextNode() as Text | null;
      }
      if (textNodes.length < 2) return false;
      const range = document.createRange();
      range.setStart(textNodes[0], 0);
      const endNode = textNodes[Math.min(2, textNodes.length - 1)];
      range.setEnd(endNode, Math.min(18, endNode.nodeValue?.length || 0));
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      p.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      return (sel?.toString().trim().length || 0) >= 5;
    });
    expect(selectedOk).toBe(true);

    // Highlight bar appears with color swatches + Highlight button
    const hlBar = page.getByTestId("highlight-bar-src-bip-wiki-1");
    await expect(hlBar).toBeVisible();
    await hlBar.getByRole("button", { name: "Highlight Green" }).click();

    // Persistent <mark data-sl-hl> renders right inside the Wikipedia card in green!
    const marksInCard = wikiNode.locator('mark[data-sl-hl][data-sl-hl-color="green"]');
    await expect(marksInCard.first()).toBeVisible();

    // Also synced to the Right Inspector Source Reader!
    await wikiNode.click({ button: "right", position: { x: 160, y: 18 } });
    await page.getByRole("menuitem", { name: /Open in side reader/i }).click();
    const inspector = page.getByTestId("right-inspector-panel");
    await expect(
      inspector.locator('mark[data-sl-hl][data-sl-hl-color="green"]').first()
    ).toBeVisible();
    await page.getByTitle("Collapse panel").click();

    // Clicking the highlighted passage in the card opens the quiet remove bar, and Remove + Undo work
    await marksInCard.first().click();
    await wikiNode.getByRole("button", { name: "Remove highlight" }).click();
    await expect(wikiNode.locator("mark[data-sl-hl]")).toHaveCount(0);

    // Cmd/Ctrl+Z restores the highlight!
    await page.keyboard.press("ControlOrMeta+z");
    await expect(marksInCard.first()).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("auto-layout (A) arranges connected knowledge as a strict left-to-right reading tree with zero overlap", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    // Trigger sequential L->R reading tree layout via `a`
    await page.keyboard.press("a");
    await expect(page.getByText(/Arranged reading tree/i)).toBeVisible();
    await page.waitForTimeout(450);

    // Starter directed chain:
    //   Col 0: src-bip-wiki-1 & goal-bip-1 -> Col 1: note-bip-1 -> Col 2: src-bip-wiki-2
    const wiki1 = await page
      .locator('[data-id="src-bip-wiki-1"]')
      .boundingBox();
    const goal1 = await page.locator('[data-id="goal-bip-1"]').boundingBox();
    const note1 = await page.locator('[data-id="note-bip-1"]').boundingBox();
    const wiki2 = await page
      .locator('[data-id="src-bip-wiki-2"]')
      .boundingBox();

    expect(wiki1).not.toBeNull();
    expect(goal1).not.toBeNull();
    expect(note1).not.toBeNull();
    expect(wiki2).not.toBeNull();

    // Strict left-to-right reading sequence: Col 0 < Col 1 < Col 2
    expect(wiki1!.x + wiki1!.width).toBeLessThan(note1!.x);
    expect(goal1!.x + goal1!.width).toBeLessThan(note1!.x);
    expect(note1!.x + note1!.width).toBeLessThan(wiki2!.x);

    // Col 0 siblings (wiki1 & goal1) are aligned in the same column with zero vertical overlap
    expect(Math.abs(wiki1!.x - goal1!.x)).toBeLessThan(6);
    const topCol0 = wiki1!.y < goal1!.y ? wiki1! : goal1!;
    const botCol0 = wiki1!.y < goal1!.y ? goal1! : wiki1!;
    expect(botCol0.y).toBeGreaterThanOrEqual(topCol0.y + topCol0.height - 2);

    expect(errors).toEqual([]);
  });
});
