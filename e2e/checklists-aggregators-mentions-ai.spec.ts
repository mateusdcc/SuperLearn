import { expect, test, type Page } from "@playwright/test";
import type { useInvestigationStore } from "../src/store/useInvestigationStore";

type Workspace = typeof useInvestigationStore;
const storeUrl = "/src/store/useInvestigationStore.ts";
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);

async function loadStore(page: Page) {
  await page.goto("/");
  await page.locator(".react-flow__pane").waitFor();
}

test("renders Markdown - [ ] checklists inline with checkboxes and without leading space", async ({
  page,
}) => {
  await loadStore(page);
  const noteId = await page.evaluate(async (url) => {
    const loaded = performance
      .getEntriesByType("resource")
      .find((entry) => new URL(entry.name).pathname === url);
    const { useInvestigationStore: store }: { useInvestigationStore: Workspace } =
      await import(loaded?.name ?? url);
    const s = store.getState();
    s.createVaultFolder("Checklist Test");
    const note = s.createFieldNote("Scales Note", undefined, { x: 180, y: 140 });
    s.updateFieldNote(note.id, { html: "<p></p>" });
    s.setSelectedItem({ type: "note", id: note.id });
    s.setRightPanelOpen(true);
    return note.id;
  }, storeUrl);

  const editor = page.locator(".tiptap-editor .ProseMirror");
  await editor.click();
  await page.keyboard.type("- [ ] Understand scales (social sciences)");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Their kind");

  const checkboxes = editor.locator('input[type="checkbox"]');
  await expect(checkboxes).toHaveCount(2);

  const firstText = editor.getByText("Understand scales (social sciences)", { exact: true });
  const secondText = editor.getByText("Their kind", { exact: true });
  await expect(firstText).toBeVisible();
  await expect(secondText).toBeVisible();

  // Verify checkbox and text sit on the SAME horizontal row (not stacked vertically!)
  const firstCbBox = await checkboxes.nth(0).boundingBox();
  const firstTextBox = await firstText.boundingBox();
  expect(firstCbBox).toBeTruthy();
  expect(firstTextBox).toBeTruthy();
  expect(Math.abs(firstCbBox!.y - firstTextBox!.y)).toBeLessThan(12);
  expect(firstTextBox!.x).toBeGreaterThan(firstCbBox!.x + firstCbBox!.width - 2);

  const secondCbBox = await checkboxes.nth(1).boundingBox();
  const secondTextBox = await secondText.boundingBox();
  expect(secondCbBox).toBeTruthy();
  expect(secondTextBox).toBeTruthy();
  expect(Math.abs(secondCbBox!.y - secondTextBox!.y)).toBeLessThan(12);
  expect(secondTextBox!.x).toBeGreaterThan(secondCbBox!.x + secondCbBox!.width - 2);
  expect(noteId).toBeTruthy();
});

