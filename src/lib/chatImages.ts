import { getPlatform } from "@/kernel/platform";
import { readFileAsDataUrl } from "@/lib/imageAssets";
import type { AiPromptImage } from "@/types/ai";

async function rasterizeImage(blob: Blob): Promise<Blob> {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context || !canvas.width || !canvas.height) throw new Error("Invalid image");
    context.drawImage(image, 0, 0);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Could not convert image")), "image/png");
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function loadChatImage(src: string, label: string): Promise<AiPromptImage> {
  const url = getPlatform().assets.resolveVaultAssetUrl(src);
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000), credentials: "omit" });
  if (!response.ok) throw new Error("Image could not be loaded");
  let blob = await response.blob();
  if (!["image/png", "image/jpeg", "image/webp"].includes(blob.type)) {
    // SVG, BMP and animated images need a static raster representation for vision models.
    blob = await rasterizeImage(blob);
  }
  return { label, dataUrl: await readFileAsDataUrl(blob) };
}

export class ChatImageReadError extends Error {}
