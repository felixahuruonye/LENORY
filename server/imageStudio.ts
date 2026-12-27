/**
 * Image operations use the approved fal catalogue only. Stability integrations
 * have been retired from V1. Gemini/Nano Banana models are called through fal.
 */
import { randomUUID } from "crypto";
import { runFal } from "./falProvider";
import { uploadPrivateImage, createPrivateImageSignedUrl, downloadPrivateImage, removePrivateImage, toPrivateImageRef, parsePrivateImageRef, privateImagePathFromSignedUrl } from "./privateImageStorage";
import { storage } from "./storage";
import {
  getFeatureCost, getOrCreateCredits, reserveImageGeneration, settleImageGeneration,
  consumeFeatureTrial, claimTrialResetNotice, releaseFeatureTrial,
  type TrialFeature,
} from "./creditsStore";
import { IMAGE_SERVICES, imageCostKey, imageOnKey, type ImageService } from "./imageDefaults";

const ADMIN_EMAIL = "felixahuruonye@gmail.com";
export const getService = (id: string) => IMAGE_SERVICES.find((s) => s.id === id);

export interface ImgInput {
  ownerId?: string; prompt?: string; negativePrompt?: string; aspectRatio?: string; seed?: number;
  image?: { buffer: Buffer; mime: string }; mask?: { buffer: Buffer; mime: string }; styleImage?: { buffer: Buffer; mime: string };
  params?: Record<string, string | number | undefined>;
}
export interface ImgOut { buffer: Buffer; mime: string }

const ext = (m: string) => (m.includes("jpeg") ? "jpg" : m.includes("webp") ? "webp" : m.includes("gltf") || m.includes("glb") ? "glb" : "png");

const ASPECT_RATIOS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"];
export function normalizeAspect(ratio: string | undefined, _provider: "gemini" | "fal" | "svg"): string {
  const r = String(ratio || "1:1").replace(/\s+/g, "").replace(/[xX/]/, ":");
  if (ASPECT_RATIOS.includes(r)) return r;
  const [a, b] = r.split(":").map(Number);
  if (!a || !b) return "1:1";
  const want = a / b;
  return ASPECT_RATIOS
    .map((x) => ({ x, d: Math.abs(Number(x.split(":")[0]) / Number(x.split(":")[1]) - want) }))
    .sort((m, n) => m.d - n.d)[0].x;
}

export async function runImageService(svc: ImageService, input: ImgInput): Promise<ImgOut> {
  if (svc.provider !== "fal") {
    throw new Error("This image provider is disabled in LENORY V1. Select an approved fal model.");
  }
  if (!svc.model) throw new Error(`Image service ${svc.id} has no fal model configured.`);
  return runFal(svc.model, input);
}

// ---------------------------------------------------------------- private storage + history
export async function saveImage(userId: string, out: ImgOut, meta: { prompt: string; provider: string; topic?: string }): Promise<{ id: string; url: string }> {
  const path = await uploadPrivateImage(userId, out.buffer, out.mime, "generated");
  try {
    const row = await storage.createGeneratedImage({
      userId,
      prompt: meta.prompt.slice(0, 500),
      imageUrl: toPrivateImageRef(path),
      relatedTopic: meta.topic,
      provider: meta.provider,
    } as any);
    const url = await createPrivateImageSignedUrl(path);
    return { id: (row as any).id, url };
  } catch (error) {
    await removePrivateImage(path);
    throw error;
  }
}

export async function loadOwnImage(userId: string, ref: { imageId?: string; url?: string; last?: boolean }): Promise<{ buffer: Buffer; mime: string; id: string } | null> {
  const rows: any[] = await storage.getGeneratedImagesByUser(userId);
  if (!rows.length) return null;
  const sorted = rows.slice().sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  const requestedPath = privateImagePathFromSignedUrl(ref.url);
  const row = ref.imageId
    ? sorted.find((r) => r.id === ref.imageId)
    : ref.url
      ? sorted.find((r) => r.imageUrl === ref.url || (requestedPath && r.storagePath === requestedPath))
      : ref.last ? sorted[0] : null;
  if (!row?.imageUrl) return null;
  const privatePath = row.storagePath || parsePrivateImageRef(row.imageUrl);
  if (privatePath) {
    const stored = await downloadPrivateImage(privatePath);
    return stored ? { ...stored, id: row.id } : null;
  }
  const response = await fetch(row.imageUrl, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) return null;
  return { buffer: Buffer.from(await response.arrayBuffer()), mime: response.headers.get("content-type") || "image/png", id: row.id };
}

// ---------------------------------------------------------------- admin switches, trials and wallet charging
export async function serviceEnabled(id: string): Promise<boolean> {
  const [master, one] = await Promise.all([getFeatureCost("img_master"), getFeatureCost(imageOnKey(id))]);
  return master > 0 && one > 0;
}

