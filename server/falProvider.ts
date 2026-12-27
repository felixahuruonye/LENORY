/** Server-side fal.ai adapter. No provider key or direct fal call reaches the client. */
import { fal } from "@fal-ai/client";
import type { ImgInput } from "./imageStudio";
import { uploadPrivateImage, createPrivateImageSignedUrl, removePrivateImage } from "./privateImageStorage";

export interface ImgOut { buffer: Buffer; mime: string }
type FalImage = { url?: string; content_type?: string };
type FalResult = { images?: FalImage[]; image?: FalImage; url?: string };

function configure() {
  const key = process.env.FAL_KEY || process.env.FAL_API_KEY;
  if (!key) throw new Error("Image generation is not configured.");
  fal.config({ credentials: key });
}

type UploadedInput = { url: string; path: string };

async function uploadInput(ownerId: string, image: NonNullable<ImgInput["image"]>): Promise<UploadedInput> {
  if (!ownerId) throw new Error("The image owner could not be verified.");
  const path = await uploadPrivateImage(ownerId, image.buffer, image.mime, "inputs");
  try {
    const url = await createPrivateImageSignedUrl(path, 5 * 60);
    return { url, path };
  } catch (error) {
    await removePrivateImage(path);
    throw error;
  }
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
  const utility = modelId === "fal-ai/birefnet" || modelId === "fal-ai/aura-sr";
  const payload: Record<string, unknown> = utility ? {} : {
    prompt: input.prompt || "An image",
    ...(input.seed !== undefined ? { seed: input.seed } : {}),
    ...(input.negativePrompt ? { negative_prompt: input.negativePrompt } : {}),
  };

  if (klein) {
    payload.image_size = falImageSize(input.aspectRatio);
    payload.num_images = 1;
    payload.enable_safety_checker = true;
    payload.enable_prompt_expansion = true;
    payload.output_format = "png";
  } else if (fullFlux) {
    payload.resolution = "1k";
    payload.aspect_ratio = input.aspectRatio || "auto";
    payload.num_images = 1;
    payload.enable_prompt_expansion = true;
    payload.safety_tolerance = 2;
    payload.output_format = "png";
  } else if (nano) {
    if (input.aspectRatio) payload.aspect_ratio = input.aspectRatio;
    payload.resolution = "1K";
    payload.output_format = "png";
  } else if (!utility && input.aspectRatio) {
    payload.aspect_ratio = input.aspectRatio;
  }

  const uploaded: UploadedInput[] = [];
  try {
    if (input.image) uploaded.push(await uploadInput(input.ownerId || "", input.image));
    if (input.styleImage) uploaded.push(await uploadInput(input.ownerId || "", input.styleImage));
    const referenceImages = uploaded.map((item) => item.url);
    if (referenceImages.length) {
      if (klein || fullFlux || nano) payload.image_urls = referenceImages;
      else payload.image_url = referenceImages[0];
    }
    if (input.mask) {
      const mask = await uploadInput(input.ownerId || "", input.mask);
      uploaded.push(mask);
      payload.mask_url = mask.url;
    }
    if (input.params) Object.assign(payload, input.params);

    const lifecycle = JSON.stringify({
      expiration_duration_seconds: 3600,
      initial_acl: { default: "forbid", rules: [] },
    });
    const result = await fal.subscribe(modelId, {
      input: payload,
      headers: {
        "X-Fal-Object-Lifecycle-Preference": lifecycle,
      },
    }) as { data: FalResult };
    return await fetchFalImage(firstImageUrl(result.data));

  } catch (error: any) {
    const message = String(error?.body?.detail || error?.message || error);
    if (/unauthorized|invalid.*(key|token)|authentication/i.test(message)) throw new Error("Image provider authentication is unavailable. Please try again later.");
    if (/quota|credit|payment/i.test(message)) throw new Error("Image generation is temporarily unavailable.");
    if (/content|safety|nsfw/i.test(message)) throw new Error("This image request could not be completed. Try changing the description.");
    throw new Error(`Image generation failed: ${message.slice(0, 220)}`);
  } finally {
    await Promise.all(uploaded.map((item) => removePrivateImage(item.path)));
  }
}
