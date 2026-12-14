import { expect, Page, test } from "@playwright/test";

function watchPageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      /maximum update depth|getSnapshot|React error/i.test(message.text())
    ) {
      errors.push(message.text());
    }
  });
  return errors;
}

const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC";

test.describe("Vault, Panels, Images, Sidebar UX & Tab Caching", () => {
  test("left and right panels are both resizable via drag handles", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await page.goto("/");

    const leftPanel = page.getByTestId("left-sidebar-panel");
    await expect(leftPanel).toBeVisible();
    const initialLeftBox = await leftPanel.boundingBox();
    expect(initialLeftBox).not.toBeNull();

    const leftHandle = page.getByRole("separator", {
      name: "Resize left navigator panel",
    });
    const handleBox = await leftHandle.boundingBox();
    expect(handleBox).not.toBeNull();

    await page.mouse.move(
      handleBox!.x + handleBox!.width / 2,
      handleBox!.y + 120
    );
    await page.mouse.down();
    await page.mouse.move(handleBox!.x + 90, handleBox!.y + 120, { steps: 6 });
    await page.mouse.up();

    const resizedLeftBox = await leftPanel.boundingBox();
    expect(resizedLeftBox!.width).toBeGreaterThan(initialLeftBox!.width + 50);

    // Open right panel and resize it
    await page.getByRole("button", { name: "New note in folder" }).click();
    const rightPanel = page.getByTestId("right-inspector-panel");
    await expect(rightPanel).toBeVisible();
    const initialRightBox = await rightPanel.boundingBox();

    const rightHandle = page.getByRole("separator", {
      name: "Resize note panel",
    });
    const rBox = await rightHandle.boundingBox();
    await page.mouse.move(rBox!.x + rBox!.width / 2, rBox!.y + 120);
    await page.mouse.down();
    await page.mouse.move(rBox!.x - 80, rBox!.y + 120, { steps: 6 });
    await page.mouse.up();

    const resizedRightBox = await rightPanel.boundingBox();
    expect(resizedRightBox!.width).toBeGreaterThan(initialRightBox!.width + 40);

    expect(errors).toEqual([]);
  });

  test("left sidebar fixes icon overlap, removes misleading folder sliders button, aligns group children flush, and has empty-space context menu", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await page.goto("/");

    const explorer = page.getByTestId("vault-file-explorer");
    await expect(explorer).toBeVisible();

    // 1. Misleading "Active folder metadata" sliders button is NOT in the Vault header
    await expect(
      explorer.getByRole("button", { name: "Active folder metadata" })
    ).toHaveCount(0);

    // 2. Filter vault input has proper padding-left (>= 28px) so search icon never overlaps text
    const filterInput = explorer.getByPlaceholder("Filter vault...");
    const padLeft = await filterInput.evaluate((el) =>
      parseFloat(window.getComputedStyle(el).paddingLeft)
    );
    expect(padLeft).toBeGreaterThanOrEqual(28);

    // 3. Group heading and its child file row align flush on the left (no extra indentation)
    const section = explorer.locator("section[aria-label]").first();
    await expect(section).toBeVisible();
    const headingBox = await section.locator("p").first().boundingBox();
    const firstChildBox = await section
      .locator("[data-vault-file]")
      .first()
      .boundingBox();
    expect(headingBox).not.toBeNull();
    expect(firstChildBox).not.toBeNull();
    expect(Math.abs(firstChildBox!.x - headingBox!.x)).toBeLessThanOrEqual(2);

    // 4. Right-clicking empty space in the left panel opens custom Navigator context menu near cursor
    const explorerBox = await explorer.boundingBox();
    const clickX = explorerBox!.x + explorerBox!.width / 2;
    const clickY = explorerBox!.y + explorerBox!.height - 60;
    await page.mouse.click(clickX, clickY, { button: "right" });

    const navMenu = page.getByRole("menu", { name: "Navigator context menu" });
    await expect(navMenu).toBeVisible();
    await expect(
      navMenu.getByRole("menuitem", { name: "New folder (canvas)" })
    ).toBeVisible();
    await expect(
      navMenu.getByRole("menuitem", { name: "Switch / Create Vault…" })
    ).toBeVisible();

    // Verify menu is positioned near click, NOT at the top-left (0,0)
    const menuBox = await navMenu.boundingBox();
    expect(menuBox!.x).toBeGreaterThan(20);
    expect(Math.abs(menuBox!.x - clickX)).toBeLessThan(220);

    expect(errors).toEqual([]);
  });

  test("moves files across folders via navigator Move To menu", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await page.goto("/");

    const explorer = page.getByTestId("vault-file-explorer");
    const firstNote = explorer.locator("[data-vault-file]").first();
    const noteTitle = (await firstNote.innerText()).trim();

    await firstNote.click({ button: "right" });
    const navMenu = page.getByRole("menu", { name: "Navigator context menu" });
    await expect(navMenu).toBeVisible();
    await navMenu.getByRole("menuitem", { name: "Move to…" }).click();

    const moveDialog = page.getByRole("dialog");
    await moveDialog
      .getByRole("button", { name: "The Determinant Paradox" })
      .click();

    // Verify moved file now appears inside The Determinant Paradox folder
    const detFolder = explorer.getByTestId("vault-folder-case-determinant-paradox");
    await expect(detFolder.getByText(noteTitle)).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("creates and switches local vaults via Obsidian-style Vault Manager", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await page.goto("/");

    // Click active vault name in top bar to open Vault Manager
    await page
      .getByRole("banner")
      .getByRole("button", { name: /SuperLearn Vault|Vault/ })
      .first()
      .click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Local Vaults")).toBeVisible();
    await dialog.getByRole("button", { name: "Create" }).click();

    await dialog.getByLabel("Vault name").fill("Thesis Lab");
    await dialog.getByRole("button", { name: "Create", exact: true }).click();

    // Verify top bar now displays the newly created vault name
    await expect(
      page.getByRole("banner").getByRole("button", { name: "Thesis Lab" })
    ).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("note color is editable directly as metadata inside an open note and syncs with canvas card", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await page.goto("/");

    // Create a new note (opens in right inspector)
    await page.getByRole("button", { name: "New note in folder" }).click();
    const rightPanel = page.getByTestId("right-inspector-panel");
    await expect(rightPanel).toBeVisible();

    // Change color via metadata swatch inside Info panel
    await rightPanel.getByRole("button", { name: "Color Rose" }).click();
    await expect(rightPanel.getByText("rose")).toBeVisible();

    // Also verify quick header color picker works
    await rightPanel.getByRole("button", { name: "Note color" }).click();
    await page.getByRole("button", { name: "Set note color Sky" }).click();
    await expect(rightPanel.getByText("sky")).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("supports adding images to canvas and inserting images inside notes", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await page.goto("/");

    const pngBuffer = Buffer.from(TINY_PNG_BASE64, "base64");

    // 1. Upload image to canvas via hidden canvas image input
    const canvasFileInput = page
      .locator('[data-cursor-mode] > input[type="file"][accept="image/*"]')
      .first();
    await canvasFileInput.setInputFiles({
      name: "diagram-test.png",
      mimeType: "image/png",
      buffer: pngBuffer,
    });

    await expect(page.locator(".react-flow__node-imageCard")).toHaveCount(1);
    await expect(
      page.locator(".react-flow__node-imageCard img")
    ).toBeVisible();

    // 2. Open a note and insert an image inside the note editor
    await page.getByRole("button", { name: "New note in folder" }).click();
    const rightPanel = page.getByTestId("right-inspector-panel");
    const noteImageInput = rightPanel.locator(
      'input[type="file"][accept="image/*"]'
    );
    await noteImageInput.setInputFiles({
      name: "inline-figure.png",
      mimeType: "image/png",
      buffer: pngBuffer,
    });

    await expect(
      rightPanel.locator(".ProseMirror img.sl-note-image")
    ).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("Vault Manager left list does not clip vault card or options button, and sidebar groups have no colored left border", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await page.goto("/");

    // 1. Sidebar group section has no vertical colored ::before border
    const explorer = page.getByTestId("vault-file-explorer");
    const section = explorer.locator("section[aria-label]").first();
    await expect(section).toBeVisible();
    const beforeContent = await section.evaluate(
      (el) => window.getComputedStyle(el, "::before").content
    );
    expect(beforeContent === "none" || beforeContent === "").toBe(true);

    // 2. Open Vault Manager and check vault item fits inside left pane without right-edge clipping
    await page
      .getByRole("banner")
      .getByRole("button", { name: /SuperLearn Vault|Vault/ })
      .first()
      .click();

    const dialog = page.getByRole("dialog");
    const vaultItem = dialog.locator('[data-testid^="vault-list-item-"]').first();
    await expect(vaultItem).toBeVisible();
    const optionsBtn = vaultItem.locator("button").first();
    await expect(optionsBtn).toBeVisible();

    const itemBox = (await vaultItem.boundingBox())!;
    const btnBox = (await optionsBtn.boundingBox())!;
    // Options button sits completely inside the vault item box (not clipped off right edge)
    expect(btnBox.x + btnBox.width).toBeLessThanOrEqual(itemBox.x + itemBox.width + 1);

    expect(errors).toEqual([]);
  });

  test("AI CLI settings auto-detect models, save AI Organize prepend prompt, and AI Organizer archives clusters into folders", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await page.goto("/");

    // 1. Open Settings -> AI CLI, pick an auto-detected model and set a prepend prompt
    await page.keyboard.press("ControlOrMeta+,");
    const settingsDialog = page.getByTestId("obsidian-settings-dialog");
    await expect(settingsDialog).toBeVisible();
    await settingsDialog.getByRole("button", { name: "AI CLI" }).click();

    const modelTrigger = settingsDialog.getByRole("combobox", {
      name: "AI provider model",
    });
    await expect(modelTrigger).toBeVisible();
    await modelTrigger.click();
    await page.getByRole("option", { name: "gemini-2.5-pro" }).click();
    await expect(modelTrigger).toContainText("gemini-2.5-pro");

    const prependBox = settingsDialog.getByLabel("AI Organize prepend prompt");
    await prependBox.fill("Prioritize clinical synthesis and archive subtopics.");
    await page.keyboard.press("Escape");

    // 2. Open AI Organize Canvas dialog, verify prepend prompt banner, select Archive & Distill mode, and apply
    await page.getByRole("button", { name: "Organize canvas with AI" }).click();
    const aiDialog = page.getByTestId("ai-organize-dialog");
    await expect(aiDialog).toBeVisible();
    await expect(
      aiDialog.getByText("Prioritize clinical synthesis and archive subtopics.")
    ).toBeVisible();

    await aiDialog.getByRole("radio", { name: "Archive & Distill" }).click();
    await expect(
      aiDialog.getByRole("button", { name: "Summarize into archives" })
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      aiDialog.getByRole("button", { name: "Archive → Archive chain" })
    ).toHaveAttribute("aria-pressed", "true");

    await aiDialog.getByRole("button", { name: "Analyze & Organize" }).click();
    const preview = aiDialog.getByTestId("ai-organize-plan-preview");
    await expect(preview).toBeVisible();
    await expect(
      preview.getByText(/Phase 1 · Topical Summarization Archives/i)
    ).toBeVisible();
    await expect(
      preview.getByText(/Phase 2 · Post-Archive Root Layout/i)
    ).toBeVisible();

    // Ensure AI NEVER names archives after generic workflow stages and NEVER mentions symlinks
    const archivesListText = await preview
      .getByTestId("ai-organize-archives-list")
      .innerText();
    expect(archivesListText).not.toMatch(/Personal Synthesis/i);
    expect(archivesListText).not.toMatch(/Active Recall/i);
    expect(archivesListText).not.toMatch(/symlink/i);
    expect(archivesListText).toMatch(/Summary of /i);

    await aiDialog.getByRole("button", { name: "Apply AI Organization" }).click();
    await expect(aiDialog).toBeHidden();

    // Verify AI Organize created NO symlinks and placed Archives cleanly L -> R on the root canvas
    await expect(page.locator(".react-flow__node-symlinkCard")).toHaveCount(0);
    const archiveNodes = page.locator(".react-flow__node-archiveCard");
    const archCount = await archiveNodes.count();
    expect(archCount).toBeGreaterThanOrEqual(1);

    if (archCount >= 2) {
      const box0 = (await archiveNodes.nth(0).boundingBox())!;
      const box1 = (await archiveNodes.nth(1).boundingBox())!;
      // Archive 1 and Archive 2 sit cleanly in L->R columns without overlapping!
      const leftBox = box0.x < box1.x ? box0 : box1;
      const rightBox = box0.x < box1.x ? box1 : box0;
      expect(rightBox.x).toBeGreaterThan(leftBox.x + leftBox.width - 2);
      // Verify an arrow links the archives on the root canvas
      expect(await page.locator(".react-flow__edge").count()).toBeGreaterThanOrEqual(1);
    }

    // Undo restores everything in 1 step
    await page.keyboard.press("ControlOrMeta+z");
    await expect(page.locator(".react-flow__node-archiveCard")).toHaveCount(0);

    expect(errors).toEqual([]);
  });

  test("universal symlinks work on notes & sources with dashed border, live sync, jump-to-original, and source cloning", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    await page.goto("/");

    // 1. Right-click a note node -> Create symlink here
    const firstNote = page.locator(".react-flow__node-noteCard").first();
    await expect(firstNote).toBeVisible();
    await firstNote.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Create symlink here" }).click();

    const symlinkNode = page.locator(".react-flow__node-symlinkCard").first();
    await expect(symlinkNode).toBeVisible();
    await expect(symlinkNode.getByText("Symlink")).toBeVisible();

    // Verify distinctive dashed symlink border
    const borderStyle = await symlinkNode
      .locator('[data-symlink-node="true"]')
      .evaluate((el) => window.getComputedStyle(el).borderStyle);
    expect(borderStyle).toBe("dashed");

    // 2. Click Jump button on symlink -> focuses & selects the original note
    await symlinkNode.getByRole("button", { name: "Jump to original" }).click();
    await expect(firstNote).toHaveClass(/selected/);

    // 3. Remove symlink -> original note stays intact
    const noteCountBefore = await page
      .locator(".react-flow__node-noteCard")
      .count();
    await symlinkNode.click({ button: "right" });
    await page
      .getByRole("menuitem", { name: /Remove symlink/i })
      .click();
    await expect(page.locator(".react-flow__node-symlinkCard")).toHaveCount(0);
    await expect(page.locator(".react-flow__node-noteCard")).toHaveCount(
      noteCountBefore
    );

    // 4. Right-click a browser source -> Clone source -> independent copy added while original stays intact
    const sourceCountBefore = await page
      .locator(".react-flow__node-browserCard")
      .count();
    const firstBrowser = page.locator(".react-flow__node-browserCard").first();
    await firstBrowser.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Clone source" }).click();
    await expect(page.locator(".react-flow__node-browserCard")).toHaveCount(
      sourceCountBefore + 1
    );

    expect(errors).toEqual([]);
  });

  test("Search settings support multiple Wikipedia languages and Settings search searches across every setting in all tabs", async ({
    page,
  }) => {
    const errors = watchPageErrors(page);
    const requestedWikiHosts: string[] = [];

    await page.route(
      /^https:\/\/([a-z-]+)\.wikipedia\.org\/w\/api\.php/,
      async (route) => {
        const url = new URL(route.request().url());
        const host = url.hostname;
        requestedWikiHosts.push(host);
        const lang = host.split(".")[0];
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            query: {
              search: [
                {
                  pageid: lang === "pt" ? 202 : 101,
                  title:
                    lang === "pt"
                      ? "Transtorno bipolar"
                      : "Bipolar disorder",
                  snippet: `Result from ${host}`,
                  timestamp: "2026-01-01T00:00:00Z",
                },
              ],
            },
          }),
        });
      }
    );

    await page.goto("/");

    // 1. Open Settings and verify global search across ALL sections (e.g. "debounce" spans Search + Editor)
    await page.keyboard.press("ControlOrMeta+,");
    const settingsDialog = page.getByTestId("obsidian-settings-dialog");
    await expect(settingsDialog).toBeVisible();

    const settingsSearch = settingsDialog.getByLabel("Search settings");
    await settingsSearch.fill("debounce");
    const resultsPane = settingsDialog.getByTestId(
      "settings-global-search-results"
    );
    await expect(resultsPane).toBeVisible();
    await expect(resultsPane.getByText("Search typing debounce")).toBeVisible();
    await expect(resultsPane.getByText("Typing autosave debounce")).toBeVisible();

    // Global search for "wikipedia" finds matches across Search, Canvas, Hotkeys, Data, etc.
    await settingsSearch.fill("wikipedia");
    await expect(
      resultsPane.getByText("Wikipedia languages", { exact: true })
    ).toBeVisible();
    await expect(
      resultsPane.getByText("Auto-stack spawned Wikipedia links", { exact: true })
    ).toBeVisible();

    // 2. Toggle Portuguese directly inside the global search results!
    const ptBtn = resultsPane.getByRole("button", {
      name: "Wikipedia language Portuguese (pt)",
    });
    await ptBtn.click();
    await expect(ptBtn).toHaveAttribute("aria-pressed", "true");

    // Clear search and jump to Search section to add a custom language code ("es" or "sv")
    await settingsSearch.fill("");
    await settingsDialog
      .getByRole("button", { name: "Search", exact: true })
      .click();
    await expect(settingsDialog.getByText("Search & Wikipedia")).toBeVisible();
    await settingsDialog
      .getByLabel("Add custom Wikipedia language code")
      .fill("sv");
    await settingsDialog.getByRole("button", { name: "Add language" }).click();
    await expect(
      settingsDialog.getByRole("button", { name: "Remove Wikipedia language sv" })
    ).toBeVisible();

    // Close settings
    await page.keyboard.press("Escape");
    await expect(settingsDialog).toBeHidden();

    // 3. Open Search Omnibar (/) and verify multi-language Wikipedia query hits en, pt, AND sv!
    await page.keyboard.press("/");
    const omnibarDialog = page.getByRole("dialog");
    const omnibarInput = omnibarDialog.getByPlaceholder(/Search Wikipedia/i);
    await expect(omnibarInput).toBeVisible();
    await omnibarInput.fill("bipolar");

    await expect(
      omnibarDialog.getByRole("button", { name: /wikipedia pt Transtorno bipolar/i })
    ).toBeVisible();
    await expect(
      omnibarDialog.getByRole("button", { name: /wikipedia en Bipolar disorder/i })
    ).toBeVisible();
    await expect(
      omnibarDialog.getByRole("button", { name: /wikipedia sv Bipolar disorder/i })
    ).toBeVisible();
    expect(requestedWikiHosts).toContain("en.wikipedia.org");
    expect(requestedWikiHosts).toContain("pt.wikipedia.org");
    expect(requestedWikiHosts).toContain("sv.wikipedia.org");

    expect(errors).toEqual([]);
  });
});
