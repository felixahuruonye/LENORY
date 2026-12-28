/** Image tools use the approved fal catalogue. Stability is retired; Ultra is disabled. */
import type { ToolContext, ToolResult } from "../types";
import {
  getService, runImageService, saveImage, loadOwnImage, imageGate, normalizeAspect,
  reserveImageBilling, settleImageBilling, releaseImageTrial, type ImgInput, type ImgOut,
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
  const count = Math.max(1, Math.min(Number(args?.count) || 1, freeMode ? 1 : 4));
  const quality = String(args?.quality || "balanced").toLowerCase();

  // One explicit model per request. No hidden provider/model retry or paid fallback.
  const chosen = freeMode
    ? "flux_3_klein"
    : quality === "best"
      ? "nano_banana_2"
      : quality === "standard"
        ? "flux_3_image"
        : "flux_3_klein";
  const service = getService(chosen);
  if (!service) return fail("generate_image", "Image generation is not available right now.", "UNAVAILABLE");
  const gate = await imageGate(ctx.userId, service, count);
  if (!gate.ok) return fail("generate_image", gate.message, "GATE");

  let reservationId: string | null = null;
  try { reservationId = await reserveImageBilling(ctx.userId, service, gate, count); }
  catch (error: any) {
    if (gate.trial) await releaseImageTrial(ctx.userId, gate);
    return fail("generate_image", error?.message || "Image billing could not be confirmed.", "BILLING");
  }
  ctx.onStatus?.("generating_image", count + " image" + (count > 1 ? "s" : ""));
  const results = await Promise.allSettled(Array.from({ length: count }, async () => {
    const out = await make(chosen, { prompt, aspectRatio: normalizeAspect(args?.aspect_ratio, "fal") });
    return saveImage(ctx.userId, out, { prompt, provider: "fal:" + chosen });
  }));
  const ok = results.filter((result): result is PromiseFulfilledResult<{ id: string; url: string }> => result.status === "fulfilled").map((result) => result.value);
  const firstError = (results.find((result) => result.status === "rejected") as PromiseRejectedResult | undefined)?.reason?.message;
  if (!ok.length) {
    if (reservationId) {
      try { await settleImageBilling(reservationId, 0, firstError || "No output was saved"); }
      catch (error) { console.error("[imageBilling] failed to refund image reservation:", error); }
    }
    if (gate.trial) await releaseImageTrial(ctx.userId, gate);
    return fail("generate_image", "No image was created. " + (firstError || "Please try again later."), "PROVIDER");
  }
  if (reservationId) {
    try { await settleImageBilling(reservationId, ok.length, firstError); }
    catch (error) { console.error("[imageBilling] image settlement requires admin review:", error); }
  }
  return {
    tool: "generate_image",
    success: true,
    images: ok.map((item, index) => ({ url: item.url, id: item.id, title: prompt.slice(0, 60) + (ok.length > 1 ? " (" + (index + 1) + ")" : "") })),
    summary: "Created " + ok.length + " image(s) and saved " + (ok.length > 1 ? "them" : "it") + " to your image history." + (ok.length < count ? " Some image requests could not be completed." : ""),
    data: { ids: ok.map((item) => item.id), trial: !!gate.trial },
  };
}

