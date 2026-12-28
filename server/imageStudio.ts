/**
 * Image operations use the approved fal catalogue only. Stability integrations
 * have been retired from V1. Gemini/Nano Banana models are called through fal.
 */
import { randomUUID } from "crypto";
import { runFal, testFalStorageAccess } from "./falProvider";
import { supabaseDb } from "./db";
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
  prompt?: string; negativePrompt?: string; aspectRatio?: string; seed?: number;
  image?: { buffer: Buffer; mime: string }; mask?: { buffer: Buffer; mime: string }; styleImage?: { buffer: Buffer; mime: string };
  params?: Record<string, string | number | undefined>;
}
export interface ImgOut { buffer: Buffer; mime: string }

const ext = (m: string) => (m.includes("jpeg") ? "jpg" : m.includes("webp") ? "webp" : "png");
const BUCKET = "generated-images";
const SIGNED_URL_TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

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
  if (svc.provider !== "fal") throw new Error("This image provider is disabled in LENORY V1. Select an approved fal model.");
  if (!svc.model) throw new Error(`Image service ${svc.id} has no fal model configured.`);
  return runFal(svc.model, input);
}

function objectPathFromImageUrl(value: string | undefined): string | null {
  const raw = String(value || "").trim();
  if (!raw) return null;
  if (!/^https?:\/\//i.test(raw)) {
    if (raw.startsWith("/") || raw.split("/").includes("..")) return null;
    return raw;
  }
  try {
    const url = new URL(raw);
    const marker = "/storage/v1/object/";
    const index = url.pathname.indexOf(marker);
    if (index < 0) return null;
    const parts = url.pathname.slice(index + marker.length).split("/");
    if (["public", "sign", "authenticated"].includes(parts[0])) parts.shift();
    if (parts.shift() !== BUCKET) return null;
    return decodeURIComponent(parts.join("/"));
  } catch {
    return null;
  }
}
function isOwnedObjectPath(userId: string, path: string | null): path is string {
  return Boolean(path && path.startsWith(`${userId}/`) && !path.split("/").includes(".."));
}

async function ensurePrivateImageBucket(): Promise<void> {
  if (!supabaseDb) throw new Error("Storage is not configured");
  const { data: bucket, error } = await supabaseDb.storage.getBucket(BUCKET);
  if (error && /not found|does not exist/i.test(error.message)) {
    const created = await supabaseDb.storage.createBucket(BUCKET, { public: false });
    if (created.error && !/already exists/i.test(created.error.message)) throw new Error(created.error.message);
    return;
  }
  if (error) throw new Error(`Could not inspect private image storage: ${error.message}`);
  if (bucket?.public) {
    const updated = await supabaseDb.storage.updateBucket(BUCKET, { public: false });
    if (updated.error) throw new Error(`Could not make image storage private: ${updated.error.message}`);
  }
}

export async function saveImage(userId: string, out: ImgOut, meta: { prompt: string; provider: string; topic?: string }): Promise<{ id: string; url: string }> {
  if (!supabaseDb) throw new Error("Storage is not configured");
  if (!out.buffer?.length || out.buffer.length > MAX_IMAGE_BYTES) throw new Error("Image output is empty or too large to store.");
  await ensurePrivateImageBucket();
  const name = `${userId}/${Date.now()}-${randomUUID().slice(0, 8)}.${ext(out.mime)}`;
  const { error } = await supabaseDb.storage.from(BUCKET).upload(name, out.buffer, { contentType: out.mime, upsert: false });
  if (error) throw new Error(`Could not save the image: ${error.message}`);
  try {
    const { data: signed, error: signError } = await supabaseDb.storage.from(BUCKET).createSignedUrl(name, SIGNED_URL_TTL_SECONDS);
    if (signError || !signed?.signedUrl) throw new Error(signError?.message || "Could not create a private image link.");
    const row = await storage.createGeneratedImage({
      userId, prompt: meta.prompt.slice(0, 500), imageUrl: name, relatedTopic: meta.topic, provider: meta.provider,
    } as any);
    return { id: (row as any).id, url: signed.signedUrl };
  } catch (error) {
    await supabaseDb.storage.from(BUCKET).remove([name]).catch(() => {});
    throw error;
  }
}

