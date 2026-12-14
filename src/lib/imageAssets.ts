import { saveVaultImage } from "@/services/tauriBridge";

export interface SavedImageResult {
  src: string;
  title: string;
  naturalWidth?: number;
  naturalHeight?: number;
}

export function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read image file"));
    };
    reader.onerror = () => reject(reader.error || new Error("Image read failed"));
    reader.readAsDataURL(file);
  });
}

export function measureImageDimensions(
  dataUrl: string
): Promise<{ width?: number; height?: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || undefined,
        height: img.naturalHeight || undefined,
      });
    };
    img.onerror = () => resolve({});
    img.src = dataUrl;
  });
}

function guessExtension(mimeType: string): string {
  const m = mimeType.toLowerCase();
  if (m.includes("jpeg") || m.includes("jpg")) return "jpg";
  if (m.includes("webp")) return "webp";
  if (m.includes("gif")) return "gif";
  if (m.includes("svg")) return "svg";
  if (m.includes("bmp")) return "bmp";
  return "png";
}

export async function ingestImageBlobToVault(
  file: Blob,
  vaultPath: string | null,
  explicitName?: string
): Promise<SavedImageResult> {
  const fileName =
    explicitName ||
    ("name" in file && typeof (file as File).name === "string" && (file as File).name
      ? (file as File).name
      : `pasted-image.${guessExtension(file.type || "image/png")}`);

  const dataUrl = await readFileAsDataUrl(file);
  const dims = await measureImageDimensions(dataUrl);
  const savedSrc = await saveVaultImage(vaultPath, fileName, dataUrl);
  const title = fileName.replace(/\.[^.]+$/, "").trim() || "Image";

  return {
    src: savedSrc,
    title,
    naturalWidth: dims.width,
    naturalHeight: dims.height,
  };
}

export function extractImageFilesFromDataTransfer(
  dt: DataTransfer | null | undefined
): File[] {
  if (!dt) return [];
  const files: File[] = [];
  if (dt.items && dt.items.length > 0) {
    for (const item of Array.from(dt.items)) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
  }
  if (files.length === 0 && dt.files && dt.files.length > 0) {
    for (const f of Array.from(dt.files)) {
      if (f.type.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(f.name)) {
        files.push(f);
      }
    }
  }
  return files;
}
