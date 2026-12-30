import { expect, test } from "@playwright/test";

test.describe("Microkernel + SOLID Architecture Verification", () => {
  test("boots all built-in plugins and populates node, command, and search registries", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto("/");
    await expect(page.locator(".react-flow")).toBeVisible();

    const summary = await page.evaluate(() => {
      const k = (window as unknown as {
        __SUPERLEARN_KERNEL__?: {
          listPlugins: () => Array<{ id: string }>;
          nodes: { list: () => Array<{ flowType: string }> };
          commands: { list: () => Array<{ id: string }> };
          search: { listTabs: () => Array<{ id: string }> };
        };
      }).__SUPERLEARN_KERNEL__;
      if (!k) return null;
      return {
        plugins: k.listPlugins().map((p) => p.id),
        nodeTypes: k.nodes.list().map((n) => n.flowType),
        commandCount: k.commands.list().length,
        searchTabs: k.search.listTabs().map((t) => t.id),
      };
    });

    expect(summary).not.toBeNull();
    expect(summary!.plugins).toEqual(
      expect.arrayContaining([
        "superlearn.graph",
        "superlearn.browser",
        "superlearn.chat",
        "superlearn.notes",
        "superlearn.goals",
        "superlearn.flashcards",
        "superlearn.archives",
        "superlearn.media",
        "superlearn.pdf",
        "superlearn.search",
      ])
    );
    expect(summary!.nodeTypes).toEqual(
      expect.arrayContaining([
        "sectionGroup",
        "graphCard",
        "browserCard",
        "chatCard",
        "noteCard",
        "goalCard",
        "flashcardCard",
        "archiveCard",
        "stackCard",
        "imageCard",
        "symlinkCard",
        "pdfCard",
      ])
    );
    expect(summary!.commandCount).toBeGreaterThanOrEqual(50);
    expect(summary!.searchTabs).toEqual(
      expect.arrayContaining([
        "wikipedia",
        "sentences",
        "pdfs",
        "arxiv",
        "literature",
        "web",
        "all",
      ])
    );

    // Verify modularized Settings sections + global search work end-to-end
    await page.keyboard.press("ControlOrMeta+,");
    const searchInput = page.getByPlaceholder(/Search all settings/i);
    await expect(searchInput).toBeVisible();
    await searchInput.fill("Wikipedia");
    await expect(page.getByText(/Wikipedia languages/i).first()).toBeVisible();
    await page.keyboard.press("Escape");

    // Verify Command Palette is wired to kernel.commands
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByRole("dialog", { name: "Command Palette" })).toBeVisible();
    await expect(page.getByText("New Note Card")).toBeVisible();

    expect(errors).toEqual([]);
  });
});