test("aggregates across any vault canvas by UID, survives renames & moves, shows delete warning and broken UI", async ({
  page,
}) => {
  await loadStore(page);

  const setup = await page.evaluate(async (url) => {
    const loaded = performance
      .getEntriesByType("resource")
      .find((entry) => new URL(entry.name).pathname === url);
    const { useInvestigationStore: store }: { useInvestigationStore: Workspace } =
      await import(loaded?.name ?? url);
    const s = store.getState();

    // Verify AggregatorRegistry extension support on the kernel
    const kernel = (window as unknown as {
      __SUPERLEARN_KERNEL__?: {
        aggregators: {
          list: () => Array<{ id: string }>;
          register: (desc: {
            id: string;
            label: string;
            shortLabel: string;
            description: string;
            enableLabel: string;
            disableLabel: string;
            extractItems: () => unknown[];
            countItems: () => number;
          }) => () => void;
        };
      };
    }).__SUPERLEARN_KERNEL__;
    const hasSubgoalsExt = Boolean(
      kernel?.aggregators.list().some((ext) => ext.id === "subgoals")
    );
    const disposeCustom = kernel?.aggregators.register({
      id: "questions-test",
      label: "Key Questions Aggregator",
      shortLabel: "Questions",
      description: "Test custom aggregator extension",
      enableLabel: "Enable questions aggregator",
      disableLabel: "Disable questions aggregator",
      extractItems: () => [],
      countItems: () => 0,
    });
    const hasCustomExt = Boolean(
      kernel?.aggregators.list().some((ext) => ext.id === "questions-test")
    );
    disposeCustom?.();

    const destFolderId = s.createVaultFolder("Anxiety Master");
    const subArchiveId = s.createVaultFolder("Assessment Scales", "__ROOT__");
    const srcFolderId = s.createVaultFolder("Clinical Study");
    const note = s.createFieldNote("Scales TODO", undefined, { x: 480, y: 160 });
    s.updateFieldNote(note.id, {
      html: '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Compare GAD-7 and BAI</p></li></ul>',
    });
    s.configureSubgoalAggregator(note.id, {
      targetCanvasUid: subArchiveId,
      collapsible: true,
    });
    s.setRightPanelOpen(false);
    s.setSubgoalsHudOpen(true);

    return {
      hasSubgoalsExt,
      hasCustomExt,
      destFolderId,
      subArchiveId,
      srcFolderId,
      noteId: note.id,
    };
  }, storeUrl);

  expect(setup.hasSubgoalsExt).toBe(true);
  expect(setup.hasCustomExt).toBe(true);

  // 1. Rename both destination root folder AND subfolder, then move subfolder to another folder
  await page.evaluate(
    async ({ url, destFolderId, subArchiveId, srcFolderId }) => {
      const loaded = performance
        .getEntriesByType("resource")
        .find((entry) => new URL(entry.name).pathname === url);
      const { useInvestigationStore: store }: { useInvestigationStore: Workspace } =
        await import(loaded?.name ?? url);
      const s = store.getState();
      s.renameVaultFolder(destFolderId, "Anxiety Overview");
      s.selectCase(destFolderId);
      s.updateArchiveNode(subArchiveId, { title: "Rating Scales" });
      // Move subfolder across root folders!
      s.moveItemToFolder("archive", subArchiveId, destFolderId, srcFolderId, null);
      s.selectCase(srcFolderId);
      s.enterArchive(subArchiveId);
      s.setSubgoalsHudOpen(true);
    },
    { url: storeUrl, ...setup }
  );

  // Aggregated task STILL appears inside moved & renamed subfolder!
  await expect(
    page.getByRole("checkbox", { name: "Compare GAD-7 and BAI", exact: true })
  ).toBeVisible();

  // 2. Retarget aggregator to "Anxiety Overview" root folder, then test Delete Warning dialog
  await page.evaluate(
    async ({ url, srcFolderId, destFolderId, noteId }) => {
      const loaded = performance
        .getEntriesByType("resource")
        .find((entry) => new URL(entry.name).pathname === url);
      const { useInvestigationStore: store }: { useInvestigationStore: Workspace } =
        await import(loaded?.name ?? url);
      const s = store.getState();
      s.selectCase(srcFolderId);
      s.exitToArchive(null);
      s.configureSubgoalAggregator(noteId, {
        targetCanvasUid: destFolderId,
        collapsible: true,
      });
    },
    { url: storeUrl, ...setup }
  );

  // Right-click "Clinical Study" -> Delete folder -> warning lists outgoing aggregator items
  await page
    .getByTestId(`sidebar-root-folder-${setup.srcFolderId}`)
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete folder", exact: true }).click();
  const deleteDialog = page.getByTestId("canvas-delete-warning-dialog");
  await expect(deleteDialog).toBeVisible();
  await expect(
    deleteDialog.getByTestId("delete-warning-outgoing-aggregators")
  ).toContainText("Scales TODO");
  await expect(
    deleteDialog.getByTestId("delete-warning-outgoing-aggregators")
  ).toContainText("Anxiety Overview");
  await deleteDialog.getByRole("button", { name: "Cancel" }).click();
  await expect(deleteDialog).toBeHidden();

  // 3. Delete "Anxiety Overview" -> warning lists incoming aggregator that will break -> confirm!
  await page
    .getByTestId(`sidebar-root-folder-${setup.destFolderId}`)
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete folder", exact: true }).click();
  await expect(deleteDialog).toBeVisible();
  await expect(
    deleteDialog.getByTestId("delete-warning-broken-incoming")
  ).toContainText("Scales TODO");
  await deleteDialog.getByRole("button", { name: "Delete folder" }).click();
  await expect(deleteDialog).toBeHidden();

  // 4. Verify broken destination UI appears on canvas card, Subgoals HUD, AND note editor!
  await expect(
    node(page, setup.noteId).getByTestId("note-card-broken-aggregator")
  ).toBeVisible();
  await expect(page.getByTestId("hud-broken-aggregators-banner")).toContainText(
    "Scales TODO"
  );

  await node(page, setup.noteId).getByTestId("note-card-broken-aggregator").click();
  await expect(page.getByTestId("note-broken-aggregator-banner")).toBeVisible();
  await expect(page.getByTestId("aggregator-broken-status")).toBeVisible();
});

