import type { LoadedVibeImage } from "@/types/cue";

export interface AttachedVibeImage {
  name: string;
  mimeType: string;
  dataBase64: string;
  previewUrl: string;
}

const MAX_IMAGE_SOURCE_BYTES = 15 * 1024 * 1024;
const DOWNSCALE_THRESHOLD_BYTES = 1.5 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 1280;

const SUPPORTED_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);

function normalizeImageMime(raw: string): string | null {
  const lower = raw.trim().toLowerCase();
  if (lower === "image/jpg") {
    return "image/jpeg";
  }
  return SUPPORTED_IMAGE_MIMES.has(lower) ? lower : null;
}

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Couldn't read picture data."));
      }
    };
    reader.onerror = () => reject(new Error("Couldn't read picture."));
    reader.readAsDataURL(blob);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Couldn't decode picture."));
    img.src = src;
  });
}

function splitDataUrl(dataUrl: string): { mimeType: string; dataBase64: string } {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) {
    throw new Error("Invalid picture encoding.");
  }
  const header = dataUrl.slice(0, commaIdx);
  const dataBase64 = dataUrl.slice(commaIdx + 1);
  const match = header.match(/^data:([^;]+);base64$/i);
  return {
    mimeType: match?.[1]?.toLowerCase() ?? "image/jpeg",
    dataBase64,
  };
}

function base64ByteLength(base64: string): number {
  const len = base64.length;
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((len * 3) / 4) - padding);
}

async function normalizeImageDataUrl(
  rawDataUrl: string,
  mimeType: string,
  byteSize: number,
  name: string,
): Promise<AttachedVibeImage> {
  const img = await loadHtmlImage(rawDataUrl);
  const longestSide = Math.max(img.naturalWidth, img.naturalHeight);
  const needsResize =
    longestSide > MAX_IMAGE_DIMENSION || byteSize > DOWNSCALE_THRESHOLD_BYTES;

  if (!needsResize) {
    const parsed = splitDataUrl(rawDataUrl);
    return {
      name,
      mimeType,
      dataBase64: parsed.dataBase64,
      previewUrl: rawDataUrl,
    };
  }

  const scale = longestSide > MAX_IMAGE_DIMENSION ? MAX_IMAGE_DIMENSION / longestSide : 1;
  const targetWidth = Math.max(1, Math.round(img.naturalWidth * scale));
  const targetHeight = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Couldn't resize picture.");
  }
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const outputDataUrl = canvas.toDataURL("image/jpeg", 0.85);
  const parsed = splitDataUrl(outputDataUrl);
  return {
    name,
    mimeType: parsed.mimeType,
    dataBase64: parsed.dataBase64,
    previewUrl: outputDataUrl,
  };
}

export async function prepareImageBlobForVibe(
  blob: Blob,
  name = "Pasted image",
): Promise<AttachedVibeImage> {
  const mimeType = normalizeImageMime(blob.type);
  if (!mimeType) {
    throw new Error("Unsupported picture format. Use PNG, JPEG, or WebP.");
  }
  if (blob.size === 0) {
    throw new Error("Attached picture is empty.");
  }
  if (blob.size > MAX_IMAGE_SOURCE_BYTES) {
    throw new Error("Picture is too large (max 15 MB).");
  }

  const rawDataUrl = await readDataUrl(blob);
  return normalizeImageDataUrl(rawDataUrl, mimeType, blob.size, name);
}

export async function prepareLoadedImageForVibe(
  loaded: LoadedVibeImage,
): Promise<AttachedVibeImage> {
  const mimeType = normalizeImageMime(loaded.mime_type);
  if (!mimeType) {
    throw new Error("Unsupported picture format. Use PNG, JPEG, or WebP.");
  }
  const dataUrl = `data:${mimeType};base64,${loaded.data_base64}`;
  const byteSize = base64ByteLength(loaded.data_base64);
  return normalizeImageDataUrl(dataUrl, mimeType, byteSize, loaded.name);
}
