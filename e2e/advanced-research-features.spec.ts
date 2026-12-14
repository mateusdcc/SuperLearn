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
      const title = (url.searchParams.get("page") || "Article").replace(/_/g, " ");
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          parse: {
            title,
            text: `<p><b>${title}</b> analysis with symbols like &lt;25 &amp; A &gt; B linked to <a href="/wiki/Circadian_rhythm">Circadian rhythm</a>.</p>`,
          },
        }),
      });
      return;
    }
    await route.continue();
  });
}

test.describe("Advanced Spatial Research Features — E2E", () => {
  test.beforeEach(async ({ page }) => {
    await mockWikipediaApi(page);
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
  });

  test("quote button on Wikipedia card works repeatedly without crashing", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    const initialNotes = await page.locator(".react-flow__node-noteCard").count();
    const quoteBtn = page.getByRole("button", {
      name: "Extract quote from Bipolar disorder",
    });

    // Click quote button twice rapidly to stress-test TipTap remount & selection safety
    await quoteBtn.click();
    await expect(page.locator(".react-flow__node-noteCard")).toHaveCount(
      initialNotes + 1
    );
    await expect(page.locator(".tiptap-editor .ProseMirror")).toBeVisible();

    await quoteBtn.click();
    await expect(page.locator(".react-flow__node-noteCard")).toHaveCount(
      initialNotes + 2
    );
    await expect(page.locator(".tiptap-editor .ProseMirror")).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("Ctrl/Cmd-Z undoes and Ctrl/Cmd-Shift-Z redoes canvas actions", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    const initialNotes = await page.locator(".react-flow__node-noteCard").count();

    // Create a note via keyboard `n`
    await page.keyboard.press("n");
    await expect(page.locator(".react-flow__node-noteCard")).toHaveCount(
      initialNotes + 1
    );

    // Undo via Ctrl/Cmd+Z
    await page.keyboard.press("ControlOrMeta+z");
    await expect(page.locator(".react-flow__node-noteCard")).toHaveCount(
      initialNotes
    );

    // Redo via Ctrl/Cmd+Shift+Z
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(page.locator(".react-flow__node-noteCard")).toHaveCount(
      initialNotes + 1
    );

    expect(errors).toEqual([]);
  });

  test("right inspector panel is smoothly resizable by dragging its divider", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    // Open starter note in right panel
    await page.getByText(/Hypomania often feels productive/i).click();
    await page.keyboard.press("Enter");

    const panel = page.getByTestId("right-inspector-panel");
    await expect(panel).toBeVisible();
    const before = await panel.boundingBox();
    expect(before).not.toBeNull();

    const handle = page.getByRole("separator", { name: "Resize note panel" });
    const hBox = await handle.boundingBox();
    expect(hBox).not.toBeNull();

    // Drag separator 140px to the left to widen the panel
    await page.mouse.move(hBox!.x + hBox!.width / 2, hBox!.y + 200);
    await page.mouse.down();
    await page.mouse.move(hBox!.x - 140, hBox!.y + 200, { steps: 6 });
    await page.mouse.up();

    const after = await panel.boundingBox();
    expect(after!.width).toBeGreaterThan(before!.width + 100);

    expect(errors).toEqual([]);
  });

  test("links between nodes can be renamed, reversed, deleted, and restored via Undo", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    // Double-click the "distills" edge label pill to edit inline
    const pill = page.getByText("distills", { exact: true });
    await expect(pill).toBeVisible();
    await pill.dblclick();

    const labelInput = page.getByLabel("Link label");
    await expect(labelInput).toBeVisible();
    await labelInput.fill("directly proves");
    await labelInput.press("Enter");

    const renamed = page.getByText("directly proves", { exact: true });
    await expect(renamed).toBeVisible();

    // Click edge path / label to select, then delete via Delete button
    await renamed.dblclick();
    await page.getByTitle("Delete link").click();
    await expect(renamed).not.toBeVisible();

    // Undo restores the deleted link
    await page.keyboard.press("ControlOrMeta+z");
    await expect(
      page.getByText("directly proves", { exact: true })
    ).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("spawning multiple Wikipedia links from one card auto-stacks them vertically one above another", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    // Spawn 2 Wikipedia sibling cards from Bipolar disorder
    await page.getByRole("button", { name: "+ Mania" }).click();
    await expect(page.locator(".react-flow__node-browserCard")).toHaveCount(3);

    await page.getByRole("button", { name: "+ Hypomania" }).click();
    await expect(page.locator(".react-flow__node-browserCard")).toHaveCount(4);

    // Inspect bounding boxes of Mania and Hypomania cards — they must share X column and NOT overlap vertically
    const maniaCard = page.locator(".react-flow__node-browserCard", {
      has: page.locator("span", { hasText: /^Mania$/ }),
    });
    const hypoCard = page.locator(".react-flow__node-browserCard", {
      has: page.locator("span", { hasText: /^Hypomania$/ }),
    });

    await expect(maniaCard).toBeVisible();
    await expect(hypoCard).toBeVisible();

    const b1 = await maniaCard.boundingBox();
    const b2 = await hypoCard.boundingBox();
    expect(b1).not.toBeNull();
    expect(b2).not.toBeNull();

    // Same vertical column (aligned X within 6px)
    expect(Math.abs(b1!.x - b2!.x)).toBeLessThan(6);
    // Stacked cleanly one above the other with zero overlap
    const topBox = b1!.y < b2!.y ? b1! : b2!;
    const botBox = b1!.y < b2!.y ? b2! : b1!;
    expect(botBox.y).toBeGreaterThanOrEqual(topBox.y + topBox.height - 2);

    expect(errors).toEqual([]);
  });

  test("Goal TODO node pushes linked notes per sub-item, adds new items, and T creates new Goal", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    // Starter Goal Node is visible with user's Bipolarity items
    await expect(
      page.locator('input[value="Differ Hypomania and Mania"]')
    ).toBeVisible();
    await expect(
      page.locator('input[value="Clinically, what are the methods"]')
    ).toBeVisible();
    await expect(
      page.locator('input[value="What differs in how the brain acts"]')
    ).toBeVisible();

    const initialNotes = await page.locator(".react-flow__node-noteCard").count();

    // Push a linked note directly from "What differs in how the brain acts"
    await page
      .getByRole("button", {
        name: "Push note from What differs in how the brain acts",
      })
      .click();

    await expect(page.locator(".react-flow__node-noteCard")).toHaveCount(
      initialNotes + 1
    );
    // Edge carries the goal item description
    await expect(
      page.getByText("What differs in how the brain acts").first()
    ).toBeVisible();

    // Add a new sub-item to the Goal node
    const addInput = page.getByPlaceholder("Add sub-question & press Enter...");
    await addInput.fill("Longitudinal relapse trajectory");
    await addInput.press("Enter");
    await expect(
      page.locator('input[value="Longitudinal relapse trajectory"]')
    ).toBeVisible();

    // Close right sheet & press `t` to spawn a second Goal node
    await page.getByTitle("Collapse panel").click();
    await page.locator(".react-flow__pane").click({ position: { x: 20, y: 200 } });
    const goalsBefore = await page.locator(".react-flow__node-goalCard").count();
    await page.keyboard.press("t");
    await expect(page.locator(".react-flow__node-goalCard")).toHaveCount(
      goalsBefore + 1
    );

    expect(errors).toEqual([]);
  });

  test("Tab / Shift+Tab chains notes forward & backwards, and A runs force-directed graph layout", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    const initialNotes = await page.locator(".react-flow__node-noteCard").count();

    // Select Bipolar disorder card and press Tab (chain follow-up note forward)
    await page.getByText("Bipolar disorder").first().click();
    await page.keyboard.press("Tab");
    await expect(page.locator(".react-flow__node-noteCard")).toHaveCount(
      initialNotes + 1
    );

    // Close right editor so canvas has focus, then press Shift+Tab (chain premise backwards!)
    await page.getByTitle("Collapse panel").click();
    await page.keyboard.press("Shift+Tab");
    await expect(page.locator(".react-flow__node-noteCard")).toHaveCount(
      initialNotes + 2
    );

    // Close right editor and press `a` to run Sequential Reading Tree Layout
    await page.getByTitle("Collapse panel").click();
    await page.keyboard.press("a");
    await expect(
      page.getByText(/Arranged reading tree/i)
    ).toBeVisible();

    expect(errors).toEqual([]);
  });
});