test("supports vault-wide @ mentions with autocomplete menu inside regular notes", async ({
  page,
}) => {
  await loadStore(page);

  const ids = await page.evaluate(async (url) => {
    const loaded = performance
      .getEntriesByType("resource")
      .find((entry) => new URL(entry.name).pathname === url);
    const { useInvestigationStore: store }: { useInvestigationStore: Workspace } =
      await import(loaded?.name ?? url);
    const s = store.getState();

    const betaId = s.createVaultFolder("Folder Beta");
    const betaNote = s.createFieldNote("Hamilton Anxiety Scale", undefined, {
      x: 160,
      y: 120,
    });
    const alphaId = s.createVaultFolder("Folder Alpha");
    const alphaNote = s.createFieldNote("Synthesis Draft", undefined, {
      x: 160,
      y: 120,
    });
    s.updateFieldNote(alphaNote.id, { html: "<p></p>" });
    s.setSelectedItem({ type: "note", id: alphaNote.id });
    s.setRightPanelOpen(true);

    return { betaId, betaNoteId: betaNote.id, alphaId, alphaNoteId: alphaNote.id };
  }, storeUrl);

  const editor = page.locator(".tiptap-editor .ProseMirror");
  await editor.click();
  await page.keyboard.type("Compare with @Hamilton");

  const menu = page.getByTestId("note-vault-mention-menu");
  await expect(menu).toBeVisible();
  await expect(menu).toContainText("Hamilton Anxiety Scale");
  await expect(menu).toContainText("Folder Beta");

  await page.keyboard.press("Enter");
  await expect(menu).toBeHidden();

  const mentionPill = editor.locator('[data-vault-mention]', {
    hasText: "@Hamilton Anxiety Scale",
  });
  await expect(mentionPill).toBeVisible();

  // Clicking the cross-vault mention pill navigates to Folder Beta & opens Hamilton Anxiety Scale!
  await mentionPill.click();
  await expect
    .poll(async () =>
      page.evaluate(async (url) => {
        const loaded = performance
          .getEntriesByType("resource")
          .find((entry) => new URL(entry.name).pathname === url);
        const { useInvestigationStore: store }: { useInvestigationStore: Workspace } =
          await import(loaded?.name ?? url);
        const s = store.getState();
        return { activeCaseId: s.activeCaseId, selectedId: s.selectedItem?.id ?? null };
      }, storeUrl)
    )
    .toEqual({ activeCaseId: ids.betaId, selectedId: ids.betaNoteId });
});

test("AI Canvas Command reads the opened canvas and generates a flashcard stack from its content", async ({
  page,
}) => {
  await loadStore(page);

  await page.evaluate(async (url) => {
    const loaded = performance
      .getEntriesByType("resource")
      .find((entry) => new URL(entry.name).pathname === url);
    const { useInvestigationStore: store }: { useInvestigationStore: Workspace } =
      await import(loaded?.name ?? url);
    const s = store.getState();
    s.createVaultFolder("Anxiety Assessment");
    s.setRightPanelOpen(false);
    s.setSubgoalsHudOpen(false);
    s.spawnBrowserCardFromArticle(
      {
        title: "Anxiety Assessment Questionnaires",
        url: "https://en.wikipedia.org/wiki/Anxiety_assessment",
        domain: "en.wikipedia.org",
        source_kind: "wikipedia",
        excerpt: "Common clinical anxiety rating scales and questionnaires.",
        markdown: [
          "# Anxiety Assessment Questionnaires",
          "",
          "- **GAD-7**: 7-item self-report questionnaire screening generalized anxiety disorder severity.",
          "- **Beck Anxiety Inventory (BAI)**: 21-item multiple-choice self-report focusing on somatic anxiety symptoms.",
          "- **Hamilton Anxiety Rating Scale (HAM-A)**: 14-item clinician-administered scale measuring psychic and somatic anxiety.",
          "- **State-Trait Anxiety Inventory (STAI)**: 40-item instrument distinguishing temporary state anxiety from enduring trait anxiety.",
        ].join("\n"),
        word_count: 60,
        fetched_at: new Date().toISOString(),
      },
      undefined,
      { x: 120, y: 120 }
    );
  }, storeUrl);

  // Open AI Canvas Command via shortcut (⌘J / Ctrl+J)
  await page.locator(".react-flow__pane").click({ position: { x: 700, y: 400 } });
  await page.keyboard.press("ControlOrMeta+j");

  const dialog = page.getByTestId("ai-canvas-command-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId("ai-canvas-command-context")).toContainText(
    "Anxiety Assessment"
  );

  await dialog
    .getByTestId("ai-canvas-command-input")
    .fill(
      "Generate a flashcard stack of the different anxiety assessment questionnaires"
    );
  await dialog.getByRole("button", { name: "Run" }).click();

  await expect(dialog.getByTestId("ai-canvas-command-result")).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();

  // Verify a real flashcard stack node was generated on the canvas with cards from the canvas content!
  const deckData = await page.evaluate(async (url) => {
    const loaded = performance
      .getEntriesByType("resource")
      .find((entry) => new URL(entry.name).pathname === url);
    const { useInvestigationStore: store }: { useInvestigationStore: Workspace } =
      await import(loaded?.name ?? url);
    const sess = store.getState().getActiveSession();
    return sess.flashcards;
  }, storeUrl);

  expect(deckData.length).toBeGreaterThanOrEqual(1);
  const deck = deckData[deckData.length - 1];
  expect(deck.cards.length).toBeGreaterThanOrEqual(4);
  const allCardText = deck.cards.map((c) => `${c.front} ${c.back}`).join(" ");
  expect(allCardText).toContain("GAD-7");
  expect(allCardText).toContain("Beck Anxiety Inventory");
  expect(allCardText).toContain("Hamilton Anxiety Rating Scale");
  expect(allCardText).toContain("State-Trait Anxiety Inventory");
  await expect(page.locator(".react-flow__node-flashcardCard")).toHaveCount(1);
});