export async function monthlyCap(plan: string): Promise<number> {
  return getFeatureCost(plan === "pro" || plan === "premium" ? "image_cap_pro" : "image_cap_free");
}

export interface ImageGateSuccess {
  ok: true;
  unit: number;
  admin: boolean;
  trial?: boolean;
  trialFeature?: TrialFeature;
  trialResetsAt?: string | null;
}
export interface ImageGateFailure {
  ok: false;
  message: string;
  trialResetsAt?: string | null;
}
export async function imageGate(userId: string, svc: ImageService, count: number): Promise<ImageGateSuccess | ImageGateFailure> {
  const user: any = await storage.getUser(userId);
  const admin = user?.email === ADMIN_EMAIL;
  const storedPlan = user?.subscriptionTier === "premium" ? "pro" : String(user?.subscriptionTier || "free");
  const expiry = user?.subscriptionExpiresAt ? new Date(user.subscriptionExpiresAt).getTime() : null;
  const activePro = storedPlan === "pro" && (expiry === null || (Number.isFinite(expiry) && expiry > Date.now()));
  const plan = admin || activePro ? "pro" : "free";

  if (!(await serviceEnabled(svc.id))) return { ok: false, message: "Image generation is unavailable right now. Please try again later." };
  if (svc.proOnly && !activePro && !admin) return { ok: false, message: `${svc.label} is a Pro-only image model.` };
  const unit = await getFeatureCost(imageCostKey(svc.id));
  if (admin) return { ok: true, unit, admin: true };

  // Low-cost FLUX 3 Klein trials are separate from the tighter full-FLUX trial window.
  const trialFeature: TrialFeature | null = svc.id === "flux_3_klein"
    ? "image_generation"
    : svc.id === "flux_3_klein_edit"
      ? "image_edit"
      : svc.id === "flux_3_image"
        ? "image_full_generation"
        : null;
  if (!activePro && trialFeature && count === 1) {
    const trial = await consumeFeatureTrial(userId, trialFeature);
    if (trial.allowed) return { ok: true, unit: 0, admin: false, trial: true, trialFeature, trialResetsAt: trial.resetsAt };
    if (trial.resetsAt && await claimTrialResetNotice(userId, trialFeature, trial.resetsAt)) {
      const label = trialFeature === "image_edit" ? "image editing" : "image generation";
      await storage.createNotification({
        userId,
        type: "system",
        title: "Your free image trials are used",
        message: `Your free ${label} allowance resets on ${new Date(trial.resetsAt).toLocaleDateString("en-NG")}. You can buy credits to continue before then.`,
        icon: "image",
        actionUrl: "/pricing",
      } as any).catch(() => {});
    }
    const balance = await getOrCreateCredits(userId, plan);
    if (balance.balance < unit * count) {
      return { ok: false, message: `Your free image trial is used for now. You can try again after ${trial.resetsAt ? new Date(trial.resetsAt).toLocaleDateString("en-NG") : "the trial resets"}.`, trialResetsAt: trial.resetsAt };
    }
  }

  const balance = await getOrCreateCredits(userId, plan);
  if (balance.balance < unit * count) {
    return { ok: false, message: "You do not have enough credits for this image task. Top up your credits to continue." };
  }
  return { ok: true, unit, admin: false };
}

export async function releaseImageTrial(userId: string, gate: ImageGateSuccess): Promise<void> {
  if (gate.trial && gate.trialFeature && gate.trialResetsAt) {
    await releaseFeatureTrial(userId, gate.trialFeature, gate.trialResetsAt);
  }
}

export async function reserveImageBilling(
  userId: string, svc: ImageService, gate: ImageGateSuccess, count: number,
): Promise<string | null> {
  if (gate.admin || gate.trial || gate.unit <= 0) return null;
  const requestId = randomUUID();
  await reserveImageGeneration({
    requestId, userId, serviceId: svc.id, modelId: svc.model || svc.id,
    count, unitCredits: gate.unit, providerUsdEstimate: svc.providerUsd * count,
  });
  return requestId;
}

export async function settleImageBilling(
  requestId: string | null, successfulCount: number, failureReason?: string,
): Promise<void> {
  if (!requestId) return;
  await settleImageGeneration(requestId, successfulCount, failureReason);
}

export async function falKeyPresent(): Promise<boolean> {
  return !!(process.env.FAL_KEY || process.env.FAL_API_KEY);
}

export async function imageSelfTest() {
  const fal = await falKeyPresent();
  return {
    falKeyPresent: fal,
    falConfigured: fal,
    services: IMAGE_SERVICES.filter((service) => service.provider === "fal").map((service) => ({ id: service.id, label: service.label, model: service.model })),
  };
}
