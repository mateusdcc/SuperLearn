import { test, expect, Page } from "@playwright/test";

function attachErrorGuard(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`PAGEERROR: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`CONSOLE_ERROR: ${msg.text()}`);
  });
  return errors;
}

test.describe("AI Canvas Organizer (Reads Links, Deletes & Moves Arrows) — E2E", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
  });

  test("AI button reads all cards & web links, deletes redundant arrows, moves/reverses backward arrows, adds semantic links, and supports 1-step Undo", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    let linkPreviewRequests = 0;

    await page.route(
      /en\.wikipedia\.org\/api\/rest_v1\/page\/summary\//,
      async (route) => {
        linkPreviewRequests++;
        const slug = decodeURIComponent(
          route.request().url().split("/summary/")[1] || "Topic"
        );
        const title = slug.replace(/_/g, " ");
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            title,
            description: `Clinical overview of ${title}`,
            extract: `${title} plays a key role in bipolar spectrum differentiation, circadian dysregulation, and lithium stabilization.`,
          }),
        });
      }
    );

    await page.route(/en\.wikipedia\.org\/w\/api\.php/, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ query: { pages: [] } }),
      });
    });

    await page.goto("/");

    const initialEdges = await page.locator(".react-flow__edge").count();
    expect(initialEdges).toBe(3);

    // 1. Add a redundant reverse duplicate arrow (note-bip-1 -> src-bip-wiki-1) alongside existing src-bip-wiki-1 -> note-bip-1
    await page
      .locator('[data-id="note-bip-1"]')
      .click({ button: "right", position: { x: 120, y: 18 } });
    await page
      .getByRole("menuitem", { name: /Link to another card/i })
      .click();
    await page
      .locator('[data-id="src-bip-wiki-1"]')
      .click({ position: { x: 140, y: 18 } });
    await expect(page.locator(".react-flow__edge")).toHaveCount(initialEdges + 1);

    // 2. Add a backward generic arrow (fc-bip-1 Flashcard -> src-bip-wiki-1 Browser card)
    await page
      .locator('[data-id="fc-bip-1"]')
      .click({ button: "right", position: { x: 100, y: 16 } });
    await page
      .getByRole("menuitem", { name: /Link to another card/i })
      .click();
    await page
      .locator('[data-id="src-bip-wiki-1"]')
      .click({ position: { x: 140, y: 18 } });
    const messyEdgeCount = initialEdges + 2;
    await expect(page.locator(".react-flow__edge")).toHaveCount(messyEdgeCount);

    // Click the dedicated "Organize canvas with AI" button on the canvas toolbar
    await page.getByRole("button", { name: "Organize canvas with AI" }).click();
    const dialog = page.getByTestId("ai-organize-dialog");
    await expect(dialog).toBeVisible();

    // Verify all capabilities are visible & enabled by default
    await expect(
      dialog.getByRole("button", { name: "Read links" })
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      dialog.getByRole("button", { name: "Delete arrows" })
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      dialog.getByRole("button", { name: "Move arrows" })
    ).toHaveAttribute("aria-pressed", "true");

    // Provide optional focus instruction and run AI organizer
    await dialog
      .getByLabel("AI organization instruction")
      .fill("Remove duplicate arrows and orient recall cards right");
    await dialog.getByRole("button", { name: "Analyze & Organize" }).click();

    const planPreview = dialog.getByTestId("ai-organize-plan-preview");
    await expect(planPreview).toBeVisible();

    // AI genuinely read ALL cards AND fetched linked web pages
    await expect(planPreview).toContainText(/Read 5 cards · \d+ links/i);
    expect(linkPreviewRequests).toBeGreaterThan(0);

    // AI detected & proposed deleting the duplicate arrow AND moving/reversing the backward arrow
    await expect(planPreview).toContainText(/Delete Arrows/i);
    await expect(planPreview).toContainText(/Redundant duplicate arrow/i);
    await expect(planPreview).toContainText(/Move \/ Update Arrows/i);
    await expect(planPreview).toContainText(/reversed direction/i);

    // Apply the AI Organization plan
    await dialog.getByRole("button", { name: "Apply AI Organization" }).click();
    await expect(dialog).not.toBeVisible();

    // Verify moved arrow now points forward: Bipolar disorder (src-bip-wiki-1) -> Spectrum & Lithium Recall (fc-bip-1)
    await expect(
      page.locator('[aria-label="Edge from src-bip-wiki-1 to fc-bip-1"]')
    ).toBeVisible();
    // Backward edge fc-bip-1 -> src-bip-wiki-1 is gone!
    await expect(
      page.locator('[aria-label="Edge from fc-bip-1 to src-bip-wiki-1"]')
    ).toHaveCount(0);

    // Duplicate reverse edge note-bip-1 -> src-bip-wiki-1 was deleted while original distills edge remains!
    await expect(
      page.locator('[aria-label="Edge from note-bip-1 to src-bip-wiki-1"]')
    ).toHaveCount(0);
    await expect(
      page.locator('[aria-label="Edge from src-bip-wiki-1 to note-bip-1"]')
    ).toHaveCount(1);

    // Single Ctrl/Cmd+Z reverts the ENTIRE AI reorganization atomically!
    await page.keyboard.press("ControlOrMeta+z");
    await expect(page.locator(".react-flow__edge")).toHaveCount(messyEdgeCount);
    await expect(
      page.locator('[aria-label="Edge from fc-bip-1 to src-bip-wiki-1"]')
    ).toHaveCount(1);

    expect(errors).toEqual([]);
  });

  test("right-click pane menu opens AI Organizer and capability toggles restrict arrow deletion/movement", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);

    await page.route(/en\.wikipedia\.org\//, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          title: "Topic",
          extract: "Bipolar spectrum overview.",
        }),
      });
    });

    await page.goto("/");

    // Add a reverse duplicate arrow first so Delete would normally trigger
    await page
      .locator('[data-id="note-bip-1"]')
      .click({ button: "right", position: { x: 120, y: 18 } });
    await page
      .getByRole("menuitem", { name: /Link to another card/i })
      .click();
    await page
      .locator('[data-id="src-bip-wiki-1"]')
      .click({ position: { x: 140, y: 18 } });

    // Open AI Organizer from right-click pane menu
    await page
      .locator(".react-flow__pane")
      .click({ button: "right", position: { x: 1180, y: 18 } });
    const menu = page.getByRole("menu", { name: "Canvas context menu" });
    await expect(menu).toBeVisible();
    await menu
      .getByRole("menuitem", { name: /Organize canvas with AI/i })
      .click();

    const dialog = page.getByTestId("ai-organize-dialog");
    await expect(dialog).toBeVisible();

    // Disable Delete arrows & Move arrows capabilities
    await dialog.getByRole("button", { name: "Delete arrows" }).click();
    await dialog.getByRole("button", { name: "Move arrows" }).click();
    await dialog.getByRole("button", { name: "Analyze & Organize" }).click();

    const planPreview = dialog.getByTestId("ai-organize-plan-preview");
    await expect(planPreview).toBeVisible();
    await expect(planPreview).not.toContainText(/Delete Arrows/i);
    await expect(planPreview).not.toContainText(/Move \/ Update Arrows/i);

    expect(errors).toEqual([]);
  });
});
