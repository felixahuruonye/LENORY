/** Server-side fal.ai adapter. No provider key or direct fal call reaches the client. */
import { fal } from "@fal-ai/client";
import { randomUUID } from "node:crypto";
import type { ImgInput } from "./imageStudio";

export interface ImgOut { buffer: Buffer; mime: string }
type FalImage = { url?: string; content_type?: string };
type FalResult = { images?: FalImage[]; image?: FalImage; url?: string };

function configure() {
  const key = process.env.FAL_KEY || process.env.FAL_API_KEY;
  if (!key) throw new Error("Image generation is not configured.");
  fal.config({ credentials: key });
}

async function uploadInput(image: NonNullable<ImgInput["image"]>): Promise<string> {
  const ext = image.mime.includes("jpeg") ? "jpg" : image.mime.includes("webp") ? "webp" : "png";
  const file = new File([new Uint8Array(image.buffer)], `lenory-input-${randomUUID()}.${ext}`, { type: image.mime });
  return fal.storage.upload(file, { lifecycle: { initialAcl: { default: "forbid", rules: [] } } });
}

let cachedCdnToken: { value: string; expiresAt: number } | null = null;
async function getFalCdnToken(): Promise<string> {
  if (cachedCdnToken && cachedCdnToken.expiresAt > Date.now() + 60_000) return cachedCdnToken.value;
  const key = process.env.FAL_KEY || process.env.FAL_API_KEY;
  if (!key) throw new Error("Image generation is not configured.");
  const response = await fetch("https://rest.fal.ai/storage/auth/token?storage_type=fal-cdn-v3", {
    method: "POST",
    headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
    body: "{}",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 180);
    throw new Error(`fal CDN auth failed (HTTP ${response.status})${detail ? `: ${detail}` : ""}`);
  }
  const body = await response.json() as { token?: string; expires_at?: string };
  if (!body.token) throw new Error("The image provider returned no private-file token.");
  const expiry = body.expires_at ? new Date(body.expires_at).getTime() : Date.now() + 20 * 60_000;
  cachedCdnToken = { value: body.token, expiresAt: Math.min(expiry, Date.now() + 25 * 60_000) };
  return body.token;
}

/** No inference call: checks whether the configured key can mint private CDN tokens. */
export async function testFalStorageAccess(): Promise<{ ok: boolean; reason?: string }> {
  try {
    await getFalCdnToken();
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message.slice(0, 220) : "Unknown fal storage authentication error.",
    };
  }
}

async function deleteFalInput(url: string): Promise<void> {
  const key = process.env.FAL_KEY || process.env.FAL_API_KEY;
  if (!key) return;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || !(parsed.hostname === "fal.media" || parsed.hostname.endsWith(".fal.media"))) return;
    const response = await fetch("https://rest.fal.ai/storage/files/delete", {
      method: "POST",
      headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ file_url: url }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) console.warn("[fal] private input cleanup returned HTTP", response.status);
  } catch (error) {
    console.warn("[fal] private input cleanup failed:", error);
  }
}

async function fetchFalImage(url: string): Promise<ImgOut> {
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new Error("fal.ai returned an invalid image URL."); }
  const falCdn = parsed.protocol === "https:" && (parsed.hostname === "fal.media" || parsed.hostname.endsWith(".fal.media"));
  const googleStorage = parsed.protocol === "https:" && parsed.hostname === "storage.googleapis.com" && parsed.pathname.startsWith("/falserverless/");
  if (!falCdn && !googleStorage) throw new Error("fal.ai returned an image from an untrusted host.");
  const headers: Record<string, string> = {};
  if (falCdn) headers.Authorization = `Bearer ${await getFalCdnToken()}`;
  const response = await fetch(parsed.toString(), { headers, signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`Could not download the generated image (HTTP ${response.status}).`);
  const mime = (response.headers.get("content-type") || "image/png").split(";")[0].trim();
  if (!/^image\/(png|jpeg|webp)$/i.test(mime)) throw new Error("fal.ai returned an unsupported image format.");
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize > 25 * 1024 * 1024) throw new Error("The generated image is too large to store.");
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > 25 * 1024 * 1024) throw new Error("The generated image is empty or too large to store.");
  return { buffer, mime };
}

function firstImageUrl(data: FalResult): string {
  const image = data.images?.[0] || data.image;
  const url = image?.url || data.url;
  if (!url) throw new Error("fal.ai returned no image output.");
  return url;
}

function falImageSize(ratio?: string) {
  switch (ratio) {
    case "16:9": return "landscape_16_9";
    case "9:16": return "portrait_16_9";
    case "4:3": case "3:2": case "5:4": return "landscape_4_3";
    case "3:4": case "2:3": case "4:5": return "portrait_4_3";
    default: return "square_hd";
  }
}
const FULL_ASPECTS = new Set(["auto", "21:9", "2:1", "16:9", "3:2", "7:5", "4:3", "5:4", "1:1", "4:5", "3:4", "5:7", "2:3", "9:16", "1:2"]);
const NANO_ASPECTS = new Set(["auto", "21:9", "16:9", "3:2", "4:3", "5:4", "1:1", "4:5", "3:4", "2:3", "9:16", "4:1", "1:4", "8:1", "1:8"]);
const aspect = (value: string | undefined, editing: boolean, model: "full" | "nano") => {
  if (!value && editing) return "auto";
  const allowed = model === "full" ? FULL_ASPECTS : NANO_ASPECTS;
  return value && allowed.has(value) ? value : "1:1";
};

