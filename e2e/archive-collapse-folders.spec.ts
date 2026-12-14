import { test, expect, Page } from "@playwright/test";

function attachErrorGuard(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`PAGEERROR: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`CONSOLE_ERROR: ${msg.text()}`);
  });
  return errors;
}

test.describe("Collapsible Archival Summary Notes, @Mentions, Zoom & Nested Output Inheritance — E2E", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
  });

  test("collapses a section into an Archival Summary Note with typed outputs, @mention autocomplete, zoom-in navigation, and Left Sidebar folder tree", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    // Right-click the "Diagnostic Boundaries & Spectrum" section frame -> Collapse section into Archive
    const spectrumGroup = page.locator('[data-id="grp-bip-spectrum"]');
    await expect(spectrumGroup).toBeVisible();
    await spectrumGroup.click({ button: "right", position: { x: 500, y: 20 } });
    const menu = page.getByRole("menu", { name: "Canvas context menu" });
    await expect(menu).toBeVisible();
    await menu
      .getByRole("menuitem", { name: /Collapse section into Archive/i })
      .click();

    // Collapsed member cards leave root canvas; new Archival Summary Note appears
    await expect(page.locator('[data-id="src-bip-wiki-1"]')).toHaveCount(0);
    await expect(page.locator('[data-id="note-bip-1"]')).toHaveCount(0);

    const archiveNode = page.locator("[data-archive-node]").first();
    await expect(archiveNode).toBeVisible();
    await expect(archiveNode).toContainText("Archive");
    await expect(archiveNode).toContainText("2 items");

    // Add multiple custom labeled output ports (e.g., "biology of bipolarity")
    const addOutInput = archiveNode.getByLabel(/Add output port for/i);
    await addOutInput.fill("biology of bipolarity");
    await addOutInput.press("Enter");
    await addOutInput.fill("clinical differentiation");
    await addOutInput.press("Enter");

    await expect(
      archiveNode.locator('input[value="biology of bipolarity"]')
    ).toBeVisible();
    await expect(
      archiveNode.locator('input[value="clinical differentiation"]')
    ).toBeVisible();

    // Branch a linked note directly from the "biology of bipolarity" output port
    await archiveNode
      .getByRole("button", { name: "Push note from output biology of bipolarity" })
      .click();
    await expect(
      page.locator(".react-flow__edgelabel-renderer").getByText("biology of bipolarity")
    ).toBeVisible();

    // Open Archive Summary Editor -> type @ to trigger @mention autocomplete of internal cards!
    await archiveNode
      .getByRole("button", { name: /Edit summary for/i })
      .click();
    const editorPanel = page.getByTestId("archive-note-editor");
    await expect(editorPanel).toBeVisible();

    const prose = editorPanel.locator(".ProseMirror");
    await prose.click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Core diagnosis relies on @Bip", { delay: 12 });

    const mentionMenu = editorPanel.getByTestId("archive-mention-menu");
    await expect(mentionMenu).toBeVisible();
    await expect(mentionMenu).toContainText("Bipolar disorder");
    await page.keyboard.press("Enter");

    await expect(mentionMenu).not.toBeVisible();
    await expect(
      prose.locator('[data-archive-mention="src-bip-wiki-1"]')
    ).toContainText("@Bipolar disorder");

    // Zoom inside the archive via the Archive card's Open button -> zoom-in scope + breadcrumb bar!
    await archiveNode
      .getByRole("button", { name: /Zoom into archive/i })
      .click();
    const breadcrumb = page.getByTestId("archive-breadcrumb-bar");
    await expect(breadcrumb).toBeVisible();
    await expect(breadcrumb).toContainText("Root Canvas");
    await expect(breadcrumb).toContainText("Diagnostic Boundaries & Spectrum");

    // Both collapsed cards live cleanly inside the archive scope!
    await expect(page.locator('[data-id="src-bip-wiki-1"]')).toBeVisible();
    await expect(page.locator('[data-id="note-bip-1"]')).toBeVisible();
    await expect(page.locator("[data-archive-node]")).toHaveCount(0);

    // Click Back on breadcrumb bar -> zooms cleanly back out to Root Canvas
    await breadcrumb
      .getByRole("button", { name: "Zoom out to parent canvas" })
      .click();
    await expect(breadcrumb).not.toBeVisible();
    await expect(page.locator("[data-archive-node]")).toHaveCount(1);

    const explorer = page.getByTestId("vault-file-explorer");
    await explorer.getByTestId(/^sidebar-archive-folder-/)
      .getByText("Diagnostic Boundaries & Spectrum", { exact: true }).click();

    await expect(page.getByTestId("archive-breadcrumb-bar")).toBeVisible();
    await expect(page.locator('[data-id="src-bip-wiki-1"]')).toBeVisible();

    const branch = explorer.getByTestId(/^sidebar-archive-branch-/);
    await expect(branch.getByTestId(/^sidebar-archive-folder-/))
      .toHaveCSS("background-color", "rgb(243, 234, 216)");
    await expect(branch).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(branch.getByText("Unipolar vs Bipolar Clues")).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("supports nested Archives inside Archives with inherited outputs and toggleable inherited visibility", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    // 1. Create Child Archive from Diagnostic Boundaries & Spectrum section
    const spectrumGroup = page.locator('[data-id="grp-bip-spectrum"]');
    await spectrumGroup.click({ button: "right", position: { x: 500, y: 20 } });
    await page
      .getByRole("menuitem", { name: /Collapse section into Archive/i })
      .click();

    const childArchive = page.locator("[data-archive-node]").first();
    await expect(childArchive).toBeVisible();

    // Add a distinctive output port to Child Archive
    const childAddOut = childArchive.getByLabel(/Add output port for/i);
    await childAddOut.fill("circadian clock genes");
    await childAddOut.press("Enter");
    await expect(
      childArchive.locator('input[value="circadian clock genes"]')
    ).toBeVisible();

    // 2. Select Child Archive + Lithium card (Shift+Click) and collapse BOTH into a Parent Archive!
    await childArchive.click({ position: { x: 120, y: 12 } });
    await page
      .locator('[data-id="src-bip-wiki-2"]')
      .click({ modifiers: ["Shift"], position: { x: 140, y: 18 } });

    await page
      .getByRole("button", { name: "Collapse selection into Archive (⇧G)" })
      .click();

    // Now on Root Canvas there is 1 Parent Archive containing Child Archive (1 sub) + Lithium!
    const parentArchive = page.locator("[data-archive-node]").first();
    await expect(page.locator("[data-archive-node]")).toHaveCount(1);
    await expect(parentArchive).toContainText("1 folder");

    // Parent Archive inherits "circadian clock genes" from Child Archive AND adds its own!
    const inheritedRows = parentArchive.locator('[data-inherited="true"]');
    await expect(inheritedRows.first()).toBeVisible();
    await expect(parentArchive).toContainText("circadian clock genes");
    await expect(parentArchive).toContainText("↳ Diagnostic Boundaries & Spectrum");

    // Add Parent's own output port
    const parentAddOut = parentArchive.getByLabel(/Add output port for/i);
    await parentAddOut.fill("master bipolar synthesis");
    await parentAddOut.press("Enter");
    await expect(
      parentArchive.locator('input[value="master bipolar synthesis"]')
    ).toBeVisible();

    // Toggle visibility of inherited outputs OFF -> inherited ports hide, own outputs stay visible!
    const inheritedToggle = parentArchive.getByRole("button", {
      name: /Toggle inherited outputs for/i,
    });
    await expect(inheritedToggle).toHaveAttribute("aria-pressed", "true");
    await inheritedToggle.click();
    await expect(inheritedToggle).toHaveAttribute("aria-pressed", "false");
    await expect(parentArchive.locator('[data-inherited="true"]')).toHaveCount(0);
    await expect(
      parentArchive.locator('input[value="master bipolar synthesis"]')
    ).toBeVisible();

    // Toggle visibility of inherited outputs back ON -> inherited ports return!
    await inheritedToggle.click();
    await expect(inheritedToggle).toHaveAttribute("aria-pressed", "true");
    await expect(parentArchive).toContainText("circadian clock genes");

    // Zoom into Parent Archive -> see Child Archive + Lithium inside -> zoom into Child Archive!
    await parentArchive
      .getByRole("button", { name: /Zoom into archive/i })
      .click();
    await expect(page.locator('[data-id="src-bip-wiki-2"]')).toBeVisible();
    const nestedChildCard = page.locator("[data-archive-node]").first();
    await expect(nestedChildCard).toBeVisible();

    await nestedChildCard
      .getByRole("button", { name: /Zoom into archive/i })
      .click();
    const breadcrumb = page.getByTestId("archive-breadcrumb-bar");
    await expect(breadcrumb).toContainText("Root Canvas");
    await expect(breadcrumb).toContainText("Diagnostic Boundaries & Spectrum");
    await expect(page.locator('[data-id="src-bip-wiki-1"]')).toBeVisible();

    // Escape steps cleanly back up to Parent, then Root Canvas
    await page.keyboard.press("Escape");
    await expect(page.locator('[data-id="src-bip-wiki-2"]')).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(breadcrumb).not.toBeVisible();
    await expect(page.locator("[data-archive-node]")).toHaveCount(1);

    expect(errors).toEqual([]);
  });
});
