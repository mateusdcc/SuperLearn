import { expect, test, type Locator, type Page } from "@playwright/test";

const storageKey = "superlearn-spatial-v5";
const starterId = "case-bipolarity-architecture";

async function nodePosition(node: Locator) {
  return node.evaluate((element) => {
    const matrix = new DOMMatrix(getComputedStyle(element).transform);
    return { x: matrix.e, y: matrix.f };
  });
}

async function seedSelectionCanvas(page: Page) {
  await page.addInitScript(({ key, caseId }) => {
    if (localStorage.getItem(key)) return;
    const text = Array.from({ length: 25 }, (_, i) => `<p>Research paragraph ${i}</p>`).join("");
    const notes = ["first", "second", "stationary"].map((id) => ({
      id, title: id, html: text, plainText: "Research paragraph", tags: [],
      citedSourceIds: [], pinnedToCanvas: true, updatedAt: "2026-01-01",
    }));
    const layouts = Object.fromEntries(notes.map(({ id }, index) => [id, {
      x: index === 1 ? 560 : 160,
      y: index === 2 ? 440 : 70,
      width: 250, height: 210, color: "white",
    }]));
    localStorage.setItem(key, JSON.stringify({
      version: 0,
      state: {
        activeCaseId: caseId,
        sessions: {
          [caseId]: {
            workspaceMode: "canvas", notes, sources: [], goals: [], flashcards: [],
            groups: [], edges: [], archives: [], cardLayouts: layouts,
          },
        },
      },
    }));
  }, { key: storageKey, caseId: starterId });
}

test("stacks both canvas bars and saves their settings", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 800 });
  await page.goto("/");
  const shortcuts = page.getByTestId("canvas-shortcut-bar");
  const actions = page.getByTestId("canvas-action-bar");
  await expect(shortcuts).toBeVisible();
  await expect(actions).toBeVisible();
  const upper = (await shortcuts.boundingBox())!;
  const lower = (await actions.boundingBox())!;
  expect(upper.y + upper.height).toBeLessThan(lower.y);
  expect(upper.x + upper.width / 2).toBeCloseTo(lower.x + lower.width / 2, 0);

  await page.keyboard.press("ControlOrMeta+,");
  const settings = page.getByRole("dialog");
  const shortcutItems = settings.getByRole("group", { name: "Keyboard shortcut items" });
  const actionItems = settings.getByRole("group", { name: "Canvas action buttons" });
  await shortcutItems.getByRole("checkbox", { name: "New note", exact: true }).uncheck();
  await actionItems.getByRole("checkbox", { name: "In Sentence search" }).uncheck();
  await page.keyboard.press("Escape");
  await expect(shortcuts.getByRole("button", { name: "n note" })).toHaveCount(0);
  await expect(actions.getByRole("button", { name: "In Sentence search" })).toHaveCount(0);

  await page.keyboard.press("ControlOrMeta+,");
  await settings.getByRole("switch", { name: "Show keyboard shortcut bar" }).click();
  await page.keyboard.press("Escape");
  await expect(shortcuts).toHaveCount(0);
  await expect(actions).toBeVisible();
  await page.keyboard.press("?");
  await expect(page.getByText("Keyboard Research Machine")).toBeVisible();
  await page.reload();
  await expect(shortcuts).toHaveCount(0);
  await expect(actions.getByRole("button", { name: "In Sentence search" })).toHaveCount(0);
});

test("marquee over card content freezes scrolling and moves the selection as one undoable action", async ({ page }) => {
  await seedSelectionCanvas(page);
  await page.goto("/");
  const first = page.locator('[data-id="first"]');
  const second = page.locator('[data-id="second"]');
  const stationary = page.locator('[data-id="stationary"]');
  const originals = await Promise.all([first, second, stationary].map(nodePosition));
  const firstBox = (await first.boundingBox())!;
  const secondBox = (await second.boundingBox())!;
  const scrollable = first.locator(".nowheel");
  const initialScroll = await scrollable.evaluate((element) => element.scrollTop);
  const viewport = page.locator(".react-flow__viewport");
  const beforeTransform = await viewport.evaluate((element) => element.getAttribute("style"));

  await page.getByRole("button", { name: "Select cursor", exact: true }).click();
  await page.mouse.move(firstBox.x + 35, firstBox.y + 70);
  await page.mouse.down();
  await page.mouse.move(firstBox.x + 80, firstBox.y + 130, { steps: 3 });
  await expect(page.locator('[data-marquee-dragging="true"]')).toBeVisible();
  await page.mouse.wheel(0, 350);
  expect(await scrollable.evaluate((element) => element.scrollTop)).toBe(initialScroll);
  expect(await viewport.getAttribute("style")).toBe(beforeTransform);
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("");
  await page.mouse.move(secondBox.x + 75, secondBox.y + 145, { steps: 6 });
  await page.mouse.up();

  const selection = page.locator(".react-flow__nodesselection-rect");
  await expect(selection).toBeVisible();
  await selection.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Canvas context menu" });
  await expect(menu.getByRole("menuitem", { name: "Collapse 2 cards into Archive" })).toBeVisible();
  await page.keyboard.press("Escape");

  const box = (await selection.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 75, box.y + box.height / 2 + 55, { steps: 8 });
  await page.mouse.up();
  const moved = await Promise.all([first, second, stationary].map(nodePosition));
  expect(moved[0].x).toBeGreaterThan(originals[0].x + 15);
  expect(moved[0].x - originals[0].x).toBeCloseTo(moved[1].x - originals[1].x, 3);
  expect(moved[0].y - originals[0].y).toBeCloseTo(moved[1].y - originals[1].y, 3);
  expect(moved[2]).toEqual(originals[2]);

  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => Promise.all([first, second, stationary].map(nodePosition))).toEqual(originals);
});

