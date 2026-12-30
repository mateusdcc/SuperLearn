import { expect, test, type Page } from "@playwright/test";
import type { useInvestigationStore } from "../src/store/useInvestigationStore";

type Workspace = typeof useInvestigationStore;
const STORE_URL = "/src/store/useInvestigationStore.ts";
const COMMAND_URL = "/src/lib/commandActions.ts";

async function loadLiveStore<T>(
  page: Page,
  fn: (store: Workspace) => T | Promise<T>
): Promise<T> {
  return page.evaluate(
    async ({ storeUrl, fnSource }) => {
      const loaded = performance
        .getEntriesByType("resource")
        .find((entry) => new URL(entry.name).pathname === storeUrl);
      const { useInvestigationStore: store } = await import(
        loaded?.name ?? storeUrl
      );
      const runner = new Function("store", `return (${fnSource})(store);`);
      return runner(store);
    },
    { storeUrl: STORE_URL, fnSource: fn.toString() }
  );
}

// Minimal valid 1-page PDF binary for testing 1-click remote PDF import
const MINIMAL_PDF_BYTES = Buffer.from(
  "%PDF-1.4\n1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n" +
    "2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n" +
    "3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] >>endobj\n" +
    "xref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n" +
    "trailer<< /Size 4 /Root 1 0 R >>\nstartxref\n190\n%%EOF\n"
);

