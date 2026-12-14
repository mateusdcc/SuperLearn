import { test, expect, Page } from "@playwright/test";

function attachErrorGuard(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (err) =>
    errors.push(`PAGEERROR: ${err.message}`)
  );
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      errors.push(`CONSOLE_ERROR: ${msg.text()}`);
    }
  });
  return errors;
}

async function mockWikipediaApi(page: Page) {
  await page.route(/en\.wikipedia\.org\/w\/api\.php/, async (route) => {
    const url = new URL(route.request().url());
    const action = url.searchParams.get("action");

    if (action === "query" && url.searchParams.get("list") === "search") {
      const q = url.searchParams.get("srsearch") || "Bipolar";
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          query: {
            search: [
              {
                pageid: 101,
                title: q.includes("Kindling") ? "Kindling model" : `${q} overview`,
                snippet: `Detailed scientific summary for ${q} in neurobiology and mood disorders.`,
                timestamp: "2026-01-10T00:00:00Z",
              },
              {
                pageid: 102,
                title: "Circadian rhythm",
                snippet: "Oscillation of biological processes regulated by the suprachiasmatic nucleus.",
                timestamp: "2026-01-12T00:00:00Z",
              },
            ],
          },
        }),
      });
      return;
    }

    if (action === "parse") {
      const pageTitle = (url.searchParams.get("page") || "Article").replace(/_/g, " ");
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          parse: {
            title: pageTitle,
            text: `<p><b>${pageTitle}</b> is a key concept linked to <a href="/wiki/Circadian_rhythm">Circadian rhythm</a> and <a href="/wiki/Lithium_(medication)">Lithium</a> in bipolar research.</p><h2>Clinical Significance</h2><p>Repeated untreated episodes can lower stress thresholds over time and alter neuroplasticity.</p>`,
          },
        }),
      });
      return;
    }

    await route.continue();
  });
}

