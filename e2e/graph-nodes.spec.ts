import { expect, test, type Page } from "@playwright/test";
const path = "/src/store/useInvestigationStore.ts";
async function blankCanvas(page: Page) {
  await page.goto("/");
  await page.locator(".react-flow__pane").waitFor();
  await page.evaluate(async path => {
    const url = performance.getEntriesByType("resource").find(e => new URL(e.name).pathname === path)?.name;
    const { useInvestigationStore: store } = await import(url || path);
    store.getState().createVaultFolder("Stats workflows");
    store.getState().setRightPanelOpen(false);
  }, path);
}
async function command(page: Page, label: string) {
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder(/Search commands/).fill(label);
  await page.getByRole("option", { name: new RegExp(label, "i") }).click();
}
test("Stats canvas is display-only, inspector edits charts and list, and changes persist", async ({ page }) => {
  await blankCanvas(page);
  await command(page, "New Stats Node");
  const card = page.getByTestId("graph-node");
  const inspector = page.getByTestId("stats-inspector");
  const plot = card.getByTestId("graph-plot");
  await expect(inspector).toBeVisible();
  await expect(card.locator("input, select")).toHaveCount(0);
  await inspector.getByLabel("Stats title").fill("Weekly observations");
  for (const [index, label, value] of [[1, "Monday", "12"], [2, "Tuesday", "25"], [3, "Wednesday", "18"]] as const) {
    await inspector.getByLabel(`Stats row ${index} label`).fill(label);
    await inspector.getByLabel(`Stats row ${index} value`).fill(value);
  }
  await expect(card).toContainText("Weekly observations");
  await expect(plot).toHaveAttribute("data-point-count", "3");
  for (const [label, type] of [["Bar", "horizontal"], ["Line", "line"], ["Area", "area"], ["Donut", "donut"], ["Column", "bar"]] as const) {
    await inspector.getByRole("button", { name: `${label} chart`, exact: true }).click();
    await expect(plot).toHaveAttribute("data-chart-type", type);
  }
  await inspector.getByRole("button", { name: "Add row" }).click();
  await inspector.getByLabel("Stats row 4 label").fill("Thursday");
  await inspector.getByLabel("Stats row 4 value").fill("-9");
  await inspector.getByRole("button", { name: "Donut chart" }).click();
  await expect(card).toContainText("Donut charts require non-negative values.");
  await inspector.getByRole("button", { name: "Remove stats row 4" }).click();
  await inspector.getByRole("button", { name: "Scatter chart" }).click();
  await inspector.getByLabel("Stats row 1 X").fill("1");
  await inspector.getByLabel("Stats row 2 X").fill("2");
  await inspector.getByLabel("Stats row 3 X").fill("3");
  await expect(plot).toHaveAttribute("data-point-count", "3");
  await inspector.getByRole("button", { name: "List visualization" }).click();
  await expect(card.getByTestId("stats-list")).toContainText("25");
  await expect(card.getByTestId("graph-plot")).toHaveCount(0);
  await inspector.getByLabel("Stats row 1 label").fill("Observation");
  await inspector.getByLabel("Stats row 1 value").fill("High");
  await expect(card.getByTestId("stats-list")).toContainText("High");
  await inspector.getByTitle("Collapse panel").click();
  await expect(inspector).toHaveCount(0);
  await page.reload();
  await expect(card.getByTestId("stats-list")).toContainText("Observation");
  await card.getByRole("button", { name: "Open Stats inspector" }).click();
  await expect(inspector.getByLabel("Stats row 1 value")).toHaveValue("High");
  await expect(inspector.getByRole("button", { name: "List visualization" })).toHaveAttribute("aria-pressed", "true");
  await inspector.getByTitle("Delete Stats node").click();
  await expect(card).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(card).toContainText("Weekly observations");
});