export async function runFal(modelId: string, input: ImgInput): Promise<ImgOut> {
  configure();
  const kleinT2I = modelId === "blackforestlabs/flux-3/klein/text-to-image";
  const kleinEdit = modelId === "blackforestlabs/flux-3/klein/edit-image";
  const fullFluxT2I = modelId === "blackforestlabs/flux-3/text-to-image";
  const fullFluxEdit = modelId === "blackforestlabs/flux-3/edit-image";
  const nanoT2I = modelId === "fal-ai/nano-banana-2";
  const nanoEdit = modelId === "fal-ai/nano-banana-2/edit";
  const removeBg = modelId === "fal-ai/birefnet";
  const upscale = modelId === "fal-ai/aura-sr";
  const fill = modelId === "fal-ai/flux-pro/v1/fill";
  const disabledControl = modelId === "fal-ai/flux-pro/v1/canny" || modelId === "fal-ai/flux-pro/v1/depth";

  if (disabledControl) throw new Error("Image control models are not enabled in LENORY V1.");
  if (![kleinT2I, kleinEdit, fullFluxT2I, fullFluxEdit, nanoT2I, nanoEdit, removeBg, upscale, fill].some(Boolean)) {
    throw new Error("This fal model is not in the approved LENORY V1 catalogue.");
  }

  const prompt = String(input.prompt || "").trim();
  const payload: Record<string, unknown> = {};
  const referenceImages: string[] = [];
  let maskUrl: string | null = null;

  try {
    if (input.image) referenceImages.push(await uploadInput(input.image));
    if (input.styleImage) referenceImages.push(await uploadInput(input.styleImage));

    if (kleinT2I || kleinEdit) {
      if (!prompt) throw new Error("An image prompt is required.");
      if (kleinEdit && !referenceImages.length) throw new Error("Image editing requires a reference image.");
      if (kleinT2I && referenceImages.length) throw new Error("Use the FLUX Klein edit model for reference-image editing.");
      Object.assign(payload, {
        prompt,
        ...(input.aspectRatio || kleinT2I ? { image_size: input.aspectRatio ? falImageSize(input.aspectRatio) : "square_hd" } : {}),
        num_images: 1, enable_safety_checker: true, enable_prompt_expansion: true, output_format: "png",
        ...(input.seed !== undefined ? { seed: input.seed } : {}),
        ...(kleinEdit ? { image_urls: referenceImages } : {}),
      });
    } else if (fullFluxT2I || fullFluxEdit) {
      if (!prompt) throw new Error("An image prompt is required.");
      if (fullFluxEdit && !referenceImages.length) throw new Error("Image editing requires a reference image.");
      if (fullFluxT2I && referenceImages.length) throw new Error("Use the FLUX image edit model for reference-image editing.");
      Object.assign(payload, {
        prompt, aspect_ratio: aspect(input.aspectRatio, fullFluxEdit, "full"), resolution: "1k",
        enable_prompt_expansion: true, safety_tolerance: 2, output_format: "png",
        ...(fullFluxEdit ? { image_urls: referenceImages } : {}),
      });
    } else if (nanoT2I || nanoEdit) {
      if (!prompt) throw new Error("An image prompt is required.");
      if (nanoEdit && !referenceImages.length) throw new Error("Image editing requires a reference image.");
      if (nanoT2I && referenceImages.length) throw new Error("Use the Nano Banana 2 edit model for reference-image editing.");
      Object.assign(payload, {
        prompt, aspect_ratio: aspect(input.aspectRatio, nanoEdit, "nano"), resolution: "1K",
        num_images: 1, safety_tolerance: "4", output_format: "png", limit_generations: true,
        ...(input.seed !== undefined ? { seed: input.seed } : {}),
        ...(nanoEdit ? { image_urls: referenceImages } : {}),
      });
    } else if (removeBg) {
      if (!input.image) throw new Error("Background removal requires an image.");
      payload.image_url = referenceImages[0];
    } else if (upscale) {
      if (!input.image) throw new Error("Upscaling requires an image.");
      payload.image_url = referenceImages[0];
      payload.upscale_factor = Number(input.params?.scale) === 4 ? 4 : 2;
      payload.output_format = "png";
    } else if (fill) {
      if (!prompt || !input.image || !input.mask) throw new Error("FLUX fill requires a prompt, source image and mask.");
      maskUrl = await uploadInput(input.mask);
      Object.assign(payload, { prompt, image_url: referenceImages[0], mask_url: maskUrl, output_format: "png" });
    }

    const lifecycle = JSON.stringify({ expiration_duration_seconds: 3600, initial_acl: { default: "forbid", rules: [] } });
    const result = await fal.subscribe(modelId, {
      input: payload,
      headers: {
        "X-Fal-Object-Lifecycle-Preference": lifecycle,
        "X-Fal-No-Retry": "1",
      },
    }) as { data: FalResult };
    return await fetchFalImage(firstImageUrl(result.data));
  } catch (error: any) {
    const message = String(error?.body?.detail || error?.message || error);
    if (/unauthorized|invalid.*(key|token)|authentication/i.test(message)) throw new Error("Image provider authentication is unavailable. Please try again later.");
    if (/quota|credit|payment|insufficient/i.test(message)) throw new Error("Image generation is temporarily unavailable.");
    if (/content|safety|nsfw/i.test(message)) throw new Error("This image request could not be completed. Try changing the description.");
    throw new Error(`Image generation failed: ${message.slice(0, 220)}`);
  } finally {
    await Promise.all([...referenceImages, ...(maskUrl ? [maskUrl] : [])].map(deleteFalInput));
  }
}
