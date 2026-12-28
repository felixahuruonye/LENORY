/** Image tools use the approved fal catalogue. Stability is retired; Ultra is disabled. */
import type { ToolContext, ToolResult } from "../types";
import { MAX_IMAGES_AT_ONCE } from "../../imageDefaults";
import {
  getService, runImageService, saveImage, loadOwnImage, imageGate,
  chargeImages, releaseImageTrial, type ImgInput, type ImgOut,
} from "../../imageStudio";

const fail = (tool: string, msg: string, error = "FAILED"): ToolResult => ({ tool, success: false, summary: msg, error });
const lane = (ctx: ToolContext) => ctx.lane || "fast";

async function source(ctx: ToolContext, ref?: string): Promise<{ buffer: Buffer; mime: string; id: string } | null> {
  const value = String(ref || "last").trim();
  if (!value || value === "last") return loadOwnImage(ctx.userId, { last: true });
  return loadOwnImage(ctx.userId, /^https?:/.test(value) ? { url: value } : { imageId: value });
}

async function make(id: string, input: ImgInput): Promise<ImgOut> {
  const service = getService(id);
  if (!service) throw new Error(`Image service ${id} is not available in V1.`);
  return runImageService(service, input);
}

export async function toolGenerateImage(ctx: ToolContext, args: { prompt: string; count?: number; aspect_ratio?: string; quality?: string }): Promise<ToolResult> {
  const prompt = String(args?.prompt || "").trim();
  if (prompt.length < 3) return fail("generate_image", "I need a description of the picture to make.", "EMPTY");
  const selectedLane = lane(ctx);
  if (selectedLane === "ultra") return fail("generate_image", "LENORY Ultra is disabled in V1.", "MODE_DISABLED");
  const freeMode = selectedLane === "fast";
  const maxCount = MAX_IMAGES_AT_ONCE[freeMode ? "free" : "paid"];
  const count = Math.max(1, Math.min(Number(args?.count) || 1, maxCount, freeMode ? 1 : 4));
  const quality = String(args?.quality || "balanced").toLowerCase();
  const order = freeMode
    ? ["flux_2_flash"]
    : quality === "best"
      ? ["nano_banana_pro", "nano_banana_2", "flux_ultra", "flux_standard"]
      : quality === "fast"
        ? ["flux_2_flash", "flux_standard", "nano_banana_2"]
        : ["nano_banana_2", "flux_standard", "flux_2_flash"];

  let chosen = "";
  let unit = 0;
  let admin = false;
  let gate: Awaited<ReturnType<typeof imageGate>> | null = null;
  let lastGateMessage = "";
  for (const id of order) {
    const service = getService(id);
    if (!service) continue;
    const result = await imageGate(ctx.userId, service, count);
    if (result.ok) {
      chosen = id; unit = result.unit; admin = result.admin; gate = result; break;
    }
    lastGateMessage = result.message;
  }
  if (!chosen || !gate || !gate.ok) return fail("generate_image", lastGateMessage || "Image generation is not available right now.", "GATE");

  const chosenService = getService(chosen)!;
  ctx.onStatus?.("generating_image", `${count} image${count > 1 ? "s" : ""} - ${chosenService.label}`);
  const results = await Promise.allSettled(Array.from({ length: count }, async () => {
    const out = await make(chosen, { prompt, aspectRatio: args?.aspect_ratio });
    return saveImage(ctx.userId, out, { prompt, provider: `fal:${chosen}` });
  }));
  const ok = results.filter((result): result is PromiseFulfilledResult<{ id: string; url: string }> => result.status === "fulfilled").map((result) => result.value);
  const firstError = (results.find((result) => result.status === "rejected") as PromiseRejectedResult | undefined)?.reason?.message;
  if (!ok.length) {
    if (gate.trial) await releaseImageTrial(ctx.userId, gate);
    return fail("generate_image", `No image was made. ${firstError || "The provider returned no usable result."}`, "PROVIDER");
  }
  if (!admin && unit > 0) await chargeImages(ctx.userId, unit, ok.length, chosen);
  return {
    tool: "generate_image",
    success: true,
    images: ok.map((item, index) => ({ url: item.url, id: item.id, title: `${prompt.slice(0, 60)}${ok.length > 1 ? ` (${index + 1})` : ""}` })),
    summary: `Made ${ok.length} of ${count} image(s) with ${chosenService.label}. The result is shown in chat and saved to your image history. ${gate.trial ? "Used one Free trial." : `Charged ${admin ? 0 : unit * ok.length} credits.`}${ok.length < count ? ` ${count - ok.length} image(s) failed.` : ""}`,
    data: { ids: ok.map((item) => item.id), trial: !!gate.trial },
  };
}

