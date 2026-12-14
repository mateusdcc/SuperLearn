import { test, expect, Page } from "@playwright/test";

function attachErrorGuard(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`PAGEERROR: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`CONSOLE_ERROR: ${msg.text()}`);
  });
  return errors;
}

test.describe("Web Link Hover Quick-View Popup — E2E", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
  });

  test("hovering a Wikipedia link shows quick-view summary, toggles Live view, caches repeat hovers, and appends to canvas", async ({
    page,
  }) => {
    const errors = attachErrorGuard(page);
    let summaryFetchCount = 0;

    await page.route(
      /en\.wikipedia\.org\/api\/rest_v1\/page\/summary\//,
      async (route) => {
        summaryFetchCount++;
        const url = route.request().url();
        const slug = decodeURIComponent(url.split("/summary/")[1] || "Article");
        const title = slug.replace(/_/g, " ");
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            title,
            description:
              title === "Mania"
                ? "Abnormally elevated mood state"
                : "Milder sustained elevated mood state",
            extract:
              title === "Mania"
                ? "Mania is a psychiatric state characterized by abnormally elevated arousal, affect, and energy lasting at least seven days or requiring hospitalization."
                : "Hypomania is a distinct period of elevated or irritable mood lasting at least four days without marked impairment or psychosis.",
          }),
        });
      }
    );

    await page.route(/en\.wikipedia\.org\/w\/api\.php/, async (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.get("prop") === "extracts") {
        const title = (url.searchParams.get("titles") || "Mania").replace(
          /_/g,
          " "
        );
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            query: {
              pages: [
                {
                  pageid: 20419,
                  title,
                  extract: [
                    `${title} is a psychiatric state characterized by abnormally elevated arousal, affect, and energy lasting at least seven days or requiring hospitalization.`,
                    "Symptoms commonly include pressured speech, flight of ideas, decreased need for sleep, distractibility, grandiosity, and heightened goal-directed activity.",
                    "== Classification ==",
                    "Clinicians differentiate full mania (defining Bipolar I disorder) from hypomania (defining Bipolar II disorder) based on duration, severity, marked functional impairment, hospitalization, or psychotic features.",
                    "=== Mixed states ===",
                    "In a mixed affective state, manic activation co-occurs with prominent depressive dysphoria, agitation, and elevated suicide risk, making unopposed antidepressant monotherapy particularly hazardous.",
                    "== Neurobiology & Treatment ==",
                    "Circadian rhythm instability, suprachiasmatic nucleus signaling, and dopaminergic dysregulation are closely tied to acute manic switching. First-line antimanic stabilization relies on lithium, valproate, or atypical antipsychotics.",
                  ].join("\n\n"),
                },
              ],
            },
          }),
        });
        return;
      }
      if (url.searchParams.get("action") === "parse") {
        const title = (url.searchParams.get("page") || "Mania").replace(
          /_/g,
          " "
        );
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            parse: {
              title,
              text: `<p><b>${title}</b> clinical full article spawned from quick-view popup.</p>`,
            },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/");

    const wikiNode = page.locator('[data-id="src-bip-wiki-1"]');
    const maniaLink = wikiNode.getByRole("link", { name: "mania", exact: true });
    await expect(maniaLink).toBeVisible();
    // Allow initial React Flow fitView layout settle before hovering
    await page.waitForTimeout(250);

    // Hover the "mania" link inside the Browser Card -> quick-view popup opens
    await maniaLink.hover();
    const popup = page.getByTestId("web-link-hover-preview");
    await expect(popup).toBeVisible();
    await expect(popup).toContainText("Mania");
    await expect(popup).toContainText("Abnormally elevated mood state");
    await expect(popup).toContainText(
      "abnormally elevated arousal, affect, and energy"
    );
    await expect(popup).toContainText("Classification");
    await expect(popup).toContainText("en.wikipedia.org");
    expect(summaryFetchCount).toBe(1);

    // Quick-view body is genuinely scrollable via mouse wheel without dismissing or moving canvas
    const scrollBody = popup.getByTestId("link-preview-scroll-body");
    await expect(scrollBody).toBeVisible();
    const scrollMetricsBefore = await scrollBody.evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      scrollTop: el.scrollTop,
    }));
    expect(scrollMetricsBefore.scrollHeight).toBeGreaterThan(
      scrollMetricsBefore.clientHeight
    );
    const viewportTransformBefore = await page
      .locator(".react-flow__viewport")
      .evaluate((el) => (el as HTMLElement).style.transform);

    const sbBox = await scrollBody.boundingBox();
    expect(sbBox).not.toBeNull();
    await page.mouse.move(sbBox!.x + sbBox!.width / 2, sbBox!.y + sbBox!.height / 2);
    await page.mouse.wheel(0, 260);
    await page.waitForTimeout(120);

    await expect(popup).toBeVisible();
    const scrollTopAfter = await scrollBody.evaluate((el) => el.scrollTop);
    expect(scrollTopAfter).toBeGreaterThan(0);
    const viewportTransformAfter = await page
      .locator(".react-flow__viewport")
      .evaluate((el) => (el as HTMLElement).style.transform);
    expect(viewportTransformAfter).toBe(viewportTransformBefore);

    // Move mouse smoothly onto the popup itself -> stays open, toggle Live iframe & back to Summary
    await popup.hover();
    await popup
      .getByRole("button", { name: "Switch quick view to live web frame" })
      .click();
    await expect(popup.locator("iframe")).toBeVisible();

    await popup
      .getByRole("button", { name: "Switch quick view to summary" })
      .click();
    await expect(popup).toContainText("Abnormally elevated mood state");

    // Press Escape to dismiss, then re-hover "mania" -> instant cached preview (no 2nd fetch!)
    await page.keyboard.press("Escape");
    await expect(popup).not.toBeVisible();

    await page.mouse.move(10, 10);
    await maniaLink.hover();
    await expect(popup).toBeVisible();
    await expect(popup).toContainText("Abnormally elevated mood state");
    expect(summaryFetchCount).toBe(1);

    // Click "Append to canvas" right from the quick-view popup -> spawns connected Browser Card
    const browserCountBefore = await page
      .locator(".react-flow__node-browserCard")
      .count();
    await popup.getByRole("button", { name: /Append to canvas/i }).click();
    await expect(popup).not.toBeVisible();
    await expect(page.locator(".react-flow__node-browserCard")).toHaveCount(
      browserCountBefore + 1
    );
    await expect(page.getByText("clinical full article spawned")).toBeVisible();

    // Hovering an outbound "+ Hypomania" chip also shows the quick-view popup
    const hypoChip = wikiNode.getByRole("button", { name: "+ Hypomania" });
    await hypoChip.hover();
    await expect(popup).toBeVisible();
    await expect(popup).toContainText("Hypomania");
    await expect(popup).toContainText("Milder sustained elevated mood state");

    // Escape closes cleanly
    await page.keyboard.press("Escape");
    await expect(popup).not.toBeVisible();

    expect(errors).toEqual([]);
  });
});