export async function getSignedImageUrlForUser(userId: string, row: { imageUrl?: string }): Promise<string | null> {
  const raw = String(row?.imageUrl || "");
  const path = objectPathFromImageUrl(raw);
  if (isOwnedObjectPath(userId, path) && supabaseDb) {
    const { data, error } = await supabaseDb.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
    return error ? null : data?.signedUrl || null;
  }
  try {
    const url = new URL(raw);
    if (url.protocol === "https:" && url.hostname === "via.placeholder.com") return url.toString();
  } catch {}
  return null;
}

export async function loadOwnImage(userId: string, ref: { imageId?: string; url?: string; last?: boolean }): Promise<{ buffer: Buffer; mime: string; id: string } | null> {
  if (!supabaseDb) return null;
  const rows: any[] = await storage.getGeneratedImagesByUser(userId);
  if (!rows.length) return null;
  const sorted = rows.slice().sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  const requestedPath = objectPathFromImageUrl(ref.url);
  const row = ref.imageId
    ? sorted.find((r) => r.id === ref.imageId)
    : ref.url
      ? sorted.find((r) => r.imageUrl === ref.url || (requestedPath && objectPathFromImageUrl(r.imageUrl) === requestedPath))
      : ref.last ? sorted[0] : null;
  if (!row?.imageUrl) return null;
  const path = objectPathFromImageUrl(row.imageUrl);
  if (!isOwnedObjectPath(userId, path)) return null;
  const { data, error } = await supabaseDb.storage.from(BUCKET).download(path);
  if (error || !data) return null;
  const buffer = Buffer.from(await data.arrayBuffer());
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) return null;
  return { buffer, mime: data.type || "image/png", id: row.id };
}

export async function deleteOwnImage(userId: string, imageId: string): Promise<boolean> {
  if (!supabaseDb) return false;
  const rows: any[] = await storage.getGeneratedImagesByUser(userId);
  const row = rows.find((item) => item.id === imageId);
  if (!row) return false;
  const path = objectPathFromImageUrl(row.imageUrl);
  if (isOwnedObjectPath(userId, path)) {
    const { error } = await supabaseDb.storage.from(BUCKET).remove([path]);
    if (error && !/not found|does not exist/i.test(error.message)) throw new Error(error.message);
  }
  await storage.deleteGeneratedImage(userId, imageId);
  return true;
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
  const admin = String(user?.email || "").trim().toLowerCase() === ADMIN_EMAIL.toLowerCase();
  const storedPlan = user?.subscriptionTier === "premium" ? "pro" : String(user?.subscriptionTier || "free");
  const expiry = user?.subscriptionExpiresAt ? new Date(user.subscriptionExpiresAt).getTime() : null;
  const activePro = storedPlan === "pro" && (expiry === null || (Number.isFinite(expiry) && expiry > Date.now()));
  const plan = admin || activePro ? "pro" : "free";

  if (!(await serviceEnabled(svc.id))) return { ok: false, message: "Image generation is unavailable right now. Please try again later." };
  if (svc.proOnly && !activePro && !admin) return { ok: false, message: `${svc.label} is a Pro-only image model.` };
  const unit = await getFeatureCost(imageCostKey(svc.id));
  if (admin) return { ok: true, unit, admin: true };

  // Free trials are limited to the two low-cost FLUX 3 Klein operations.
  // Each has an independent three-use, rolling 28-day allowance.
  const trialFeature: TrialFeature | null = svc.id === "flux_3_klein"
    ? "image_generation"
    : svc.id === "flux_3_klein_edit"
      ? "image_edit"
      : null;
  if (!activePro && trialFeature && count === 1) {
    const trial = await consumeFeatureTrial(userId, trialFeature);
    if (trial.allowed) return { ok: true, unit: 0, admin: false, trial: true, trialFeature, trialResetsAt: trial.resetsAt };
    if (trial.resetsAt) {
      if (await claimTrialResetNotice(userId, trialFeature, trial.resetsAt)) {
        const label = trialFeature === "image_edit" ? "image editing" : "image generation";
        await storage.createNotification({
          userId, type: "system", title: "Your free image trials are used",
          message: `Your free ${label} allowance resets on ${new Date(trial.resetsAt).toLocaleDateString("en-NG")}. You can buy credits to continue before then.`,
          icon: "image", actionUrl: "/pricing",
        } as any).catch(() => {});
      }
      const balance = await getOrCreateCredits(userId, plan);
      if (balance.balance < unit * count) {
        return { ok: false, message: `Your free image trial is used for now. You can try again after ${new Date(trial.resetsAt).toLocaleDateString("en-NG")}.`, trialResetsAt: trial.resetsAt };
      }
    }
  }

  const balance = await getOrCreateCredits(userId, plan);
  if (balance.balance < unit * count) {
    return { ok: false, message: "You do not have enough credits for this image task. Top up your credits to continue." };
  }
  return { ok: true, unit, admin: false };
}