test("nested Nodes menu exposes glass categories and creates a Stats node", async ({ page }) => {
  await blankCanvas(page);
  await page.locator(".react-flow__pane").click({ button: "right", position: { x: 700, y: 260 } });
  await page.getByRole("menu", { name: "Canvas context menu" }).getByRole("menuitem", { name: "Nodes", exact: true }).click();
  const nodes = page.getByRole("menu", { name: "Nodes submenu" });
  await expect(nodes.getByRole("menuitem", { name: "New Stats node" })).toHaveCount(0);
  expect(await nodes.evaluate(el => getComputedStyle(el).backdropFilter)).toContain("blur(");
  await nodes.getByRole("menuitem", { name: "Visualization", exact: true }).hover();
  const visualization = page.getByRole("menu", { name: "Visualization submenu" });
  await expect(visualization).toBeVisible();
  expect(await visualization.evaluate(el => getComputedStyle(el).backdropFilter)).toContain("blur(");
  await visualization.getByRole("menuitem", { name: "New Stats node" }).click();
  await expect(page.getByTestId("graph-node")).toBeVisible();
  await expect(page.getByTestId("stats-inspector")).toBeVisible();
  await command(page, "Stats: Add Data Row");
  await expect(page.getByTestId("stats-inspector").getByLabel("Stats row 4 value")).toBeVisible();
  await command(page, "Stats: Line Chart");
  await expect(page.getByTestId("graph-plot")).toHaveAttribute("data-chart-type", "line");
});

test("Stats creation and visualization commands remain rebindable", async ({ page }) => {
  await blankCanvas(page);
  await page.keyboard.press("ControlOrMeta+,");
  const settings = page.getByTestId("obsidian-settings-dialog");
  await settings.getByRole("button", { name: "Hotkeys", exact: true }).click();
  await settings.getByRole("button", { name: "Rebind New Stats Node", exact: true }).click();
  await page.keyboard.press("Alt+KeyG");
  await settings.getByRole("button", { name: "Rebind Stats: Area Chart", exact: true }).click();
  await page.keyboard.press("Alt+KeyY");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Alt+KeyG");
  await expect(page.getByTestId("graph-node")).toBeVisible();
  await page.keyboard.press("Alt+KeyY");
  await expect(page.getByTestId("graph-plot")).toHaveAttribute("data-chart-type", "area");
});

