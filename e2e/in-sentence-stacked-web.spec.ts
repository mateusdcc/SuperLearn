import { test, expect, Page } from "@playwright/test";

function attachErrorGuard(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`PAGEERROR: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`CONSOLE_ERROR: ${msg.text()}`);
  });
  return errors;
}

async function mockSentenceApis(page: Page) {
  await page.route(/hn\.algolia\.com\/api\/v1\/search/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        hits: [
          {
            objectID: "9001",
            author: "arebop",
            story_title: "The age of unreason",
            created_at: "2024-03-14T10:00:00Z",
            comment_text:
              "<p>I think the two key elements missing when people use the word casually are anhedonia and persistence.</p>",
          },
          {
            objectID: "9002",
            author: "maya_k",
            story_title: "Living through bipolar depressive phases",
            created_at: "2024-06-21T14:20:00Z",
            comment_text:
              "<p>For me anhedonia was not sadness at all, it felt like music and food simply stopped registering as rewarding.</p>",
          },
          {
            objectID: "9003",
            author: "dr_linus",
            story_title: "Anticipatory vs consummatory reward",
            created_at: "2025-01-08T08:15:00Z",
            comment_text:
              "<p>Clinicians increasingly distinguish anticipatory anhedonia from reduced in-the-moment pleasure when evaluating mood disorders.</p>",
          },
          {
            objectID: "9004",
            author: "jverne",
            story_title: "Recovery after circadian stabilization",
            created_at: "2025-02-19T19:45:00Z",
            comment_text:
              "<p>Once my sleep schedule stabilized, the heavy morning anhedonia gradually lifted over six weeks.</p>",
          },
        ],
      }),
    });
  });

  await page.route(/en\.wikipedia\.org\/w\/api\.php/, async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("generator") === "search") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          query: {
            pages: {
              "270792": {
                pageid: 270792,
                title: "Anhedonia",
                extract:
                  "Anhedonia is a diverse array of deficits in hedonic function, including reduced motivation or ability to experience pleasure. Researchers often use anhedonia to describe blunted reward prediction signaling.",
              },
            },
          },
        }),
      });
      return;
    }
    await route.continue();
  });
}

test.describe("In Sentence Search & 3D Stacked Web Note — E2E", () => {
  test.beforeEach(async ({ page }) => {
    await mockSentenceApis(page);
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
  });

  test("searches real human sentences for 'anhedonia', multi-selects 3 into a 3D Stacked Web Note, cycles layers, appends more, and inspects in reader", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    // Open Omnibar via `/` and switch to the "In Sentence" tab
    await page.keyboard.press("/");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "In Sentence" }).click();

    const searchInput = dialog.locator("input");
    await searchInput.fill("anhedonia");

    // Verify real people sentences render with highlighted target word + human authors
    const row0 = dialog.getByTestId("sentence-result-0");
    const row1 = dialog.getByTestId("sentence-result-1");
    const row2 = dialog.getByTestId("sentence-result-2");
    await expect(row0).toBeVisible();
    await expect(row0).toContainText("@arebop");
    await expect(row0.locator("mark")).toContainText(/anhedonia/i);
    await expect(row1).toContainText("@maya_k");
    await expect(row2).toContainText("@dr_linus");

    // Select 3 sentences of any amount desired
    await row0.click();
    await row1.click();
    await row2.click();
    await expect(row0).toHaveAttribute("aria-checked", "true");
    await expect(row1).toHaveAttribute("aria-checked", "true");
    await expect(row2).toHaveAttribute("aria-checked", "true");

    const addBtn = dialog.getByRole("button", {
      name: "Add as Stacked Web Note (3)",
    });
    await expect(addBtn).toBeVisible();
    await addBtn.click();
    await expect(dialog).not.toBeVisible();

    // Verify 3D Stacked Web Note spawned on the canvas with peeking layers 1 & 2
    const stackedWebNode = page.locator('[data-stacked-web="true"]').first();
    await expect(stackedWebNode).toBeVisible();
    await expect(stackedWebNode).toContainText("“anhedonia” in sentences");
    await expect(stackedWebNode).toContainText("1/3");
    await expect(stackedWebNode).toContainText("@arebop");
    await expect(
      stackedWebNode.locator('[data-web-stack-layer="1"]')
    ).toBeVisible();
    await expect(
      stackedWebNode.locator('[data-web-stack-layer="2"]')
    ).toBeVisible();

    // Cycle via Next button (1/3 -> 2/3)
    await stackedWebNode
      .getByRole("button", { name: /Next sentence in/i })
      .click();
    await expect(stackedWebNode).toContainText("2/3");
    await expect(stackedWebNode).toContainText("@maya_k");

    // Cycle by clicking the peeking 3D stacked layer underneath (2/3 -> 3/3)
    const peekLayer = stackedWebNode.locator('[data-web-stack-layer="1"]');
    const pBox = await peekLayer.boundingBox();
    expect(pBox).not.toBeNull();
    await page.mouse.click(
      pBox!.x + pBox!.width * 0.25,
      pBox!.y + pBox!.height - 2
    );
    await expect(stackedWebNode).toContainText("3/3");
    await expect(stackedWebNode).toContainText("@dr_linus");

    // External minimalist Note drawer works right on the Stacked Web Note too
    await stackedWebNode
      .getByRole("button", { name: /Toggle side note for/i })
      .click();
    const sideNote = stackedWebNode.getByLabel(/Personal summary for/i);
    await expect(sideNote).toBeVisible();
    await sideNote.fill("Notice how people describe flatness, not sadness.");
    await sideNote.blur();

    // Click "+ More" to append a 4th sentence directly onto the same stack
    await stackedWebNode
      .getByRole("button", { name: /Add more sentences to/i })
      .click();
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Adding sentences to stack:");
    // Already-saved rows are marked "In stack"
    await expect(dialog.getByTestId("sentence-result-0")).toContainText(
      "In stack"
    );
    // Pick the 4th sentence (@jverne) and add it
    const row3 = dialog.getByTestId("sentence-result-3");
    await expect(row3).toContainText("@jverne");
    await row3.click();
    await dialog.getByRole("button", { name: "Add to Stack (1)" }).click();
    await expect(dialog).not.toBeVisible();

    await expect(stackedWebNode).toContainText("4/4");
    await expect(stackedWebNode).toContainText("@jverne");

    // Remove current layer (4/4 -> 3/3) and verify Undo restores 4 layers
    await stackedWebNode
      .getByRole("button", { name: /Remove sentence from/i })
      .click();
    await expect(stackedWebNode).toContainText("3/3");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(stackedWebNode).toContainText("4/4");

    // Open in full side reader and verify all 4 stacked sentences are listed
    await stackedWebNode
      .getByRole("button", { name: "Open in full side reader (Enter)" })
      .click();
    const inspector = page.getByTestId("right-inspector-panel");
    await expect(inspector).toContainText("Stacked sentences (4)");
    await expect(inspector).toContainText("@jverne");
    await expect(inspector).toContainText("@arebop");

    expect(errors).toEqual([]);
  });

  test("toolbar button and right-click pane menu open In Sentence search directly", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    // Bottom-right toolbar In Sentence button opens Omnibar directly in In Sentence mode
    await page.getByRole("button", { name: "In Sentence search" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // Click quick term pill "anhedonia" -> populates results immediately
    await dialog.getByRole("button", { name: "anhedonia" }).click();
    await expect(dialog.getByTestId("sentence-result-0")).toBeVisible();
    await dialog.getByTestId("sentence-result-0").click();
    await dialog.getByTestId("sentence-result-1").click();
    await dialog
      .getByRole("button", { name: "Add as Stacked Web Note (2)" })
      .click();
    await expect(dialog).not.toBeVisible();

    const stackedNode = page.locator('[data-stacked-web="true"]').first();
    await expect(stackedNode).toBeVisible();
    await expect(stackedNode).toContainText("1/2");
    await expect(
      stackedNode.locator('[data-web-stack-layer="1"]')
    ).toBeVisible();

    // Empty pane right-click menu exposes "Search in sentences (stacked web)"
    await page
      .locator(".react-flow__pane")
      .click({ button: "right", position: { x: 1180, y: 18 } });
    const menu = page.getByRole("menu", { name: "Canvas context menu" });
    await expect(menu).toBeVisible();
    await menu.getByRole("menuitem", { name: "Nodes", exact: true }).click();
    await page.getByRole("menu", { name: "Nodes submenu" }).getByRole("menuitem", { name: "Sources", exact: true }).click();
    await page.getByRole("menu", { name: "Sources submenu" })
      .getByRole("menuitem", { name: /Search in sentences \(stacked web\)/i })
      .click();
    await expect(dialog).toBeVisible();
    await expect(
      dialog.locator('input[placeholder*="real sentences"]')
    ).toBeVisible();

    expect(errors).toEqual([]);
  });
});
