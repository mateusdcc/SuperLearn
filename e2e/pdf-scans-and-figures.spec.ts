import { expect, test } from "@playwright/test";
import type { useInvestigationStore } from "../src/store/useInvestigationStore";

function scannedPdf() {
  // A 64 × 64 JPEG 2000 image with blue and orange halves, like a scanned PDF page.
  const image = Buffer.from(
    "/0//UQAvAAAAAABAAAAAQAAAAAAAAAAAAAAAQAAAAEAAAAAAAAAAAAADBwEBBwEBBwEB/1IADAAAAAEABQQEAAH/XA" +
    "ATQEBISFBISFBISFBISFBISFD/ZAAlAAFDcmVhdGVkIGJ5IE9wZW5KUEVHIHZlcnNpb24gMi41LjT/kAAKAAAAAAD/" +
    "AAH/k9+AMAlW33GWf8PnCAFbTePfgCACoULcx9oKAAgeHu3BwfOEAAFgi3/H2ggAAWtV88faFAAXKuExBxmSLz0vwf" +
    "OHABfW4zguf5/H2hIAF9bjXMifytCGx9oiACFt8Y6/dbMHFGEG9d1v3RQnw+oLACIaDmRXCZ/0AAC/x9oYACIaCSFE" +
    "vTFYAwV/J8faHgA18j+qrrcYBIjADLIAWB/D6g0ANp5B433LxkSUHv4ki8faLAA2nkGrWkfGRJQe/iIm1FbdfnB3zf" +
    "N/x9oiAF76xT+b9BvgDCQl8LNAAYR/w+oGAF+mxz//CsfaDABfpsc//3//2Q==",
    "base64",
  );
  const paint = "q 320 0 0 320 0 0 cm /Scan Do Q\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 320] /Resources << /XObject << /Scan 4 0 R >> >> /Contents 5 0 R >>",
    `<< /Type /XObject /Subtype /Image /Width 64 /Height 64 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /JPXDecode /Length ${image.length} >>\nstream\n${image.toString("latin1")}\nendstream`,
    `<< /Length ${paint.length} >>\nstream\n${paint}endstream`,
  ];
  let pdf = "%PDF-1.5\n";
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Array.from(Buffer.from(pdf, "latin1"));
}

test("renders a scanned PDF and saves cropped and embedded figures in the vault", async ({ page }) => {
  const vaultPath = "/Users/test/Scan Vault";
  const savedAssets = new Map<string, { vaultPath: string; bytes: Buffer }>();
  await page.exposeFunction("savePdfTestAsset", (args: { vaultPath: string; filename: string; base64Data: string }) => {
    const path = `/test-vault-assets/${args.filename}`;
    savedAssets.set(path, { vaultPath: args.vaultPath, bytes: Buffer.from(args.base64Data.split(",")[1], "base64") });
    return new URL(path, page.url()).href;
  });
  await page.route("**/test-vault-assets/*", async (route) => {
    const asset = savedAssets.get(new URL(route.request().url()).pathname);
    await route.fulfill(asset && asset.vaultPath === vaultPath
      ? { contentType: "image/png", body: asset.bytes }
      : { status: 404 });
  });

  await page.goto("/");
  const pane = page.locator(".react-flow__pane");
  await pane.waitFor();
  const storeUrl = await page.evaluate(() => performance.getEntriesByType("resource")
    .find((entry) => new URL(entry.name).pathname === "/src/store/useInvestigationStore.ts")!.name);
  const transfer = await page.evaluateHandle(async ({ storeUrl, bytes }) => {
    const { useInvestigationStore: store }: { useInvestigationStore: typeof useInvestigationStore } = await import(storeUrl);
    store.getState().createVaultFolder("Scans");
    store.getState().setLeftSidebarOpen(false);
    store.getState().setRightPanelOpen(false);
    const transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(bytes)], "Scanned PDF.pdf", { type: "application/pdf" }));
    return transfer;
  }, { storeUrl, bytes: scannedPdf() });
  await pane.dispatchEvent("dragover", { dataTransfer: transfer });
  await pane.dispatchEvent("drop", { dataTransfer: transfer, clientX: 740, clientY: 390 });

  const pdf = page.locator(".react-flow__node-pdfCard");
  const surface = pdf.getByTestId("pdf-page-surface");
  const paintedPixel = () => surface.locator("canvas").evaluate((canvas: HTMLCanvasElement) =>
    Array.from(canvas.getContext("2d")!.getImageData(canvas.width / 4, canvas.height / 4, 1, 1).data));
  await expect.poll(paintedPixel).toEqual([18, 144, 240, 255]);

  await page.evaluate(async ({ storeUrl, vaultPath }) => {
    const { useInvestigationStore: store }: { useInvestigationStore: typeof useInvestigationStore } = await import(storeUrl);
    const mocksModule = "/node_modules/@tauri-apps/api/mocks.js";
    const { mockIPC } = await import(mocksModule);
    const desktop = window as Window & { savePdfTestAsset: (args: unknown) => Promise<string> };
    mockIPC((command: string, args: unknown) => {
      if (command === "save_vault_image") return desktop.savePdfTestAsset(args);
    });
    store.setState({ activeVault: { id: "scan-vault", name: "Scan Vault", path: vaultPath, lastOpenedAt: "" } });
  }, { storeUrl, vaultPath });

  const openPageMenu = () => surface.click({ button: "right", position: { x: 30, y: 30 } });
  await openPageMenu();
  await page.getByRole("menuitem", { name: "Crop figure from page 1 to image" }).click();
  await expect(surface).toHaveClass(/cursor-crosshair/);
  const box = (await surface.boundingBox())!;
  await page.mouse.move(box.x + 18, box.y + 18);
  await page.mouse.down();
  await page.mouse.move(box.x + 75, box.y + 75, { steps: 4 });
  await page.mouse.up();
  const crop = page.getByRole("img", { name: "Scanned PDF · Figure (p. 1)" });
  await expect(crop).toHaveAttribute("src", /\/test-vault-assets\/Scanned-PDF-p1-crop\.png$/);
  await expect.poll(() => crop.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(8);
  expect(await crop.evaluate((img: HTMLImageElement) => {
    const ctx = document.createElement("canvas").getContext("2d")!;
    ctx.drawImage(img, 0, 0, 1, 1);
    return Array.from(ctx.getImageData(0, 0, 1, 1).data);
  })).toEqual([18, 144, 240, 255]);

  await openPageMenu();
  await page.getByRole("menuitem", { name: "Extract embedded images (page 1)" }).click();
  const embedded = page.getByRole("img", { name: "Scanned PDF · Image 1 (p. 1)" });
  await expect(embedded).toHaveAttribute("src", /\/test-vault-assets\/Scanned-PDF-p1-img1\.png$/);
  await expect.poll(() => embedded.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(64);

  await page.reload();
  await expect.poll(paintedPixel).toEqual([18, 144, 240, 255]);
  await expect.poll(() => crop.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(8);
  await expect.poll(() => embedded.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(64);
});