async function mockResearchProviders(page: Page) {
  await page.route(/wikipedia\.org\/w\/api\.php/, async (route) => {
    const url = route.request().url();
    if (url.includes("action=parse")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          parse: {
            title: "Knowledge space",
            text: "<p>Knowledge space theory is a mathematical framework developed by Jean-Paul Doignon and Jean-Claude Falmagne for assessing human knowledge states.</p>",
          },
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        query: {
          search: [
            {
              pageid: 901,
              title: "Knowledge space",
              snippet:
                "Mathematical theory of knowledge assessment created by Doignon and Falmagne.",
              timestamp: "2026-01-10T00:00:00Z",
            },
          ],
        },
      }),
    });
  });

  await page.route(/api\.openalex\.org\/works/, async (route) => {
    const url = route.request().url();

    // Direct work lookup (article clip or citation seed)
    if (/\/works\/W3000000002(\?|$)/.test(url)) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: "https://openalex.org/W3000000002",
          display_name: "Competence-based Knowledge Space Theory",
          publication_year: 2015,
          cited_by_count: 185,
          open_access: { is_oa: false },
          primary_location: { source: { display_name: "Journal of Mathematical Psychology" } },
          authorships: [{ author: { display_name: "Jürgen Heller" } }],
          abstract_inverted_index: {
            Extends: [0],
            knowledge: [1],
            spaces: [2],
            with: [3],
            "skills.": [4],
          },
        }),
      });
      return;
    }

    if (/\/works\/W2012345678(\?|$)/.test(url)) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: "https://openalex.org/W2012345678",
          display_name: "Spaces for the Assessment of Knowledge",
          doi: "https://doi.org/10.1016/S0020-7373(85)80031-6",
          publication_year: 1985,
          cited_by_count: 742,
          open_access: { is_oa: true, oa_url: "https://example.edu/kst-1985.pdf" },
          best_oa_location: { pdf_url: "https://example.edu/kst-1985.pdf" },
          primary_location: { source: { display_name: "IJMMS" } },
          authorships: [
            { author: { display_name: "Jean-Paul Doignon" } },
            { author: { display_name: "Jean-Claude Falmagne" } },
          ],
          abstract_inverted_index: {
            Foundational: [0],
            paper: [1],
            introducing: [2],
            knowledge: [3],
            "spaces.": [4],
          },
          referenced_works: ["https://openalex.org/W1000000001"],
        }),
      });
      return;
    }

    // Cited-by query
    if (url.includes("filter=cites:")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          results: [
            {
              id: "https://openalex.org/W3000000002",
              display_name: "Competence-based Knowledge Space Theory",
              publication_year: 2015,
              cited_by_count: 185,
              open_access: { is_oa: false },
              primary_location: { source: { display_name: "Journal of Mathematical Psychology" } },
              authorships: [{ author: { display_name: "Jürgen Heller" } }],
              abstract_inverted_index: {
                Extends: [0],
                knowledge: [1],
                spaces: [2],
                with: [3],
                "skills.": [4],
              },
            },
          ],
        }),
      });
      return;
    }

    // Referenced works query
    if (url.includes("filter=openalex:")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          results: [
            {
              id: "https://openalex.org/W1000000001",
              display_name: "Birkhoff Representation Theorem for Finite Distributive Lattices",
              publication_year: 1937,
              cited_by_count: 910,
              open_access: { is_oa: true },
              primary_location: { source: { display_name: "Annals of Mathematics" } },
              authorships: [{ author: { display_name: "Garrett Birkhoff" } }],
              abstract_inverted_index: {
                Lattice: [0],
                foundations: [1],
                of: [2],
                surmise: [3],
                "relations.": [4],
              },
            },
          ],
        }),
      });
      return;
    }

    // Standard OpenAlex search
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        results: [
          {
            id: "https://openalex.org/W2012345678",
            display_name: "Spaces for the Assessment of Knowledge",
            doi: "https://doi.org/10.1016/S0020-7373(85)80031-6",
            publication_year: 1985,
            cited_by_count: 742,
            open_access: { is_oa: true, oa_url: "https://example.edu/kst-1985.pdf" },
            best_oa_location: { pdf_url: "https://example.edu/kst-1985.pdf" },
            primary_location: { source: { display_name: "IJMMS" } },
            authorships: [
              { author: { display_name: "Jean-Paul Doignon" } },
              { author: { display_name: "Jean-Claude Falmagne" } },
            ],
            abstract_inverted_index: {
              Foundational: [0],
              paper: [1],
              introducing: [2],
              knowledge: [3],
              "spaces.": [4],
            },
          },
        ],
      }),
    });
  });

  await page.route(/api\.semanticscholar\.org\/graph\/v1\/paper\/search/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
          {
            paperId: "s2kst2011",
            title: "Learning Spaces: Interdisciplinary Applied Mathematics",
            url: "https://www.semanticscholar.org/paper/s2kst2011",
            year: 2011,
            citationCount: 420,
            isOpenAccess: true,
            tldr: { text: "Comprehensive mathematical monograph on Knowledge Space Theory." },
            authors: [{ name: "Jean-Claude Falmagne" }, { name: "Jean-Paul Doignon" }],
            venue: "Springer",
            externalIds: { DOI: "10.1007/978-3-642-01039-2" },
          },
        ],
      }),
    });
  });

  await page.route(/openlibrary\.org\/search\.json/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        docs: [
          {
            key: "/works/OL99999W",
            title: "Knowledge Spaces (Springer Monograph)",
            author_name: ["Jean-Paul Doignon", "Jean-Claude Falmagne"],
            first_publish_year: 1999,
            publisher: ["Springer"],
            subject: ["Mathematical psychology"],
            edition_count: 4,
            has_fulltext: false,
          },
        ],
      }),
    });
  });

  await page.route(/openlibrary\.org\/works\/OL99999W\.json/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        title: "Knowledge Spaces (Springer Monograph)",
        description: "The classic textbook on Knowledge Space Theory by Doignon and Falmagne.",
        first_publish_date: "1999",
        subjects: ["Mathematical psychology", "Adaptive assessment"],
      }),
    });
  });

  await page.route(/ebi\.ac\.uk\/europepmc|api\.crossref\.org/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ resultList: { result: [] }, message: { items: [] } }),
    });
  });

  await page.route(/localhost:8888\/search/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        results: [
          {
            title: "Teoria dos Espaços de Conhecimento — Notas de Aula USP",
            url: "https://ime.usp.br/kst/notas",
            content: "Notas introdutórias em português sobre espaços de conhecimento.",
            engine: "google",
          },
        ],
      }),
    });
  });

  await page.route("https://example.edu/kst-1985.pdf", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/pdf",
      body: MINIMAL_PDF_BYTES,
    });
  });

  await page.route(/r\.jina\.ai\//, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "text/plain",
      body: "Title: Notas de Aula USP\nMarkdown Content:\nIntrodução completa em português sobre a Teoria dos Espaços de Conhecimento de Falmagne e Doignon.",
    });
  });
}

