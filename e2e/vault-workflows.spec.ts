import { expect, Page, test } from "@playwright/test";

function watchPageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" &&
        /maximum update depth|getSnapshot|React error/i.test(message.text())) {
      errors.push(message.text());
    }
  });
  return errors;
}

test("switches instantaneously between Flashcards and Canvas without unloading either tab", async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.goto("/");

  await expect(page.locator(".react-flow")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+2");
  await expect(page.getByTestId("flashcards-workspace-view")).toBeVisible();
  // Canvas remains mounted in DOM (cached)
  await expect(page.locator(".react-flow")).toBeAttached();
  // Sketch tab is completely gone
  await expect(page.getByRole("button", { name: "Sketch", exact: true })).toHaveCount(0);

  await page.keyboard.press("ControlOrMeta+1");
  await expect(page.locator(".react-flow")).toBeVisible();
  // Flashcards view remains mounted in DOM (cached)
  await expect(page.getByTestId("flashcards-workspace-view")).toBeAttached();

  expect(errors).toEqual([]);
});

test("opens CLI settings and creates folders from the vault dialog", async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.goto("/");

  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByPlaceholder(/Search commands/i)).toBeVisible();
  await page.getByRole("option", { name: /Configure Local AI CLI/ }).click();
  await expect(page.getByRole("heading", { name: "AI CLI Engine" })).toBeVisible();
  await expect(page.getByText(/no API keys/i)).toBeVisible();
  await page.keyboard.press("Escape");

  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("option", { name: /Switch \/ Manage Vault Folders/ }).click();
  const dialog = page.getByRole("dialog", { name: "Vault Folders" });
  await dialog.getByRole("button", { name: /The Determinant Paradox/ }).click();
  await expect(page.getByRole("banner").getByRole("button", { name: "The Determinant Paradox" })).toBeVisible();

  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("option", { name: /Switch \/ Manage Vault Folders/ }).click();
  await dialog.getByRole("tab", { name: "New folder" }).click();
  await dialog.getByRole("textbox", { name: "Folder name" }).fill("Reading notes");
  await dialog.getByRole("button", { name: "Create folder" }).click();
  await expect(page.getByRole("banner").getByRole("button", { name: "Reading notes" })).toBeVisible();

  expect(errors).toEqual([]);
});

test("keeps root and nested folder metadata and optional answers across reloads", async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.goto("/");

  const explorer = page.getByTestId("vault-file-explorer");
  await explorer.getByRole("button", { name: "New vault folder" }).click();
  const folderName = explorer.getByRole("textbox", { name: "New folder name" });
  await folderName.fill("Research journal");
  await folderName.press("Enter");
  await expect(page.locator(".react-flow__node")).toHaveCount(0);

  const metadataButton = page.getByRole("button", { name: "Folder metadata", exact: true });
  await metadataButton.click();
  const rootMetadata = page.getByTestId("folder-metadata-inspector");
  const description = rootMetadata.getByRole("button", { name: "Folder description", exact: true });
  await description.click();
  await rootMetadata.getByRole("button", { name: "Edit folder description" }).click();
  const descriptionInput = rootMetadata.getByRole("textbox", { name: "Folder description" });
  await expect(descriptionInput).toHaveCSS("resize", "none");
  await descriptionInput.fill("Working notes and sources");
  const tag = rootMetadata.getByRole("textbox", { name: "Add folder tag" });
  await tag.fill("reading");
  await tag.press("Enter");
  await rootMetadata.getByRole("textbox", { name: "New property key" }).fill("status");
  const propertyValue = rootMetadata.getByRole("textbox", { name: "New property value" });
  await propertyValue.fill("draft");
  await propertyValue.press("Enter");

  const rootGoal = rootMetadata.getByRole("textbox", { name: "New folder subgoal" });
  await rootGoal.fill("Open research question");
  await rootGoal.press("Enter");
  await expect(rootMetadata.getByRole("button", { name: "Add answer for Open research question" })).toBeVisible();

  const rootRow = explorer.getByText("Research journal", { exact: true });
  await rootRow.click({ button: "right" });
  await page.getByRole("menuitem", { name: "New subfolder canvas" }).click();
  await folderName.fill("Experiment notes");
  await folderName.press("Enter");
  await expect(page.getByTestId("archive-breadcrumb-bar")).toContainText("Experiment notes");

  await metadataButton.click();
  const subfolderMetadata = page.getByTestId("archive-note-editor");
  const nestedGoal = subfolderMetadata.getByRole("textbox", { name: "New folder subgoal" });
  await nestedGoal.fill("What does the first run show?");
  await subfolderMetadata.getByRole("button", { name: "+ Answer", exact: true }).click();
  await subfolderMetadata.getByRole("textbox", { name: "Optional answer for new subgoal" }).fill("The signal repeated in both trials.");
  await nestedGoal.press("Enter");
  const answer = subfolderMetadata.getByRole("textbox", { name: "Answer for What does the first run show?" });
  await expect(answer).toHaveValue("The signal repeated in both trials.");
  await answer.blur();

  // Wait for the debounced local storage write so the reload exercises hydration.
  await expect.poll(() => page.evaluate(() =>
    localStorage.getItem("superlearn-spatial-v5")
  )).toContain("The signal repeated in both trials.");
  await page.reload();

  await metadataButton.click();
  await expect(description).toHaveText("Working notes and sources");
  await expect(rootMetadata.getByRole("button", { name: "Remove tag reading" })).toBeVisible();
  await expect(rootMetadata.getByRole("button", { name: "Property value for status" })).toHaveText("draft");
  await expect(rootMetadata.getByRole("button", { name: "Add answer for Open research question" })).toBeVisible();

  await explorer.getByText("Experiment notes", { exact: true }).click();
  await metadataButton.click();
  await subfolderMetadata.getByRole("button", { name: "Edit answer for What does the first run show?" }).click();
  await expect(answer).toHaveValue("The signal repeated in both trials.");
  await subfolderMetadata.getByRole("button", { name: "Clear answer" }).click();
  await expect(subfolderMetadata.getByRole("button", { name: "Add answer for What does the first run show?" })).toBeVisible();

  expect(errors).toEqual([]);
});

test("opens a pre-vault save with missing collections and an old assessment phase", async ({ page }) => {
  const errors = watchPageErrors(page);
  await page.addInitScript(() => {
    const caseId = "case-bipolarity-architecture";
    localStorage.setItem("superlearn-spatial-v5", JSON.stringify({
      version: 0,
      state: {
        activeCaseId: caseId,
        sessions: {
          [caseId]: {
            caseId,
            phase: "interrogation",
            workspaceMode: "crime-gate",
            subgoals: [{
              id: "earlier-question",
              code: "SG-01",
              title: "Earlier research question",
              description: "",
              hintQuery: "Earlier research question",
              completed: true,
            }],
          },
        },
      },
    }));
  });
  await page.goto("/");

  await expect(page.locator(".react-flow")).toBeVisible();
  await expect(page.getByTestId("vault-file-explorer")).toBeVisible();
  await page.getByRole("button", { name: "Folder metadata", exact: true }).click();
  await expect(page.getByTestId("folder-metadata-inspector")
    .getByRole("button", { name: "Add answer for Earlier research question" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Recover workspace|Indictments|Enter Interrogation/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});