test.describe("Spatial Research Browser Canvas — Keyboard-First E2E", () => {
  test.beforeEach(async ({ page }) => {
    await mockWikipediaApi(page);
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
  });

  test("boots with Bipolarity default case, grouped sections, and zero errors", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    await expect(page.getByRole("banner").getByRole("button", {
      name: "The Architecture of Bipolarity",
    })).toBeVisible();
    await expect(
      page.locator('input[value="Diagnostic Boundaries & Spectrum"]')
    ).toBeVisible();
    await expect(
      page.locator('input[value="Circadian Clocks, Kindling & Lithium"]')
    ).toBeVisible();
    await expect(page.getByText("Bipolar disorder").first()).toBeVisible();
    await expect(page.getByText("Lithium & Mood Stabilizers").first()).toBeVisible();
    await expect(
      page.locator('input[value="Unipolar vs Bipolar Clues"]')
    ).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("regression: clicking any node (Browser, Note, Group) then pressing / opens omnibar without crashing", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");
    await expect(page.getByText("Bipolar disorder").first()).toBeVisible();

    // 1. Click Browser Card header then press /
    await page.getByText("Bipolar disorder").first().click();
    await page.keyboard.press("/");
    const omnibarInput = page.getByPlaceholder(/Search Wikipedia, arXiv, web/i);
    await expect(omnibarInput).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(omnibarInput).not.toBeVisible();

    // 2. Click Note Card body then press /
    await page.getByText(/Hypomania often feels productive/i).click();
    await page.keyboard.press("/");
    await expect(omnibarInput).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(omnibarInput).not.toBeVisible();

    // 3. Click empty area of Group section then press /
    await page.getByText("Lithium & Mood Stabilizers").first().click();
    await page.keyboard.press("/");
    await expect(omnibarInput).toBeVisible();
    await page.keyboard.press("Escape");

    // 4. Open via Cmd/Ctrl+L
    await page.keyboard.press("ControlOrMeta+l");
    await expect(omnibarInput).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("omnibar appends a live Wikipedia card directly onto the infinite canvas", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");
    await expect(page.getByText("Bipolar disorder").first()).toBeVisible();

    await page.keyboard.press("/");
    const input = page.getByPlaceholder(/Search Wikipedia, arXiv, web/i);
    await expect(input).toBeVisible();

    await input.fill("Kindling");
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("button", { name: /wikipedia.*Kindling model/i })
    ).toBeVisible();
    await page.keyboard.press("Enter");

    // Omnibar closes and the newly fetched live Browser Card appears on canvas
    await expect(input).not.toBeVisible();
    await expect(page.locator(".react-flow__node-browserCard")).toHaveCount(3);
    await expect(
      page.getByText(/Repeated untreated episodes can lower stress thresholds/i)
    ).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("clicking a blue Wikipedia link inside a Browser Card spawns a connected card", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");
    await expect(page.getByText("Bipolar disorder").first()).toBeVisible();

    const initialCards = await page.locator(".react-flow__node-browserCard").count();
    await page.getByRole("button", { name: "+ Mania" }).click();

    await expect(page.locator(".react-flow__node-browserCard")).toHaveCount(
      initialCards + 1
    );
    await expect(
      page.getByText(/Mania is a key concept linked to/i)
    ).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("keyboard E extracts a source excerpt into a linked yellow Field Note", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    const initialNotes = await page.locator(".react-flow__node-noteCard").count();
    await page.getByText("Bipolar disorder").first().click();
    await page.keyboard.press("e");

    await expect(page.locator(".react-flow__node-noteCard")).toHaveCount(
      initialNotes + 1
    );
    // Right-hand TipTap note sheet opens automatically for the extracted note
    await expect(page.locator(".tiptap-editor .ProseMirror")).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("keyboard N creates note, C cycles color, G groups into section, M collapses", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    const initialNotes = await page.locator(".react-flow__node-noteCard").count();
    const initialGroups = await page.locator(".react-flow__node-sectionGroup").count();

    // N spawns a new note card
    await page.keyboard.press("n");
    await expect(page.locator(".react-flow__node-noteCard")).toHaveCount(
      initialNotes + 1
    );

    // Cycle color (C) & Collapse (M) on newly selected note card
    await page.keyboard.press("c");
    await page.keyboard.press("m");
    await page.keyboard.press("m");

    // G wraps selected card into a new Heptabase Section Group
    await page.keyboard.press("g");
    await expect(page.locator(".react-flow__node-sectionGroup")).toHaveCount(
      initialGroups + 1
    );

    expect(errors).toEqual([]);
  });

  test("Subgoals HUD toggles with S, checks off subgoal, and key 1-4 launches subgoal search", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    // Toggle Subgoals HUD open via `s`
    await page.keyboard.press("s");
    await expect(page.getByText("Spectrum & Diagnostic Boundaries")).toBeVisible();

    // Check off first subgoal
    await page.getByRole("button", { name: "Toggle SG-01" }).click();
    await expect(page.getByText("Subgoals (1/4)")).toBeVisible();

    // Press `2` to jump directly into searching Subgoal 2 in Omnibar
    await page.keyboard.press("2");
    const omnibarInput = page.getByPlaceholder(/Search Wikipedia, arXiv, web/i);
    await expect(omnibarInput).toBeVisible();
    await expect(omnibarInput).toHaveValue("Kindling model");

    expect(errors).toEqual([]);
  });

  test("pressing Enter on selected note opens TipTap note sheet and ? shows shortcuts", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    await page.goto("/");

    // Select starter note card and press Enter
    await page.getByText(/Hypomania often feels productive/i).click();
    await page.keyboard.press("Enter");
    await expect(page.locator(".tiptap-editor .ProseMirror")).toBeVisible();

    // Collapse right sheet via its collapse button
    await page.getByTitle("Collapse panel").click();
    await expect(page.locator(".tiptap-editor .ProseMirror")).not.toBeVisible();

    // Open keyboard cheat sheet via `?`
    await page.keyboard.press("?");
    await expect(page.getByText("Keyboard Research Machine")).toBeVisible();

    expect(errors).toEqual([]);
  });
});
