/**
 * Legacy image/vision fallback adapters are intentionally disabled in LENORY V1.
 * All image generation/editing must go through the approved fal catalogue and
 * its wallet/trial gate. OpenRouter vision is disabled with Ultra.
 */
export type ImageProviderResult = {
  dataUrl: string;
  provider: "nexaapi" | "pollinations";
};

export async function generateWithNexaAPI(_prompt: string, _imageBase64?: string): Promise<ImageProviderResult> {
  throw new Error("NexaAPI image fallback is retired in LENORY V1. Use an approved fal image service.");
}

export async function generateWithPollinations(_prompt: string): Promise<ImageProviderResult> {
  throw new Error("Pollinations image fallback is retired in LENORY V1. Use an approved fal image service.");
}

export async function analyzeFilesWithOpenRouterVision(
  _files: { base64: string; mimeType: string; fileName?: string }[],
  _instruction: string
): Promise<string> {
  throw new Error("OpenRouter vision is disabled in LENORY V1. Use an approved Free or Paid mode route.");
}