export async function releaseImageTrial(userId: string, gate: ImageGateSuccess): Promise<void> {
  if (gate.trial && gate.trialFeature && gate.trialResetsAt) await releaseFeatureTrial(userId, gate.trialFeature, gate.trialResetsAt);
}

export async function reserveImageBilling(userId: string, svc: ImageService, gate: ImageGateSuccess, count: number): Promise<string | null> {
  if (gate.admin || gate.trial || gate.unit <= 0) return null;
  const requestId = randomUUID();
  await reserveImageGeneration({
    requestId, userId, serviceId: svc.id, modelId: svc.model || svc.id,
    count, unitCredits: gate.unit, providerUsdEstimate: svc.providerUsd * count,
  });
  return requestId;
}

export async function settleImageBilling(requestId: string | null, successfulCount: number, failureReason?: string): Promise<void> {
  if (!requestId) return;
  await settleImageGeneration(requestId, successfulCount, failureReason);
}

/** Shared billable image path for non-chat educational illustrations too. */
export async function generateBillableImage(
  userId: string, serviceId: string, input: ImgInput, meta: { prompt: string; topic?: string },
): Promise<{ id: string; url: string } | null> {
  const service = getService(serviceId);
  if (!service) return null;
  let gate: ImageGateSuccess | ImageGateFailure;
  try {
    gate = await imageGate(userId, service, 1);
  } catch (error: any) {
    console.warn("[imageBilling] optional illustration gate failed:", error?.message || error);
    return null;
  }
  if (!gate.ok) return null;
  let reservationId: string | null = null;
  try {
    reservationId = await reserveImageBilling(userId, service, gate, 1);
    const out = await runImageService(service, input);
    const saved = await saveImage(userId, out, { prompt: meta.prompt, topic: meta.topic, provider: `fal:${serviceId}` });
    if (reservationId) {
      try { await settleImageBilling(reservationId, 1); }
      catch (error) { console.error("[imageBilling] settlement requires admin review:", error); }
    }
    return saved;
  } catch (error: any) {
    if (reservationId) {
      try { await settleImageBilling(reservationId, 0, error?.message || "Image generation failed"); }
      catch (settleError) { console.error("[imageBilling] failed to refund image reservation:", settleError); }
    }
    if (gate.trial) await releaseImageTrial(userId, gate);
    console.warn("[imageBilling] optional illustration was skipped:", error?.message || error);
    return null;
  }
}

export async function falKeyPresent(): Promise<boolean> {
  return !!(process.env.FAL_KEY || process.env.FAL_API_KEY);
}

export async function imageSelfTest() {
  const fal = await falKeyPresent();
  const [falStorageTest, bucketResult] = await Promise.all([
    fal ? testFalStorageAccess() : Promise.resolve({ ok: false, reason: "FAL_KEY is missing." }),
    supabaseDb ? supabaseDb.storage.getBucket(BUCKET).catch(() => ({ data: null, error: new Error("Storage unavailable") } as any)) : Promise.resolve({ data: null, error: new Error("Storage unavailable") } as any),
  ]);
  return {
    falKeyPresent: fal,
    falConfigured: fal,
    falStorageAuthenticated: falStorageTest.ok,
    falStorageError: falStorageTest.ok ? null : falStorageTest.reason,
    generatedImagesBucketExists: Boolean(bucketResult.data),
    generatedImagesPrivate: bucketResult.data?.public === false,
    services: IMAGE_SERVICES.filter((service) => service.provider === "fal").map((service) => ({ id: service.id, label: service.label, model: service.model })),
  };
}
