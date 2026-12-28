/**
 * Image service catalogue defaults (pure data, no imports).
 * credits = what LENORY charges the student; providerUsd = what the provider charges us.
 * Stability: 1 provider credit = $0.01 (docs.stability.ai/pricing). Google prices from ai.google.dev.
 * Every number here is only a DEFAULT: admins change them in Admin > Credit Usage > Image controls.
 */
export type ImageKind = "generate" | "upscale" | "edit" | "control" | "3d";
export interface ImageService {
  id: string;
  label: string;
  kind: ImageKind;
  provider: "stability" | "gemini" | "fal" | "svg";
  path?: string;
  model?: string;
  async?: boolean;
  providerUsd: number;
  credits: number;
  proOnly?: boolean;
  premiumOnly?: boolean; // legacy field accepted during migration; no new catalogue entry uses it
  help: string;
}

/**
 * Public provider list prices reviewed 27 Dec 2026.
 * Credits are customer prices (1 credit = ₦100); providerUsd is the direct
 * provider cost estimate per standard output. Admin can tune the credit price.
 */
export const IMAGE_SERVICES: ImageService[] = [
  { id: "flux_2_flash", label: "FLUX 2 Flash", kind: "generate", provider: "fal", model: "fal-ai/flux-2/flash", providerUsd: 0.005, credits: 1, help: "Low-cost everyday image generation" },
  { id: "flux_2_flash_edit", label: "FLUX 2 Flash Edit", kind: "edit", provider: "fal", model: "fal-ai/flux-2/flash/edit", providerUsd: 0.01, credits: 1, help: "Low-cost instruction-based image editing" },
  { id: "flux_standard", label: "FLUX 3", kind: "generate", provider: "fal", model: "fal-ai/flux-pro/v1.1", providerUsd: 0.048, credits: 3, help: "High-quality people, scenes and product images" },
  { id: "flux_ultra", label: "FLUX 3 Ultra", kind: "generate", provider: "fal", model: "fal-ai/flux-pro/v1.1-ultra", providerUsd: 0.06, credits: 4, proOnly: true, help: "Higher-detail image generation" },
  { id: "flux_edit", label: "FLUX Kontext", kind: "edit", provider: "fal", model: "fal-ai/flux-pro/kontext", providerUsd: 0.048, credits: 3, help: "Edit an image using a text instruction" },
  { id: "flux_upscale", label: "FLUX Upscale", kind: "upscale", provider: "fal", model: "fal-ai/aura-sr", providerUsd: 0.013, credits: 1, help: "Upscale an existing image" },
  { id: "flux_remove_bg", label: "Remove Background", kind: "edit", provider: "fal", model: "fal-ai/birefnet", providerUsd: 0.0015, credits: 1, help: "Remove an image background" },
  { id: "flux_inpaint", label: "FLUX Inpaint", kind: "edit", provider: "fal", model: "fal-ai/flux-pro/v1/fill", providerUsd: 0.048, credits: 3, help: "Replace a selected image region" },
  { id: "flux_canny", label: "FLUX Canny Control", kind: "control", provider: "fal", model: "fal-ai/flux-pro/v1/canny", providerUsd: 0.048, credits: 3, help: "Guide an image with an edge map" },
  { id: "flux_depth", label: "FLUX Depth Control", kind: "control", provider: "fal", model: "fal-ai/flux-pro/v1/depth", providerUsd: 0.048, credits: 3, help: "Guide an image with depth information" },
  { id: "nano_banana_2", label: "Nano Banana 2", kind: "generate", provider: "fal", model: "fal-ai/nano-banana-2", providerUsd: 0.08, credits: 4, help: "Gemini-powered generation and editing" },
  { id: "nano_banana_pro", label: "Nano Banana Pro", kind: "generate", provider: "fal", model: "fal-ai/nano-banana-pro", providerUsd: 0.15, credits: 8, proOnly: true, help: "Highest-quality image generation and editing" },
  { id: "svg_diagram", label: "SVG Diagram", kind: "generate", provider: "svg", model: "local", providerUsd: 0, credits: 0, help: "Free locally rendered charts, graphs and diagrams" },
];
export const IMAGE_CAP_DEFAULTS = { image_cap_free: 3, image_cap_pro: 999999, image_cap_premium: 0 };
export const imageCostKey = (id: string) => `img_${id}`;
export const imageOnKey = (id: string) => `img_on_${id}`;
/** Everything the credits store should know about by default. */
export function imageFeatureDefaults(): Record<string, number> {
  const d: Record<string, number> = { img_master: 1, ...IMAGE_CAP_DEFAULTS };
  for (const s of IMAGE_SERVICES) { d[imageCostKey(s.id)] = s.credits; d[imageOnKey(s.id)] = 1; }
  return d;
}
export const MAX_IMAGES_AT_ONCE = { free: 2, paid: 4, fast: 2, vision: 4, ultra: 0 } as const;