export async function toolEditImage(ctx: ToolContext, args: { operation: string; source?: string; prompt?: string; search_prompt?: string; select_prompt?: string; background_prompt?: string; left?: number; right?: number; up?: number; down?: number; aspect_ratio?: string; quality?: string }): Promise<ToolResult> {
  const selectedLane = lane(ctx);
  if (selectedLane === "ultra") return fail("edit_image", "LENORY Ultra is disabled in V1.", "MODE_DISABLED");
  const img = await source(ctx, args?.source);
  if (!img) return fail("edit_image", "I could not find that picture in your image history. Generate one first, or say which one to edit.", "NO_SOURCE");

  const operation = String(args?.operation || "edit").toLowerCase();
  const id = operation === "remove_background"
    ? "flux_remove_bg"
    : selectedLane === "fast"
      ? "flux_3_klein_edit"
      : operation === "edit" && args.quality === "standard"
        ? "flux_3_image_edit"
        : "nano_banana_2_edit";
  const service = getService(id);
  if (!service) return fail("edit_image", "That image-editing operation is not enabled in V1.", "UNAVAILABLE");

  let editPrompt = String(args.prompt || "").trim();
  if (operation === "search_replace") {
    if (!args.search_prompt || !args.select_prompt) return fail("edit_image", "Tell me what to replace and what should replace it.", "EMPTY");
    editPrompt = [editPrompt, `Find "${args.search_prompt}" and replace it with "${args.select_prompt}".`].filter(Boolean).join(" ");
  } else if (operation === "search_recolor") {
    if (!args.search_prompt || !args.select_prompt) return fail("edit_image", "Tell me which object to recolor and the new color.", "EMPTY");
    editPrompt = [editPrompt, `Change only "${args.search_prompt}" to ${args.select_prompt}.`].filter(Boolean).join(" ");
  } else if (operation === "replace_background") {
    const background = args.background_prompt || args.prompt;
    if (!background) return fail("edit_image", "Describe the new background.", "EMPTY");
    editPrompt = `Replace the background with: ${background}. Preserve the main subject.`;
  } else if (operation === "outpaint") {
    const directions = [
      args.left ? `left by ${Math.max(0, Math.min(2000, args.left))} pixels` : "",
      args.right ? `right by ${Math.max(0, Math.min(2000, args.right))} pixels` : "",
      args.up ? `up by ${Math.max(0, Math.min(2000, args.up))} pixels` : "",
      args.down ? `down by ${Math.max(0, Math.min(2000, args.down))} pixels` : "",
    ].filter(Boolean);
    editPrompt = [editPrompt, directions.length ? `Extend the canvas ${directions.join(", ")}. Continue the scene naturally and preserve the original subject.` : "Expand the canvas naturally around the original image, preserving the subject."].filter(Boolean).join(" ");
  } else if (operation === "inpaint" || operation === "erase") {
    const target = args.search_prompt || args.prompt;
    if (!target) return fail("edit_image", "Describe the area to change or remove.", "EMPTY");
    editPrompt = `Edit only this area: ${target}. Keep the rest of the image unchanged.`;
  } else if (operation === "remove_background") {
    editPrompt = "Remove the background and keep the main subject cleanly isolated.";
  } else if (!editPrompt) {
    return fail("edit_image", "Tell me what to change in the picture.", "EMPTY");
  }

  const gate = await imageGate(ctx.userId, service, 1);
  if (!gate.ok) return fail("edit_image", gate.message, "GATE");
  let reservationId: string | null = null;
  try { reservationId = await reserveImageBilling(ctx.userId, service, gate, 1); }
  catch (error: any) {
    if (gate.trial) await releaseImageTrial(ctx.userId, gate);
    return fail("edit_image", error?.message || "Image billing could not be confirmed.", "BILLING");
  }

  ctx.onStatus?.("generating_image", "Editing image");
  try {
    const out = await runImageService(service, {
      prompt: editPrompt,
      image: { buffer: img.buffer, mime: img.mime },
      aspectRatio: args.aspect_ratio ? normalizeAspect(args.aspect_ratio, "fal") : undefined,
    });
    const saved = await saveImage(ctx.userId, out, { prompt: `Edit: ${editPrompt || operation}`, provider: `fal:${id}` });
    if (reservationId) {
      try { await settleImageBilling(reservationId, 1); }
      catch (error) { console.error("[imageBilling] image settlement requires admin review:", error); }
    }
    return { tool: "edit_image", success: true, images: [{ url: saved.url, id: saved.id, title: `Edited: ${service.label}` }], summary: "The picture was edited successfully. The original is unchanged." };
  } catch (error: any) {
    if (reservationId) {
      try { await settleImageBilling(reservationId, 0, error?.message); }
      catch (settleError) { console.error("[imageBilling] failed to refund image reservation:", settleError); }
    }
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
  let reservationId: string | null = null;
  try { reservationId = await reserveImageBilling(ctx.userId, service, gate, 1); }
  catch (error: any) { return fail("upscale_image", error?.message || "Image billing could not be confirmed.", "BILLING"); }
  ctx.onStatus?.("generating_image", "Upscaling");
  try {
    const out = await runImageService(service, { prompt: args.prompt, image: { buffer: img.buffer, mime: img.mime }, params: { scale: args.mode === "4x" ? 4 : 2 } });
    const saved = await saveImage(ctx.userId, out, { prompt: service.label, provider: `fal:${service.id}` });
    if (reservationId) {
      try { await settleImageBilling(reservationId, 1); }
      catch (error) { console.error("[imageBilling] image settlement requires admin review:", error); }
    }
    return { tool: "upscale_image", success: true, images: [{ url: saved.url, id: saved.id, title: service.label }], summary: "The image operation completed successfully." };
  } catch (error: any) {
    if (reservationId) {
      try { await settleImageBilling(reservationId, 0, error?.message); }
      catch (settleError) { console.error("[imageBilling] failed to refund image reservation:", settleError); }
    }
    return fail("upscale_image", `Upscaling failed: ${error?.message || "provider error"}`, "PROVIDER");
  }
}

export async function toolControlImage(_ctx: ToolContext, _args: { mode: string; source?: string; style_source?: string; prompt?: string; strength?: number }): Promise<ToolResult> {
  return fail("control_image", "Canny and depth control are not enabled in LENORY V1. Use image generation or natural-language image editing instead.", "UNAVAILABLE");
}

export async function toolImageTo3D(_ctx: ToolContext, _args: { source?: string }): Promise<ToolResult> {
  return fail("image_to_3d", "Image-to-3D is not included in LENORY V1. It will be reviewed for a later release.", "UNAVAILABLE");
}
