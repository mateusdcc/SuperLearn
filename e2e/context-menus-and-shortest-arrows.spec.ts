import { test, expect, Page } from "@playwright/test";

function attachErrorGuard(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`PAGEERROR: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`CONSOLE_ERROR: ${msg.text()}`);
  });
  return errors;
}

async function mockWikipediaApi(page: Page) {
  await page.route(/en\.wikipedia\.org\/w\/api\.php/, async (route) => {
    const url = new URL(route.request().url());
    const action = url.searchParams.get("action");
    if (action === "parse") {
      const title = (url.searchParams.get("page") || "Article").replace(
        /_/g,
        " "
      );
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          parse: {
            title,
            text: `<p><b>${title}</b> clinical research page with <a href="/wiki/Circadian_rhythm">Circadian rhythm</a> link.</p>`,
          },
        }),
      });
      return;
    }
    await route.continue();
  });
}

test.describe("Complete Right-Click Context Menus & Shortest-Side Arrows — E2E", () => {
  test.beforeEach(async ({ page }) => {
    await mockWikipediaApi(page);
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
  });

  test("right-clicking empty canvas pane creates notes, goals, sections, and undoes from cursor menu", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    const pane = page.locator(".react-flow__pane");
    const initialNotes = await page
      .locator(".react-flow__node-noteCard")
      .count();
    const initialGoals = await page
      .locator(".react-flow__node-goalCard")
      .count();
    const initialGroups = await page
      .locator(".react-flow__node-sectionGroup")
      .count();

    // Right-click empty canvas area (bottom-right open space)
    await pane.click({ button: "right", position: { x: 1140, y: 600 } });
    const menu = page.getByRole("menu", { name: "Canvas context menu" });
    await expect(menu).toBeVisible();
    await menu.getByRole("menuitem", { name: "Nodes", exact: true }).click();
    const nodesMenu = page.getByRole("menu", { name: "Nodes submenu", exact: true });
    await nodesMenu.getByRole("menuitem", { name: "Sources", exact: true }).click();
    await expect(page.getByRole("menu", { name: "Sources submenu" }).getByRole("menuitem", { name: /Append Wikipedia \/ Web page/i })).toBeVisible();

    // Create a note at cursor
    await nodesMenu.getByRole("menuitem", { name: "Notes & learning", exact: true }).click();
    await page.getByRole("menu", { name: "Notes & learning submenu" }).getByRole("menuitem", { name: /New note here/i }).click();
    await expect(page.locator(".react-flow__node-noteCard")).toHaveCount(
      initialNotes + 1
    );

    // Right-click a fresh empty pane coordinate -> create Goal / TODO
    await pane.click({ button: "right", position: { x: 980, y: 610 } });
    await expect(menu).toBeVisible();
    await menu.getByRole("menuitem", { name: "Nodes", exact: true }).click();
    await nodesMenu.getByRole("menuitem", { name: "Notes & learning", exact: true }).click();
    await page.getByRole("menu", { name: "Notes & learning submenu" }).getByRole("menuitem", { name: /New goal \/ TODO here/i }).click();
    await expect(page.locator(".react-flow__node-goalCard")).toHaveCount(
      initialGoals + 1
    );

    // Right-click another empty pane coordinate (open top margin) -> create Section Group
    await pane.click({ button: "right", position: { x: 360, y: 18 } });
    await expect(menu).toBeVisible();
    await menu.getByRole("menuitem", { name: "Nodes", exact: true }).click();
    await nodesMenu.getByRole("menuitem", { name: "Organization", exact: true }).click();
    await page.getByRole("menu", { name: "Organization submenu" })
      .getByRole("menuitem", { name: /New section group here/i })
      .click();
    await expect(page.locator(".react-flow__node-sectionGroup")).toHaveCount(
      initialGroups + 1
    );

    // Right-click empty top-right margin pane coordinate -> Undo directly from context menu
    await pane.click({ button: "right", position: { x: 1180, y: 18 } });
    await expect(menu).toBeVisible();
    await menu.getByRole("menuitem", { name: /Undo:/i }).click();
    await expect(page.locator(".react-flow__node-sectionGroup")).toHaveCount(
      initialGroups
    );

    expect(errors).toEqual([]);
  });

  test("right-clicking browser card, note card, goal card, section frame, and subgoal HUD executes all actions", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    const menu = page.getByRole("menu", { name: "Canvas context menu" });

    // 1. Browser / Wikipedia Card right-click
    const wikiNode = page.locator('[data-id="src-bip-wiki-1"]');
    await wikiNode.click({ button: "right", position: { x: 160, y: 18 } });
    await expect(menu).toBeVisible();
    await expect(
      menu.getByRole("menuitem", { name: /Open in side reader/i })
    ).toBeVisible();
    await expect(
      menu.getByRole("menuitem", { name: /Extract excerpt to note/i })
    ).toBeVisible();
    // Pick Lavender color swatch via right-click menu
    await menu.getByRole("button", { name: "Color Lavender" }).click();
    await expect(wikiNode.locator("[data-card-surface]")).toHaveClass(
      /bg-\[#f3f0ff\]/
    );

    // 2. Field Note Card right-click -> Duplicate note
    const notesBefore = await page
      .locator(".react-flow__node-noteCard")
      .count();
    const noteNode = page.locator('[data-id="note-bip-1"]');
    await noteNode.click({ button: "right", position: { x: 120, y: 18 } });
    await expect(menu).toBeVisible();
    await menu.getByRole("menuitem", { name: /Duplicate note/i }).click();
    await expect(page.locator(".react-flow__node-noteCard")).toHaveCount(
      notesBefore + 1
    );

    // 3. Goal / TODO Card right-click -> Add sub-question item
    const goalNode = page.locator('[data-id="goal-bip-1"]');
    await goalNode.click({ button: "right", position: { x: 140, y: 18 } });
    await expect(menu).toBeVisible();
    await menu.getByRole("menuitem", { name: /Add sub-question item/i }).click();
    await expect(
      goalNode.locator('input[value="New sub-question"]')
    ).toBeVisible();

    // 4. Section Group right-click -> New note inside section
    const notesBeforeGroup = await page
      .locator(".react-flow__node-noteCard")
      .count();
    const groupNode = page.locator('[data-id="grp-bip-spectrum"]');
    // Right-click empty top-right corner of the section group frame
    await groupNode.click({ button: "right", position: { x: 500, y: 20 } });
    await expect(menu).toBeVisible();
    await menu
      .getByRole("menuitem", { name: /New note inside section/i })
      .click();
    await expect(page.locator(".react-flow__node-noteCard")).toHaveCount(
      notesBeforeGroup + 1
    );

    // 5. Subgoals HUD item right-click -> Spawn Goal card on canvas
    await page.keyboard.press("s");
    const goalsBeforeHud = await page
      .locator(".react-flow__node-goalCard")
      .count();
    await page.getByText("Spectrum & Diagnostic Boundaries").click({
      button: "right",
    });
    const spawnGoalItem = page.getByRole("menuitem", {
      name: /Spawn Goal card on canvas/i,
    });
    await expect(spawnGoalItem).toBeVisible();
    await spawnGoalItem.click();
    await expect(page.locator(".react-flow__node-goalCard")).toHaveCount(
      goalsBeforeHud + 1
    );

    expect(errors).toEqual([]);
  });

  test("right-clicking a link pill renames, changes type, reverses, and deletes the link", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    const menu = page.getByRole("menu", { name: "Canvas context menu" });
    const edgePill = page.getByTestId("edge-label-edge-bip-1");
    await expect(edgePill).toBeVisible();

    // Right-click the "distills" edge pill -> Rename link label
    await edgePill.click({ button: "right" });
    await expect(menu).toBeVisible();
    await menu.getByRole("menuitem", { name: /Rename link label/i }).click();

    const labelInput = page.getByLabel("Link label");
    await expect(labelInput).toBeVisible();
    await labelInput.fill("proves boundary");
    await labelInput.press("Enter");
    await expect(edgePill).toContainText("proves boundary");

    // Right-click again -> Change kind to Contradicts
    await edgePill.click({ button: "right" });
    await expect(menu).toBeVisible();
    await menu.getByRole("button", { name: "Contradicts" }).click();

    // Right-click again -> Reverse direction
    await edgePill.click({ button: "right" });
    await expect(menu).toBeVisible();
    await menu.getByRole("menuitem", { name: /Reverse direction/i }).click();
    await expect(page.getByText(/Reversed link direction/i)).toBeVisible();

    // Right-click again -> Delete link
    await edgePill.click({ button: "right" });
    await expect(menu).toBeVisible();
    await menu.getByRole("menuitem", { name: /Delete link/i }).click();
    await expect(edgePill).not.toBeVisible();

    expect(errors).toEqual([]);
  });

  test("right-clicking inside Right Inspector Source Reader and TipTap Note Editor opens context actions", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    // 1. Open Source Reader via right-click on Bipolar disorder card
    const wikiNode = page.locator('[data-id="src-bip-wiki-1"]');
    await wikiNode.click({ button: "right", position: { x: 160, y: 18 } });
    await page
      .getByRole("menuitem", { name: /Open in side reader/i })
      .click();

    const inspector = page.getByTestId("right-inspector-panel");
    await expect(inspector).toBeVisible();
    await expect(inspector.getByRole("heading", { name: "Bipolar disorder" })).toBeVisible();

    // Right-click inside the Source Reader body -> Extract selection / excerpt to note
    const notesBefore = await page
      .locator(".react-flow__node-noteCard")
      .count();
    await inspector.getByText("Core Spectrum Subtypes").click({
      button: "right",
    });
    const extractMenuItem = page.getByRole("menuitem", {
      name: /Extract selection \/ excerpt to note/i,
    });
    await expect(extractMenuItem).toBeVisible();
    await extractMenuItem.click();
    await expect(page.locator(".react-flow__node-noteCard")).toHaveCount(
      notesBefore + 1
    );

    // 2. Now the newly created note is open in the TipTap Note Editor -> right-click inside editor
    const editor = inspector.locator(".tiptap-editor");
    await expect(editor).toBeVisible();
    await editor.click({ button: "right", position: { x: 80, y: 40 } });
    const dupMenuItem = page.getByRole("menuitem", { name: /Duplicate note/i });
    await expect(dupMenuItem).toBeVisible();
    await dupMenuItem.click();
    await expect(page.locator(".react-flow__node-noteCard")).toHaveCount(
      notesBefore + 2
    );

    expect(errors).toEqual([]);
  });

  test("arrows dynamically choose the shortest exit/entry side on drag, Wikipedia link spawn, and Force-Directed layout", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    const edge1 = page.getByTestId("edge-label-edge-bip-1");
    await expect(edge1).toBeVisible();
    // Initially src-bip-wiki-1 is to the left of note-bip-1 => shortest path is right -> left
    await expect(edge1).toHaveAttribute("data-edge-handles", "right->left");

    // Drag note-bip-1 directly BELOW src-bip-wiki-1 by grabbing the note body
    const wikiBox = await page
      .locator('[data-id="src-bip-wiki-1"]')
      .boundingBox();
    const noteBox = await page.locator('[data-id="note-bip-1"]').boundingBox();
    expect(wikiBox).not.toBeNull();
    expect(noteBox).not.toBeNull();

    const startX = noteBox!.x + noteBox!.width / 2;
    const startY = noteBox!.y + noteBox!.height / 2;
    // Target center aligned horizontally with wikiBox, well below wikiBox bottom
    const dropBelowX = wikiBox!.x + wikiBox!.width / 2;
    const dropBelowY = wikiBox!.y + wikiBox!.height + noteBox!.height / 2 + 40;

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(dropBelowX, dropBelowY, { steps: 14 });
    await page.mouse.up();

    // Shortest side must dynamically flip from right->left to bottom->top!
    await expect(edge1).toHaveAttribute("data-edge-handles", "bottom->top");

    // Now drag note-bip-1 strictly to the LEFT of src-bip-wiki-1
    // First pan viewport right twice so there is plenty of open canvas left of src-bip-wiki-1
    await page.keyboard.press("Shift+ArrowLeft");
    await page.waitForTimeout(200);
    await page.keyboard.press("Shift+ArrowLeft");
    await page.waitForTimeout(220);

    const wikiAfterPan = await page
      .locator('[data-id="src-bip-wiki-1"]')
      .boundingBox();
    const noteAfterBelow = await page
      .locator('[data-id="note-bip-1"]')
      .boundingBox();
    expect(wikiAfterPan).not.toBeNull();
    expect(noteAfterBelow).not.toBeNull();

    // Grab the note body (zIndex 20 because selected) and drop it clearly left of wikiAfterPan
    await page.mouse.move(
      noteAfterBelow!.x + noteAfterBelow!.width / 2,
      Math.min(680, noteAfterBelow!.y + 50)
    );
    await page.mouse.down();
    await page.mouse.move(
      Math.max(40, wikiAfterPan!.x - noteAfterBelow!.width / 2 - 48),
      wikiAfterPan!.y + wikiAfterPan!.height / 2,
      { steps: 14 }
    );
    await page.mouse.up();

    // Shortest side must dynamically flip to left->right!
    await expect(edge1).toHaveAttribute("data-edge-handles", "left->right");

    // Click "+ Mania" link on Bipolar disorder card -> spawned arrow must pick shortest side
    await page.getByRole("button", { name: "+ Mania" }).click();
    await expect(page.locator(".react-flow__node-browserCard")).toHaveCount(3);

    const spawnedEdge = page
      .locator('[data-testid^="edge-label-"]', { hasText: /^link$/ })
      .first();
    await expect(spawnedEdge).toBeVisible();
    await expect(spawnedEdge).toHaveAttribute(
      "data-edge-handles",
      "right->left"
    );

    // Run Sequential Reading Tree Layout via right-click pane menu (open top margin)
    const pane = page.locator(".react-flow__pane");
    await pane.click({ button: "right", position: { x: 640, y: 18 } });
    await page
      .getByRole("menuitem", { name: /Arrange reading tree/i })
      .click();
    await expect(page.getByText(/Arranged reading tree/i)).toBeVisible();

    // Wait briefly for fitView animation to settle
    await page.waitForTimeout(450);

    // Every rendered edge must have a resolved shortest-side handle pair (any cardinal or goal-item side)
    const allEdgeLabels = page.locator('[data-testid^="edge-label-"]');
    const edgeCount = await allEdgeLabels.count();
    expect(edgeCount).toBeGreaterThanOrEqual(4);

    for (let i = 0; i < edgeCount; i++) {
      const handles = await allEdgeLabels
        .nth(i)
        .getAttribute("data-edge-handles");
      expect(handles).toMatch(
        /^(left|right|top|bottom|item-(?:left|right)-.+)->(left|right|top|bottom|item-(?:left|right)-.+)$/
      );
    }

    expect(errors).toEqual([]);
  });

  test("manually placed arrows keep their exact user-chosen in/out sides on drag, auto-layout, and reverse", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    const srcTopHandle = page.locator(
      '[data-id="src-bip-wiki-1"] .react-flow__handle[data-handleid="top"]'
    );
    const tgtBottomHandle = page.locator(
      '[data-id="src-bip-wiki-2"] .react-flow__handle[data-handleid="bottom"]'
    );

    const sBox = await srcTopHandle.boundingBox();
    const tBox = await tgtBottomHandle.boundingBox();
    expect(sBox).not.toBeNull();
    expect(tBox).not.toBeNull();

    // Manually drag an arrow from TOP of Bipolar disorder to BOTTOM of Lithium
    await page.mouse.move(sBox!.x + sBox!.width / 2, sBox!.y + sBox!.height / 2);
    await page.mouse.down();
    await page.mouse.move(tBox!.x + tBox!.width / 2, tBox!.y + tBox!.height / 2, {
      steps: 14,
    });
    await page.mouse.up();

    const manualEdge = page
      .locator('[data-testid^="edge-label-"]', { hasText: /^supports$/ })
      .first();
    await expect(manualEdge).toBeVisible();
    await expect(manualEdge).toHaveAttribute("data-edge-handles", "top->bottom");

    // 1. Drag Lithium card down/left — manual arrow sides MUST NOT change!
    const wiki2Box = await page
      .locator('[data-id="src-bip-wiki-2"]')
      .boundingBox();
    expect(wiki2Box).not.toBeNull();
    await page.mouse.move(wiki2Box!.x + 60, wiki2Box!.y + 14);
    await page.mouse.down();
    await page.mouse.move(wiki2Box!.x - 80, wiki2Box!.y + 120, { steps: 10 });
    await page.mouse.up();
    await expect(manualEdge).toHaveAttribute("data-edge-handles", "top->bottom");

    // 2. Run Sequential Reading Tree auto-layout (A) — manual arrow sides MUST NOT change!
    await page.keyboard.press("a");
    await expect(page.getByText(/Arranged reading tree/i)).toBeVisible();
    await page.waitForTimeout(420);
    await expect(manualEdge).toHaveAttribute("data-edge-handles", "top->bottom");

    // 3. Run Tidy Grid layout (Shift+A) — manual arrow sides MUST NOT change!
    await page.keyboard.press("Shift+A");
    await page.waitForTimeout(420);
    await expect(manualEdge).toHaveAttribute("data-edge-handles", "top->bottom");

    // 4. Reverse manually placed edge -> swaps exact pinned sides (bottom->top), never auto-reroutes to right->left!
    await manualEdge.click({ button: "right" });
    await page.getByRole("menuitem", { name: /Reverse direction/i }).click();
    await expect(manualEdge).toHaveAttribute("data-edge-handles", "bottom->top");

    expect(errors).toEqual([]);
  });
});