test("Stats plot fits a resized card and persists chart labels, appearance and list headings", async ({ page }) => {
  await blankCanvas(page);
  await command(page, "New Stats Node");
  const card = page.getByTestId("graph-node");
  const inspector = page.getByTestId("stats-inspector");
  const plot = card.getByTestId("graph-plot");
  await expect(plot).toBeVisible();
  const resize = (width: number, height: number) => page.evaluate(async ({ path, width, height }) => {
    const url = performance.getEntriesByType("resource").find(e => new URL(e.name).pathname === path)?.name;
    const { useInvestigationStore: store } = await import(url || path);
    const state = store.getState();
    state.updateCardLayout(state.getActiveSession().graphs[0].id, { width, height });
  }, { path, width, height });
  await resize(260, 330);
  const fitsCard = async () => card.evaluate(el => {
    const host = el.querySelector<HTMLElement>('[data-testid="graph-plot"]')!;
    const canvas = host.querySelector("canvas");
    return Math.abs(host.clientWidth - el.clientWidth) <= 2 && (!canvas || Math.abs(canvas.clientWidth - host.clientWidth) <= 2);
  });
  await expect.poll(fitsCard).toBe(true);
  expect(await card.getByText("Enter values in the Stats inspector to plot your graph.").evaluate(el => {
    const bounds = el.getBoundingClientRect();
    const cardBounds = el.closest('[data-testid="graph-node"]')!.getBoundingClientRect();
    return bounds.left >= cardBounds.left && bounds.right <= cardBounds.right;
  })).toBe(true);
  await inspector.getByLabel("Stats row 1 label").fill("Monday");
  await inspector.getByLabel("Stats row 1 value").fill("12");
  await inspector.getByLabel("Stats row 2 label").fill("Tuesday");
  await inspector.getByLabel("Stats row 2 value").fill("25");
  await expect(plot.locator("canvas").first()).toBeVisible();
  await inspector.getByLabel("X-axis label").fill("Day");
  await inspector.getByLabel("Y-axis label").fill("Duration");
  await inspector.getByLabel("Series name").fill("Study time");
  await inspector.getByLabel("Value unit").fill("min");
  await inspector.getByLabel("Chart color").fill("#0d9488");
  await inspector.getByRole("switch", { name: "Legend" }).click();
  await inspector.getByRole("switch", { name: "Grid lines" }).click();
  await command(page, "Stats: Toggle Value labels");
  await expect(inspector.getByRole("switch", { name: "Value labels" })).toHaveAttribute("aria-checked", "true");
  const chartOption = () => plot.evaluate(el => {
    const api = (window as any).echarts;
    const option = api.getInstanceByDom(el).getOption();
    return { x: option.xAxis[0].name, y: option.yAxis[0].name, name: option.series[0].name,
      labels: option.series[0].label.show, legend: option.legend[0].show, grid: option.yAxis[0].splitLine.show,
      color: option.color[0], unit: option.yAxis[0].axisLabel.formatter(12) };
  });
  const expected = { x: "Day", y: "Duration", name: "Study time", labels: true, legend: true, grid: false, color: "#0d9488", unit: "12 min" };
  await expect.poll(chartOption).toEqual(expected);
  await expect.poll(fitsCard).toBe(true);
  await resize(530, 250);
  await expect.poll(() => plot.evaluate(el => el.clientWidth)).toBeGreaterThan(500);
  await expect.poll(fitsCard).toBe(true);
  await resize(260, 330);
  await expect.poll(() => plot.evaluate(el => el.clientWidth)).toBeLessThan(270);
  await expect.poll(fitsCard).toBe(true);
  await page.reload();
  await expect(plot.locator("canvas").first()).toBeVisible();
  await expect.poll(chartOption).toEqual(expected);
  await card.getByRole("button", { name: "Open Stats inspector" }).click();
  await inspector.getByRole("button", { name: "List visualization" }).click();
  const list = card.getByTestId("stats-list");
  await expect(list).toContainText("Day");
  await expect(list).toContainText("Duration");
  await expect(list).toContainText("12 min");
  await inspector.getByLabel("Stats row 1 value").fill("A very long value that must wrap inside the narrow Stats card");
  expect(await list.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(await list.evaluate(el => el.clientWidth));
});

test("Stats data is searchable, survives moving folders and can be opened in a nested canvas", async ({ page }) => {
  await blankCanvas(page);
  await page.getByTestId("canvas-action-bar").getByRole("button", { name: "New Stats node", exact: true }).click();
  const card = page.getByTestId("graph-node");
  const inspector = page.getByTestId("stats-inspector");
  await inspector.getByLabel("Stats title").fill("Population survey");
  await inspector.getByLabel("Stats row 1 label").fill("Unique observation");
  await inspector.getByLabel("Stats row 1 value").fill("14");
  await inspector.getByRole("button", { name: "List visualization" }).click();
  await page.keyboard.press("ControlOrMeta+o");
  const switcher = page.getByTestId("quick-switcher-dialog");
  await switcher.getByLabel("Universal search").fill("Unique observation");
  await expect(switcher.getByTestId("quick-switcher-item-0")).toContainText("Population survey");
  await switcher.getByTestId("quick-switcher-item-0").click();
  await expect(inspector).toBeVisible();
  await page.evaluate(async path => {
    const url = performance.getEntriesByType("resource").find(e => new URL(e.name).pathname === path)?.name;
    const { useInvestigationStore: store } = await import(url || path);
    const s = store.getState();
    const source = s.activeCaseId;
    const id = s.getActiveSession().graphs[0].id;
    const target = s.createVaultFolder("Stats destination");
    if (!s.moveItemToFolder("graph", id, source, target, null)) throw new Error("Could not move Stats node");
    const archive = s.collapseSelectionIntoArchive([id]);
    if (archive) s.enterArchive(archive.id);
  }, path);
  await expect(card.getByTestId("stats-list")).toContainText("Unique observation");
  await card.getByRole("button", { name: "Open Stats inspector" }).click();
  await expect(inspector.getByLabel("Stats row 1 value")).toHaveValue("14");
});
