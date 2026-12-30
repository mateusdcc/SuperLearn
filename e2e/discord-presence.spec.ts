import { expect, test, type Page } from "@playwright/test";
import type { DiscordPresenceRequest } from "../src/types/discord";

const applicationId = "123456789012345678";

async function openDiscordSettings(page: Page) {
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder(/Search commands/).fill("Open Discord Settings");
  await page.getByText("Open Discord Settings", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "Discord Rich Presence" })).toBeVisible();
}

test("Discord settings are searchable, customizable and preserved across reloads", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".react-flow")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+,");
  await page.getByRole("searchbox", { name: "Search settings" }).or(page.getByLabel("Search settings")).fill("Discord");
  await expect(page.getByTestId("settings-global-search-results")).toBeVisible();
  const enabled = page.getByRole("switch", { name: "Discord Rich Presence" });
  await expect(enabled).not.toBeChecked();
  const id = page.getByRole("textbox", { name: "Discord Application ID" });
  await expect(id).toHaveValue("1583945768832598048");
  await id.fill("invalid");
  await expect(id).toHaveAttribute("aria-invalid", "true");
  await id.fill(applicationId);
  await id.press("Enter");
  await enabled.click();
  await expect(page.getByRole("status")).toContainText("Available in the desktop app");
  await expect(page.getByRole("switch", { name: "Share canvas path" })).toBeChecked();
  await page.getByRole("textbox", { name: "Custom status text" }).fill("Thesis writing");
  await expect(page.getByTestId("discord-presence-state")).toHaveText("The Architecture of Bipolarity · Thesis writing");
  await page.getByRole("switch", { name: "Share item titles" }).click();
  await page.getByRole("switch", { name: "Share canvas path" }).click();
  await page.getByRole("switch", { name: "Show elapsed time" }).click();
  await expect(page.getByTestId("discord-presence-state")).toHaveText("Thesis writing");
  await expect(page.getByText("Elapsed time", { exact: true })).toHaveCount(0);

  await page.reload();
  await expect(page.locator(".react-flow")).toBeVisible();
  await openDiscordSettings(page);
  await expect(enabled).toBeChecked();
  await expect(id).toHaveValue(applicationId);
  await expect(page.getByRole("switch", { name: "Share item titles" })).not.toBeChecked();
  await expect(page.getByRole("switch", { name: "Share canvas path" })).not.toBeChecked();
  await expect(page.getByRole("switch", { name: "Show elapsed time" })).not.toBeChecked();
  await expect(page.getByRole("textbox", { name: "Custom status text" })).toHaveValue("Thesis writing");
  await expect(page.getByTestId("discord-presence-state")).toHaveText("Thesis writing");

  await page.keyboard.press("Escape");
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder(/Search commands/).fill("Toggle Discord Rich Presence");
  await page.getByText("Toggle Discord Rich Presence", { exact: true }).click();
  await openDiscordSettings(page);
  await expect(enabled).not.toBeChecked();
});

test("desktop presence tracks edited notes, nested canvas paths and study mode, retries, respects privacy and clears", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await expect(page.locator(".react-flow")).toBeVisible();
  await page.evaluate(async () => {
    const modulePath = "/src/kernel/platform/index.ts";
    const loaded = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === modulePath);
    const { getPlatform, setPlatformAdapter } = await import(loaded?.name ?? modulePath);
    const calls: Array<DiscordPresenceRequest | null> = [];
    Object.assign(window, { discordPresenceCalls: calls });
    let failFirst = true;
    const base = getPlatform();
    setPlatformAdapter({
      ...base,
      system: {
        ...base.system,
        isDesktop: true,
        setDiscordPresence: async (request: DiscordPresenceRequest | null) => {
          calls.push(request);
          if (request && failFirst) {
            failFirst = false;
            throw new Error("Open the Discord desktop app.");
          }
        },
      },
    });
  });
  const calls = () => page.evaluate(() => (window as unknown as {
    discordPresenceCalls: Array<DiscordPresenceRequest | null>;
  }).discordPresenceCalls);
  const current = async () => (await calls()).at(-1);

  await openDiscordSettings(page);
  await page.getByRole("textbox", { name: "Discord Application ID" }).fill(applicationId);
  await page.getByRole("textbox", { name: "Discord Application ID" }).press("Enter");
  await page.getByRole("switch", { name: "Discord Rich Presence" }).click();
  await expect(page.getByRole("status")).toContainText("Waiting for Discord");
  await expect(page.getByRole("status")).toHaveText("Connected", { timeout: 20_000 });

  await page.keyboard.press("Escape");
  await page.getByText(/Hypomania often feels productive/i).first().click();
  const editor = page.locator(".tiptap-editor .ProseMirror").first();
  await expect(editor).toBeVisible();
  await editor.click();
  await expect.poll(current, { timeout: 10_000 }).toMatchObject({
    applicationId,
    activity: { details: "Editing a note: Unipolar vs Bipolar Clues", state: "The Architecture of Bipolarity", startTimestamp: expect.any(Number) },
  });
  const startedAt = (await current())?.activity.startTimestamp;

  await page.evaluate(async () => {
    const modulePath = "/src/store/useInvestigationStore.ts";
    const loaded = performance.getEntriesByType("resource").find((entry) => new URL(entry.name).pathname === modulePath);
    const { useInvestigationStore } = await import(loaded?.name ?? modulePath);
    const store = useInvestigationStore.getState();
    const parent = store.createVaultFolder("Literature", "__ROOT__");
    const child = store.createVaultFolder("Evidence", parent);
    store.createVaultFolder("Interviews", child);
    const note = store.createFieldNote("Interview synthesis");
    store.setSelectedItem({ type: "note", id: note.id });
  });
  await expect(page.getByTestId("archive-breadcrumb-bar")).toContainText("Interviews");
  await expect(page.getByPlaceholder("Untitled note")).toHaveValue("Interview synthesis");
  await expect(page.locator(".tiptap-editor .ProseMirror").first()).toBeVisible();
  await page.locator(".tiptap-editor .ProseMirror").first().click();
  await expect.poll(current, { timeout: 10_000 }).toMatchObject({
    activity: {
      details: "Editing a note: Interview synthesis",
      state: "The Architecture of Bipolarity / Literature / Evidence / Interviews",
      startTimestamp: startedAt,
    },
  });

  await openDiscordSettings(page);
  await page.getByRole("switch", { name: "Share item titles" }).click();
  await page.getByRole("switch", { name: "Share canvas path" }).click();
  await expect.poll(current, { timeout: 10_000 }).toMatchObject({
    activity: { details: "Working on a note", state: "Researching with SuperLearn", startTimestamp: startedAt },
  });
  await expect(page.getByTestId("discord-presence-details")).not.toContainText("Interview synthesis");
  await expect(page.getByTestId("discord-presence-state")).toHaveText("Researching with SuperLearn");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Flashcards", exact: false }).first().click();
  await expect.poll(current, { timeout: 10_000 }).toMatchObject({
    activity: { details: "Studying flashcards", startTimestamp: startedAt },
  });

  await openDiscordSettings(page);
  await page.getByRole("switch", { name: "Discord Rich Presence" }).click();
  await expect.poll(current).toBeNull();
  await expect(page.getByRole("status")).toHaveText("Disabled");
});