test.describe("Research Harvest, Academic Providers, Open PDF Import & Citation Graph", () => {
  test.beforeEach(async ({ page }) => {
    await mockResearchProviders(page);
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForSelector(".react-flow__pane");
  });

  test("harvests bilingual multi-source results, imports open PDFs, explores citations, and batches into archive", async ({
    page,
  }) => {
    // 1. Configure SearXNG URL in Settings -> Search and verify persistence
    await page.evaluate(async (cmdUrl) => {
      const loaded = performance
        .getEntriesByType("resource")
        .find((entry) => new URL(entry.name).pathname === cmdUrl);
      const { runCommandAction } = await import(loaded?.name ?? cmdUrl);
      runCommandAction("openSearchSettings");
    }, COMMAND_URL);
    const settingsDialog = page.getByRole("dialog");
    await expect(settingsDialog.getByLabel("SearXNG instance URL")).toBeVisible();
    await settingsDialog.getByLabel("SearXNG instance URL").fill("http://localhost:8888");
    await expect(settingsDialog.getByLabel("Jina Reader fallback")).toBeVisible();
    await expect(settingsDialog.getByRole("button", { name: "Search provider OpenAlex" })).toBeVisible();
    await expect(settingsDialog.getByRole("button", { name: "Search provider Semantic Scholar" })).toBeVisible();
    await expect(settingsDialog.getByRole("button", { name: "Search provider Books" })).toBeVisible();
    await page.keyboard.press("Escape");

    // 2. Open Research Harvest via Command Palette (proves commandActions.ts registration)
    await page.keyboard.press("Meta+k");
    const palette = page.getByTestId("command-palette-dialog");
    await expect(palette).toBeVisible();
    await palette.getByPlaceholder(/Search commands/i).fill("Research Harvest");
    await palette.getByText(/Research Harvest \(Multi-Source Bibliography/i).click();

    const omnibar = page.getByRole("dialog", { name: "Research Browser Omnibar" });
    await expect(omnibar).toBeVisible();

    // 3. Run primary Portuguese query + secondary English query simultaneously
    await omnibar
      .getByPlaceholder(/Harvest a topic across Wikipedia, OpenAlex/i)
      .fill("Teoria dos Espaços de Conhecimento");
    await omnibar.getByRole("button", { name: "+ 2nd language" }).click();
    await omnibar.getByLabel("Secondary language query").fill("Knowledge Space Theory");

    // Verify all 5 resource streams appear (Wikipedia, OpenAlex, Semantic Scholar, Books, SearXNG Web)
    await expect(omnibar.getByText("Spaces for the Assessment of Knowledge")).toBeVisible();
    await expect(omnibar.getByText("Learning Spaces: Interdisciplinary Applied Mathematics")).toBeVisible();
    await expect(omnibar.getByText("Knowledge Spaces (Springer Monograph)")).toBeVisible();
    await expect(omnibar.getByText("Teoria dos Espaços de Conhecimento — Notas de Aula USP")).toBeVisible();
    await expect(omnibar.getByText(/742 cites/)).toBeVisible();

    // 4. Filter by Open PDFs and click 1-click PDF import
    await omnibar.getByRole("tab", { name: /Open PDFs/i }).click();
    await expect(omnibar.getByText("Spaces for the Assessment of Knowledge")).toBeVisible();
    await omnibar.getByRole("button", { name: "PDF", exact: true }).first().click();

    await expect
      .poll(async () =>
        loadLiveStore(page, (store) =>
          store
            .getState()
            .getActiveSession()
            .pdfs.map((p) => p.title)
        )
      )
      .toContain("Spaces for the Assessment of Knowledge");

    // 5. Explore inline Citations drawer right inside Harvest
    await omnibar.getByRole("button", { name: "Citations" }).first().click();
    const drawer = omnibar.getByTestId("harvest-citations-drawer");
    await expect(drawer).toBeVisible();
    await expect(
      drawer.getByText("Birkhoff Representation Theorem for Finite Distributive Lattices")
    ).toBeVisible();
    await drawer.getByRole("button", { name: /Cited By/i }).click();
    await expect(drawer.getByText("Competence-based Knowledge Space Theory")).toBeVisible();
    await drawer.getByLabel("Close citation graph").click();

    // 6. Switch back to All, multi-select 2 items, and batch-add as collapsible Archive
    await omnibar.getByRole("tab", { name: /^All\b/i }).click();
    await omnibar.getByLabel("Select Spaces for the Assessment of Knowledge").click();
    await omnibar.getByLabel("Select Knowledge Spaces (Springer Monograph)").click();
    const batchFooter = omnibar.getByTestId("harvest-batch-footer");
    await expect(batchFooter).toBeVisible();
    await batchFooter.getByRole("button", { name: /Add as Archive \(2\)/i }).click();

    await expect
      .poll(async () =>
        loadLiveStore(page, (store) =>
          store
            .getState()
            .getActiveSession()
            .archives.map((a) => ({ title: a.title, count: a.memberIds.length }))
        )
      )
      .toContainEqual({
        title: "Harvest: Teoria dos Espaços de Conhecimento",
        count: 2,
      });
  });

  test("right-clicking a paper card on canvas explores citations and adds linked citing paper", async ({
    page,
  }) => {
    // Spawn an OpenAlex paper source on canvas
    const sourceId = await loadLiveStore(page, (store) => {
      const state = store.getState();
      const created = state.spawnBrowserCardFromArticle(
        {
          title: "Spaces for the Assessment of Knowledge",
          url: "https://openalex.org/W2012345678",
          domain: "openalex.org",
          source_kind: "openalex",
          excerpt: "Foundational paper introducing knowledge spaces.",
          markdown: "## Abstract\n\nFoundational paper introducing knowledge spaces.",
          word_count: 8,
          fetched_at: new Date().toISOString(),
          outbound_links: [],
        },
        undefined,
        { x: 320, y: 180 }
      );
      return created.id;
    });

    const card = page.locator(`[data-source-node-id="${sourceId}"]`);
    await expect(card).toBeVisible();
    await card.click({ button: "right", position: { x: 40, y: 16 } });

    const menu = page.getByRole("menu", { name: "Canvas context menu" });
    await expect(menu).toBeVisible();
    await menu.getByText("Explore citations & references…").click();

    const citationsDialog = page.getByRole("dialog", {
      name: /Explore Paper Citations/i,
    });
    await expect(citationsDialog).toBeVisible();
    await expect(
      citationsDialog.getByText("Birkhoff Representation Theorem for Finite Distributive Lattices")
    ).toBeVisible();

    await citationsDialog.getByRole("button", { name: /Cited By/i }).click();
    await expect(
      citationsDialog.getByText("Competence-based Knowledge Space Theory")
    ).toBeVisible();
    await citationsDialog.getByRole("button", { name: "Canvas" }).first().click();

    await expect
      .poll(async () =>
        loadLiveStore(page, (store) =>
          store
            .getState()
            .getActiveSession()
            .sources.map((src) => src.title)
        )
      )
      .toContain("Competence-based Knowledge Space Theory");
  });
});