test("an archived section keeps its geometry and each canvas keeps its viewport", async ({ page }) => {
  await page.goto("/");
  const frame = page.locator('[data-id="grp-bip-spectrum"]');
  const note = page.locator('[data-id="note-bip-1"]');
  const source = page.locator('[data-id="src-bip-wiki-1"]');
  const originals = await Promise.all([frame, note, source].map(nodePosition));
  const pane = page.locator(".react-flow__pane");
  const viewport = page.locator(".react-flow__viewport");
  const camera = () => viewport.getAttribute("style");
  const explorer = page.getByTestId("vault-file-explorer");
  await expect(explorer.getByRole("region", { name: "Diagnostic Boundaries & Spectrum" })
    .getByText("Unipolar vs Bipolar Clues")).toBeVisible();

  await frame.click({ button: "right", position: { x: 475, y: 20 } });
  await page.getByRole("menuitem", { name: "Collapse section into Archive" }).click();
  const folder = page.locator("[data-archive-node]").first();
  await expect(folder).toBeVisible();
  await expect(frame).toHaveCount(0);
  const rootCamera = await camera();
  await folder.getByRole("button", { name: /Zoom into archive/ }).click();
  const breadcrumb = page.getByTestId("archive-breadcrumb-bar");
  await expect(breadcrumb.getByRole("button", { name: "Edit summary" })).toHaveCSS("white-space", "nowrap");
  expect(await Promise.all([frame, note, source].map(nodePosition))).toEqual(originals);

  const originalFolderCamera = await camera();
  const bounds = (await pane.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width - 60, bounds.y + bounds.height / 2);
  await page.mouse.wheel(85, 100);
  await expect.poll(camera).not.toEqual(originalFolderCamera);
  const folderCamera = await camera();
  await page.getByRole("button", { name: "Flashcards", exact: false }).click();
  await expect(page.getByTestId("flashcards-workspace-view")).toBeVisible();
  await page.getByRole("button", { name: "Canvas", exact: true }).click();
  expect(await camera()).toEqual(folderCamera);

  await breadcrumb.getByRole("button", { name: "Zoom out to parent canvas" }).click();
  await expect.poll(camera).toEqual(rootCamera);
  await folder.getByRole("button", { name: /Zoom into archive/ }).click();
  await expect.poll(camera).toEqual(folderCamera);
  await breadcrumb.getByRole("button", { name: "Zoom out to parent canvas" }).click();
  await folder.getByRole("button", { name: /Unarchive/ }).click();
  await expect.poll(() => Promise.all([frame, note, source].map(nodePosition))).toEqual(originals);
});

test("long folder metadata scrolls on hover and returns to its preview after editing", async ({ page }) => {
  const description = "A long description of the research folder. ".repeat(10).trim();
  const domain = "Psychiatry, Translational Neuroscience, and Computational Cognitive Science";
  await page.addInitScript(({ key, caseId, description, domain }) => {
    localStorage.setItem(key, JSON.stringify({
      version: 0,
      state: {
        activeCaseId: caseId,
        sessions: {
          [caseId]: {
            folderMetadata: { description, tags: [], properties: [{ id: "domain", key: "domain", value: domain }] },
          },
        },
      },
    }));
  }, { key: storageKey, caseId: starterId, description, domain });
  await page.goto("/");
  await page.getByRole("button", { name: "Folder metadata", exact: true }).click();

  const inspector = page.getByTestId("folder-metadata-inspector");
  const domainPreview = inspector.getByRole("button", { name: "Property value for domain" });
  const scrollPosition = () => domainPreview.getByText(domain, { exact: true }).evaluate((text) => {
    const scroller = text.parentElement!;
    return scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft;
  });
  const distanceFromEnd = await scrollPosition();
  expect(distanceFromEnd).toBeGreaterThan(0);
  await domainPreview.hover();
  await expect.poll(scrollPosition).toBeLessThan(2);
  await page.mouse.wheel(0, -50);
  await expect.poll(scrollPosition).toBeGreaterThan(10);
  await domainPreview.click();
  const editor = inspector.getByRole("textbox", { name: "Property value for domain" });
  await editor.fill("Cognitive science");
  await editor.press("Enter");
  await expect(domainPreview).toHaveText("Cognitive science");

  const preview = inspector.getByRole("button", { name: "Folder description", exact: true });
  await preview.click();
  const expanded = inspector.getByRole("button", { name: "Edit folder description" });
  await expect(expanded).toBeVisible();
  expect(await expanded.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await expanded.click();
  const descriptionEditor = inspector.getByRole("textbox", { name: "Folder description" });
  await expect(descriptionEditor).toHaveCSS("resize", "none");
  await descriptionEditor.fill("Updated description");
  await inspector.getByRole("textbox", { name: "Folder name" }).click();
  await expect(preview).toHaveText("Updated description");
});
