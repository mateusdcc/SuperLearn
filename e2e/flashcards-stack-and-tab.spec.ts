import { test, expect, Page } from "@playwright/test";

function attachErrorGuard(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`PAGEERROR: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`CONSOLE_ERROR: ${msg.text()}`);
  });
  return errors;
}

test.describe("3D Layered Flashcard Stack Nodes & Flashcards Tab — E2E", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
  });

  test("3D layered Flashcard Stack node renders peeking layers, flips, cycles, adds cards, categorizes, and spawns with D", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    const deckNode = page.locator('[data-id="fc-bip-1"]');
    await expect(deckNode).toBeVisible();

    // 3D stacked layers visibly peek underneath the top card (3 cards -> layers 1 & 2)
    await expect(deckNode.locator('[data-stack-layer="1"]')).toBeVisible();
    await expect(deckNode.locator('[data-stack-layer="2"]')).toBeVisible();
    await expect(deckNode.getByText("1/3")).toBeVisible();

    // Cycle through stacked layers via Next button and by clicking the peeking 3D layer
    await deckNode
      .getByRole("button", { name: "Next card in Spectrum & Lithium Recall" })
      .click();
    await expect(deckNode.getByText("2/3")).toBeVisible();

    // Click the visible bottom peeking lip of the 3D stacked layer underneath
    const layer1 = deckNode.locator('[data-stack-layer="1"]');
    const lBox = await layer1.boundingBox();
    expect(lBox).not.toBeNull();
    await page.mouse.click(
      lBox!.x + lBox!.width * 0.25,
      lBox!.y + lBox!.height - 2
    );
    await expect(deckNode.getByText("3/3")).toBeVisible();

    // Flip card between Front and Back
    await expect(deckNode.getByText("Front · Prompt")).toBeVisible();
    await deckNode
      .getByRole("button", { name: "Flip card on Spectrum & Lithium Recall" })
      .click();
    await expect(deckNode.getByText("Back · Answer")).toBeVisible();

    // Add a 4th layered card to the stack and edit its Front & Back
    await deckNode
      .getByRole("button", { name: "Add card to Spectrum & Lithium Recall" })
      .click();
    await expect(deckNode.getByText("4/4")).toBeVisible();

    const frontArea = deckNode.getByLabel(
      "Front prompt for Spectrum & Lithium Recall"
    );
    await frontArea.fill("What is the therapeutic serum window of Lithium?");
    await frontArea.blur();

    await deckNode
      .getByRole("button", { name: "Flip card on Spectrum & Lithium Recall" })
      .click();
    const backArea = deckNode.getByLabel(
      "Back answer for Spectrum & Lithium Recall"
    );
    await backArea.fill("0.6 to 1.2 mEq/L with renal and thyroid monitoring.");
    await backArea.blur();

    // Press `d` on canvas to spawn a second 3D Flashcard Stack and recategorize it
    await page
      .locator(".react-flow__pane")
      .click({ position: { x: 640, y: 18 } });
    await page.keyboard.press("d");
    await expect(page.locator(".react-flow__node-flashcardCard")).toHaveCount(2);

    const newDeckCat = page.getByLabel("Category for Flashcard Stack 2");
    await newDeckCat.fill("Pharmacology");
    await newDeckCat.blur();

    // Right-click Flashcard Stack opens its dedicated context menu
    await deckNode.click({ button: "right", position: { x: 100, y: 16 } });
    const menu = page.getByRole("menu", { name: "Canvas context menu" });
    await expect(menu).toBeVisible();
    await expect(
      menu.getByRole("menuitem", { name: /Study in Flashcards tab/i })
    ).toBeVisible();
    await expect(
      menu.getByRole("menuitem", { name: /Add card to stack/i })
    ).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("Flashcards tab sits beside Canvas (no Sketch tab), saves all categorized stacks, and runs active-recall Study mode", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    // Verify top nav tab order: Canvas, Flashcards (Sketch removed)
    const navButtons = page.locator("header nav button");
    await expect(navButtons).toHaveCount(2);
    await expect(navButtons.nth(0)).toHaveText("Canvas");
    await expect(navButtons.nth(1)).toHaveText(/^Flashcards/);

    // Spawn a second Flashcard Stack on canvas in a distinct category ("Pharmacology")
    await page.keyboard.press("d");
    const catInput = page.getByLabel("Category for Flashcard Stack 2");
    await catInput.fill("Pharmacology");
    await catInput.blur();

    // Switch to Flashcards tab (between Canvas and Sketch)
    await navButtons.nth(1).click();
    const view = page.getByTestId("flashcards-workspace-view");
    await expect(view).toBeVisible();

    // Both canvas stacks are saved & visible in the Flashcards section
    await expect(view.locator('input[value="Spectrum & Lithium Recall"]')).toBeVisible();
    await expect(view.locator('input[value="Flashcard Stack 2"]')).toBeVisible();

    // Filter by category "Pharmacology" -> shows ONLY Pharmacology stack
    await view.getByRole("button", { name: /Pharmacology/i }).click();
    await expect(view.locator('input[value="Flashcard Stack 2"]')).toBeVisible();
    await expect(
      view.locator('input[value="Spectrum & Lithium Recall"]')
    ).not.toBeVisible();

    // Switch back to All and enter Study mode
    await view.getByRole("button", { name: /^All/i }).click();
    await view.getByRole("button", { name: /^Study$/i }).first().click();

    const studyCard = page.getByTestId("study-flashcard-surface");
    await expect(studyCard).toBeVisible();
    await expect(studyCard).toContainText("Front · Prompt");

    // Press Space to flip the 3D study card
    await page.keyboard.press("Space");
    await expect(studyCard).toContainText("Back · Answer");

    // Grade as Mastered -> increments mastery cleanly
    await view.getByRole("button", { name: "Mastered", exact: true }).click();

    // Return to Stacks view and verify mastery count incremented (1/5)
    await page.keyboard.press("Escape");
    await expect(view.getByText("1/5")).toBeVisible();

    // Locate stack on Canvas jumps cleanly back to Spatial Canvas
    await view.getByTitle("Locate stack on Canvas").first().click();
    await expect(page.locator(".react-flow")).toBeVisible();

    expect(errors).toEqual([]);
  });
});
