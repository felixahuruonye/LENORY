/** LENORY V1 image catalogue. Provider costs are admin-only estimates. */
export type ImageKind = "generate" | "upscale" | "edit" | "control" | "3d";
export interface ImageService {
  id: string;
  label: string;
  kind: ImageKind;
  provider: "fal" | "svg";
  path?: string;
  model?: string;
  async?: boolean;
  providerUsd: number;
  credits: number;
  proOnly?: boolean;
  premiumOnly?: boolean;
  help: string;
}

/**
 * fal list prices at standard 1K output size, checked 27 Dec 2026.
 * Customer credit prices are configurable only from Admin > Credit Usage.
 * No provider price or margin is returned by student-facing endpoints.
 */
export const IMAGE_SERVICES: ImageService[] = [
  { id: "flux_3_klein", label: "FLUX 3 Klein", kind: "generate", provider: "fal", model: "blackforestlabs/flux-3/klein/text-to-image", providerUsd: 0.009, credits: 1, help: "Fast, low-cost everyday image generation" },
  { id: "flux_3_klein_edit", label: "FLUX 3 Klein Edit", kind: "edit", provider: "fal", model: "blackforestlabs/flux-3/klein/edit-image", providerUsd: 0.009, credits: 1, help: "Fast image editing from reference images" },
  { id: "flux_3_image", label: "FLUX 3 Image", kind: "generate", provider: "fal", model: "blackforestlabs/flux-3/text-to-image", providerUsd: 0.048, credits: 3, help: "Higher-quality full FLUX image generation" },
  { id: "flux_3_image_edit", label: "FLUX 3 Image Edit", kind: "edit", provider: "fal", model: "blackforestlabs/flux-3/edit-image", providerUsd: 0.048, credits: 3, help: "Higher-quality instruction-based image editing" },
  { id: "nano_banana_2", label: "Nano Banana 2", kind: "generate", provider: "fal", model: "fal-ai/nano-banana-2", providerUsd: 0.08, credits: 4, help: "Paid high-quality generation and image understanding" },
  { id: "nano_banana_2_edit", label: "Nano Banana 2 Edit", kind: "edit", provider: "fal", model: "fal-ai/nano-banana-2/edit", providerUsd: 0.08, credits: 4, help: "Paid conversational image editing" },
  { id: "flux_upscale", label: "FLUX Upscale", kind: "upscale", provider: "fal", model: "fal-ai/aura-sr", providerUsd: 0.013, credits: 1, help: "Upscale an existing image" },
  { id: "flux_remove_bg", label: "Remove Background", kind: "edit", provider: "fal", model: "fal-ai/birefnet", providerUsd: 0.0015, credits: 1, help: "Remove an image background" },
  { id: "flux_inpaint", label: "FLUX Inpaint", kind: "edit", provider: "fal", model: "fal-ai/flux-pro/v1/fill", providerUsd: 0.048, credits: 3, help: "Replace a selected image region" },
  { id: "flux_canny", label: "FLUX Canny Control", kind: "control", provider: "fal", model: "fal-ai/flux-pro/v1/canny", providerUsd: 0.048, credits: 3, help: "Guide an image with an edge map" },
  { id: "flux_depth", label: "FLUX Depth Control", kind: "control", provider: "fal", model: "fal-ai/flux-pro/v1/depth", providerUsd: 0.048, credits: 3, help: "Guide an image with depth information" },
  { id: "svg_diagram", label: "SVG Diagram", kind: "generate", provider: "svg", model: "local", providerUsd: 0, credits: 0, help: "Free deterministic charts, graphs and diagrams" },
];
export const IMAGE_CAP_DEFAULTS = { image_cap_free: 3, image_cap_pro: 999999, image_cap_premium: 0 };
export const imageCostKey = (id: string) => `img_${id}`;
export const imageOnKey = (id: string) => `img_on_${id}`;
export function imageFeatureDefaults(): Record<string, number> {
  const d: Record<string, number> = { img_master: 1, ...IMAGE_CAP_DEFAULTS };
  for (const s of IMAGE_SERVICES) { d[imageCostKey(s.id)] = s.credits; d[imageOnKey(s.id)] = 1; }
  return d;
}
export const MAX_IMAGES_AT_ONCE = { free: 1, paid: 4, fast: 1, vision: 4, ultra: 0 } as const;
