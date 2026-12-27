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
  // Reference images are private by default and expire after inference has completed.
  return fal.storage.upload(file, {
    lifecycle: {
      expirationDurationSeconds: 3600,
      initialAcl: { default: "forbid", rules: [] },
    },
  });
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
  if (!response.ok) throw new Error("Could not access the private image result.");
  const body = await response.json() as { token?: string; expires_at?: string };
  if (!body.token) throw new Error("The image provider returned no private-file token.");
  const expiry = body.expires_at ? new Date(body.expires_at).getTime() : Date.now() + 20 * 60_000;
  cachedCdnToken = { value: body.token, expiresAt: Math.min(expiry, Date.now() + 25 * 60_000) };
  return body.token;
}

async function deleteFalInput(url: string): Promise<void> {
  const key = process.env.FAL_KEY || process.env.FAL_API_KEY;
  if (!key) return;
  try {
    await fetch("https://rest.fal.ai/storage/files/delete", {
      method: "POST",
      headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ file_url: url }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    console.warn("[fal] private input cleanup failed:", error);
  }
}

async function fetchFalImage(url: string): Promise<ImgOut> {
  const token = await getFalCdnToken();
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`Could not download the generated image (HTTP ${response.status}).`);
  const mime = response.headers.get("content-type") || "image/png";
  if (!/^image\/(png|jpeg|webp)$/i.test(mime.split(";")[0])) throw new Error("fal.ai returned an unsupported image format.");
  return { buffer: Buffer.from(await response.arrayBuffer()), mime };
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

export async function runFal(modelId: string, input: ImgInput): Promise<ImgOut> {
  configure();
  const klein = modelId.startsWith("blackforestlabs/flux-3/klein/");
  const fullFlux = modelId.startsWith("blackforestlabs/flux-3/");
  const nano = modelId.startsWith("fal-ai/nano-banana-2");
  const payload: Record<string, unknown> = {
    prompt: input.prompt || "An image",
    ...(input.seed !== undefined ? { seed: input.seed } : {}),
    ...(input.negativePrompt ? { negative_prompt: input.negativePrompt } : {}),
  };

  if (klein || fullFlux) {
    payload.image_size = falImageSize(input.aspectRatio);
    payload.num_images = 1;
    payload.enable_safety_checker = true;
  } else if (nano) {
    if (input.aspectRatio) payload.aspect_ratio = input.aspectRatio;
    payload.resolution = "1K";
  } else if (input.aspectRatio) {
    payload.aspect_ratio = input.aspectRatio;
  }

  const referenceImages: string[] = [];
  let maskUrl: string | null = null;
  try {
    if (input.image) referenceImages.push(await uploadInput(input.image));
    if (input.styleImage) referenceImages.push(await uploadInput(input.styleImage));
    if (referenceImages.length) {
      if (klein || fullFlux || nano) payload.image_urls = referenceImages;
      else payload.image_url = referenceImages[0];
    }
    if (input.mask) {
      maskUrl = await uploadInput(input.mask);
      payload.mask_url = maskUrl;
    }
    if (input.params) Object.assign(payload, input.params);

    const lifecycle = JSON.stringify({
      expiration_duration_seconds: 3600,
      initial_acl: { default: "forbid", rules: [] },
    });
    const result = await fal.subscribe(modelId, {
      input: payload,
      headers: { "X-Fal-Object-Lifecycle-Preference": lifecycle },
    }) as { data: FalResult };
    return await fetchFalImage(firstImageUrl(result.data));
  } catch (error: any) {
    const message = String(error?.body?.detail || error?.message || error);
    if (/unauthorized|invalid.*(key|token)|authentication/i.test(message)) throw new Error("Image provider authentication is unavailable. Please try again later.");
    if (/quota|credit|payment/i.test(message)) throw new Error("Image generation is temporarily unavailable.");
    if (/content|safety|nsfw/i.test(message)) throw new Error("This image request could not be completed. Try changing the description.");
    throw new Error(`Image generation failed: ${message.slice(0, 220)}`);
  } finally {
    await Promise.all([...referenceImages, ...(maskUrl ? [maskUrl] : [])].map(deleteFalInput));
  }
}