export async function toolEditImage(ctx: ToolContext, args: { operation: string; source?: string; prompt?: string; search_prompt?: string; select_prompt?: string; background_prompt?: string; left?: number; right?: number; up?: number; down?: number }): Promise<ToolResult> {
  const selectedLane = lane(ctx);
  if (selectedLane === "ultra") return fail("edit_image", "LENORY Ultra is disabled in V1.", "MODE_DISABLED");
  const img = await source(ctx, args?.source);
  if (!img) return fail("edit_image", "I could not find that picture in your image history. Generate one first, or say which one to edit.", "NO_SOURCE");
  if (!args?.prompt && !args?.search_prompt && !args?.background_prompt) return fail("edit_image", "Tell me what to change in the picture.", "EMPTY");

  const operation = String(args?.operation || "edit");
  const id = selectedLane === "fast" ? "flux_2_flash_edit" : ({
    remove_background: "flux_remove_bg",
    inpaint: "flux_inpaint",
    search_replace: "flux_edit",
    search_recolor: "flux_edit",
    replace_background: "flux_edit",
    outpaint: "flux_edit",
    edit: "flux_edit",
  } as Record<string, string>)[operation] || "flux_edit";
  const service = getService(id);
  if (!service) return fail("edit_image", "That image-editing operation is not enabled in V1.", "UNAVAILABLE");
  const gate = await imageGate(ctx.userId, service, 1);
  if (!gate.ok) return fail("edit_image", gate.message, "GATE");

  ctx.onStatus?.("generating_image", `Editing image - ${service.label}`);
  try {
    const out = await runImageService(service, {
      prompt: args.prompt || args.background_prompt || args.search_prompt,
      image: { buffer: img.buffer, mime: img.mime },
      params: {
        search_prompt: args.search_prompt,
        select_prompt: args.select_prompt,
        background_prompt: args.background_prompt || args.prompt,
        left: args.left, right: args.right, up: args.up, down: args.down,
      },
    });
    const saved = await saveImage(ctx.userId, out, { prompt: `Edit: ${args.prompt || args.background_prompt || operation}`, provider: `fal:${id}` });
    if (!gate.admin && gate.unit > 0) await chargeImages(ctx.userId, gate.unit, 1, id);
    return {
      tool: "edit_image", success: true,
      images: [{ url: saved.url, id: saved.id, title: `Edited: ${service.label}` }],
      summary: `Edited the picture with ${service.label}. The original is unchanged. ${gate.trial ? "Used one Free editing trial." : `Charged ${gate.admin ? 0 : gate.unit} credits.`}`,
    };
  } catch (error: any) {
    if (gate.trial) await releaseImageTrial(ctx.userId, gate);
    return fail("edit_image", `The edit failed: ${error?.message || "provider error"}`, "PROVIDER");
  }
}

export async function toolUpscaleImage(ctx: ToolContext, args: { mode?: string; source?: string; prompt?: string }): Promise<ToolResult> {
  if (lane(ctx) !== "vision") return fail("upscale_image", "Upscaling requires LENORY Paid Mode and credits.", "PAID_MODE_REQUIRED");
  const service = getService("flux_upscale")!;
  const img = await source(ctx, args?.source);
  if (!img) return fail("upscale_image", "I could not find that picture in your image history.", "NO_SOURCE");
  const gate = await imageGate(ctx.userId, service, 1);
  if (!gate.ok) return fail("upscale_image", gate.message, "GATE");
  ctx.onStatus?.("generating_image", `Upscaling - ${service.label}`);
  try {
    const out = await runImageService(service, { prompt: args.prompt, image: { buffer: img.buffer, mime: img.mime } });
    const saved = await saveImage(ctx.userId, out, { prompt: service.label, provider: `fal:${service.id}` });
    if (!gate.admin && gate.unit > 0) await chargeImages(ctx.userId, gate.unit, 1, service.id);
    return { tool: "upscale_image", success: true, images: [{ url: saved.url, id: saved.id, title: service.label }], summary: `${service.label} completed. Charged ${gate.admin ? 0 : gate.unit} credits.` };
  } catch (error: any) {
    return fail("upscale_image", `Upscaling failed: ${error?.message || "provider error"}`, "PROVIDER");
  }
}

export async function toolControlImage(ctx: ToolContext, args: { mode: string; source?: string; style_source?: string; prompt?: string; strength?: number }): Promise<ToolResult> {
  if (lane(ctx) !== "vision") return fail("control_image", "Image control tools require LENORY Paid Mode and credits.", "PAID_MODE_REQUIRED");
  const id = args.mode === "sketch" ? "flux_canny" : args.mode === "structure" ? "flux_depth" : "flux_edit";
  const service = getService(id)!;
  const img = await source(ctx, args?.source);
  if (!img) return fail("control_image", "I could not find that picture in your image history.", "NO_SOURCE");
  const gate = await imageGate(ctx.userId, service, 1);
  if (!gate.ok) return fail("control_image", gate.message, "GATE");
  ctx.onStatus?.("generating_image", service.label);
  try {
    const out = await runImageService(service, {
      prompt: args.prompt,
      image: { buffer: img.buffer, mime: img.mime },
      params: { control_strength: args.strength },
    });
    const saved = await saveImage(ctx.userId, out, { prompt: `${service.label}: ${args.prompt || ""}`, provider: `fal:${id}` });
    if (!gate.admin && gate.unit > 0) await chargeImages(ctx.userId, gate.unit, 1, id);
    return { tool: "control_image", success: true, images: [{ url: saved.url, id: saved.id, title: service.label }], summary: `${service.label} completed. Charged ${gate.admin ? 0 : gate.unit} credits.` };
  } catch (error: any) {
    return fail("control_image", `${service.label} failed: ${error?.message || "provider error"}`, "PROVIDER");
  }
}

export async function toolImageTo3D(_ctx: ToolContext, _args: { source?: string }): Promise<ToolResult> {
  return fail("image_to_3d", "Image-to-3D is not included in LENORY V1. It will be reviewed for a later release.", "UNAVAILABLE");
}
