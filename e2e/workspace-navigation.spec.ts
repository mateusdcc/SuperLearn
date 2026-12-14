import { test, expect } from "@playwright/test";

test("paints a shared loading view before switching folders or tabs", async ({ page }) => {
  await page.goto("/");
  const explorer = page.getByTestId("vault-file-explorer");
  const folder = explorer.getByText("The Determinant Paradox", { exact: true });
  const loading = page.getByTestId("workspace-loading");

  const firstGroup = explorer.getByRole("region", { name: "Diagnostic Boundaries & Spectrum", exact: true });
  const nextGroup = firstGroup.locator("xpath=following-sibling::section[1]");
  const firstBox = (await firstGroup.boundingBox())!;
  const nextBox = (await nextGroup.boundingBox())!;
  expect(nextBox.y).toBeCloseTo(firstBox.y + firstBox.height, 0);
  await expect(firstGroup).toHaveCSS("border-left-width", "0px");
  await expect(firstGroup).toHaveCSS("border-top-left-radius", "0px");

  async function holdNextPaint() {
    await page.evaluate(() => {
      const realRequest = window.requestAnimationFrame;
      const realCancel = window.cancelAnimationFrame;
      const pending = new Map<number, FrameRequestCallback>();
      let id = -1;
      window.requestAnimationFrame = (callback) => {
        pending.set(id, callback);
        return id--;
      };
      window.cancelAnimationFrame = (handle) => {
        if (handle < 0) pending.delete(handle);
        else realCancel(handle);
      };
      window.addEventListener("release-workspace-frames", () => {
        window.requestAnimationFrame = realRequest;
        window.cancelAnimationFrame = realCancel;
        for (const callback of pending.values()) realRequest(callback);
      }, { once: true });
    });
  }

  async function releaseNextPaint() {
    await page.evaluate(() => window.dispatchEvent(new Event("release-workspace-frames")));
  }

  await holdNextPaint();
  await explorer.getByText("The Entropy Deception", { exact: true }).click();
  await expect(loading).toContainText("Opening The Entropy Deception");
  await folder.click();
  await expect(loading).toContainText("Opening The Determinant Paradox");
  await expect(page.getByRole("banner").getByRole("button", { name: "The Architecture of Bipolarity" })).toBeVisible();
  await releaseNextPaint();
  await expect(loading).toBeHidden();
  await expect(page.getByRole("banner").getByRole("button", { name: "The Determinant Paradox" })).toBeVisible();

  // Switching between Canvas and Flashcards within the same folder is instant (tabs stay cached)
  await page.getByRole("button", { name: /^Flashcards/ }).click();
  await expect(loading).toBeHidden();
  const flashcards = page.getByTestId("flashcards-workspace-view");
  await expect(flashcards).toBeVisible();
  await expect(flashcards).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(page.getByRole("application")).toHaveCount(0);
  await expect(page.locator(".react-flow")).toBeAttached();
});

test("opens a large folder with visible file rows and renders article detail on zoom", async ({ page }) => {
  await page.addInitScript(() => {
    const caseId = "case-bipolarity-architecture";
    const folderId = "large-folder";
    const sources = Array.from({ length: 128 }, (_, index) => ({
      id: `scale-source-${index}`,
      title: `Study source ${String(index).padStart(3, "0")}`,
      url: `https://example.test/${index}`,
      domain: "example.test",
      sourceKind: "web",
      excerpt: "Article overview",
      markdown: "## Detailed article\n\n[Read the reference](https://example.test/reference)",
      linkedSubgoalIds: [],
      pinnedToCanvas: true,
    }));
    const cardLayouts = Object.fromEntries(sources.map(({ id }, index) => [id, {
      x: (index % 16) * 410, y: Math.floor(index / 16) * 330,
      width: 360, height: 295, color: "white",
    }]));
    cardLayouts[folderId] = { x: 150, y: 150, width: 340, height: 260, color: "white" };
    localStorage.setItem("superlearn-spatial-v5", JSON.stringify({
      version: 0,
      state: {
        activeCaseId: caseId,
        sessions: {
          [caseId]: {
            workspaceMode: "canvas", sources, notes: [], goals: [], flashcards: [],
            groups: [], cardLayouts,
            edges: [{
              id: "large-folder-edge", source: "scale-source-56", target: "scale-source-57",
              sourceHandle: "right", targetHandle: "left", kind: "SUPPORTS",
            }],
            archives: [{
              id: folderId, title: "Large folder", html: "", plainText: "", outputs: [],
              memberIds: sources.map(({ id }) => id),
            }],
          },
        },
      },
    }));
  });
  await page.goto("/");

  const explorer = page.getByTestId("vault-file-explorer");
  const root = explorer.getByTestId("vault-folder-case-bipolarity-architecture");
  await expect(root).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(explorer.getByTestId("sidebar-root-folder-case-bipolarity-architecture"))
    .toHaveCSS("background-color", "rgb(243, 234, 216)");
  await explorer.getByTestId("sidebar-archive-folder-large-folder").click();

  const graph = page.locator('[data-archive-scope="large-folder"]');
  const card = graph.locator('[data-id="scale-source-56"]');
  const edgePath = graph.getByTestId("rf__edge-large-folder-edge").locator(".react-flow__edge-path");
  await expect(card.getByText("Article overview")).toBeVisible();
  await expect(card.getByRole("link", { name: "Read the reference" })).toHaveCount(0);
  await expect(edgePath).toHaveAttribute("d", /^M/);

  const first = explorer.getByText("Study source 000", { exact: true });
  const last = explorer.getByText("Study source 127", { exact: true });
  await expect(first).toBeInViewport();
  await expect(last).toHaveCount(0);
  await explorer.locator("[data-radix-scroll-area-viewport]").evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(last).toBeInViewport();
  await expect(first).toHaveCount(0);
  await explorer.getByPlaceholder("Filter vault...").fill("Study source 000");
  await expect(first).toBeInViewport();
  await expect(last).toHaveCount(0);

  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Zoom to card" }).click();
  await expect(card.getByRole("link", { name: "Read the reference" })).toBeVisible();
  await expect(edgePath).toHaveAttribute("d", /^M/);
  await graph.locator(".react-flow__controls-fitview").click();
  await expect(card.getByText("Article overview")).toBeVisible();
});
