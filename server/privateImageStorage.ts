import { randomUUID } from "node:crypto";
import { supabaseDb } from "./db";

export const PRIVATE_IMAGE_BUCKET = "lenory-private-images";
const SIGNED_URL_TTL_SECONDS = 6 * 60 * 60;
let bucketReady: Promise<void> | null = null;

async function ensurePrivateBucket(): Promise<void> {
  if (!supabaseDb) throw new Error("Private image storage is not configured.");
  if (!bucketReady) {
    bucketReady = (async () => {
      const current = await supabaseDb!.storage.getBucket(PRIVATE_IMAGE_BUCKET);
      if (current.error || !current.data) {
        const created = await supabaseDb!.storage.createBucket(PRIVATE_IMAGE_BUCKET, {
          public: false,
          fileSizeLimit: 25 * 1024 * 1024,
          allowedMimeTypes: ["image/png", "image/jpeg", "image/webp"],
        });
        if (created.error && !/already exists/i.test(created.error.message)) {
          throw new Error("Could not create private image storage: " + created.error.message);
        }
      }
      const check = await supabaseDb!.storage.getBucket(PRIVATE_IMAGE_BUCKET);
      if (check.error || !check.data) throw new Error("Private image bucket could not be verified.");
      if (check.data.public) {
        const updated = await supabaseDb!.storage.updateBucket(PRIVATE_IMAGE_BUCKET, { public: false });
        if (updated.error) throw new Error("Private image bucket is public and could not be locked down.");
      }
    })();
  }
  try {
    await bucketReady;
  } catch (error) {
    bucketReady = null;
    throw error;
  }
}

const imageExtension = (mime: string) =>
  mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : "png";

export function toPrivateImageRef(path: string): string {
  return `private://${PRIVATE_IMAGE_BUCKET}/${path}`;
}

export function parsePrivateImageRef(value: string | null | undefined): string | null {
  const prefix = `private://${PRIVATE_IMAGE_BUCKET}/`;
  if (!value || !value.startsWith(prefix)) return null;
  const path = value.slice(prefix.length);
  return path && !path.includes("..") ? path : null;
}

export function privateImagePathFromSignedUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const pathname = new URL(value).pathname;
    const marker = `/object/sign/${PRIVATE_IMAGE_BUCKET}/`;
    const index = pathname.indexOf(marker);
    if (index < 0) return null;
    const path = decodeURIComponent(pathname.slice(index + marker.length));
    return path && !path.includes("..") ? path : null;
  } catch {
    return null;
  }
}

export async function uploadPrivateImage(
  ownerId: string,
  buffer: Buffer,
  mime: string,
  folder: "generated" | "inputs" = "generated",
): Promise<string> {
  await ensurePrivateBucket();
  if (!ownerId || ownerId.length > 128) throw new Error("A valid image owner is required.");
  if (!/^image\/(png|jpeg|webp)$/i.test(mime)) throw new Error("Unsupported image format.");
  const owner = ownerId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const path = `${owner}/${folder}/${randomUUID()}.${imageExtension(mime)}`;
  const { error } = await supabaseDb!.storage.from(PRIVATE_IMAGE_BUCKET).upload(path, buffer, {
    contentType: mime,
    upsert: false,
  });
  if (error) throw new Error("Could not store private image: " + error.message);
  return path;
}

export async function createPrivateImageSignedUrl(path: string, expiresIn = SIGNED_URL_TTL_SECONDS): Promise<string> {
  await ensurePrivateBucket();
  const { data, error } = await supabaseDb!.storage.from(PRIVATE_IMAGE_BUCKET).createSignedUrl(path, expiresIn);
  if (error || !data?.signedUrl) throw new Error("Could not create a private image link.");
  return data.signedUrl;
}

export async function downloadPrivateImage(path: string): Promise<{ buffer: Buffer; mime: string } | null> {
  await ensurePrivateBucket();
  const { data, error } = await supabaseDb!.storage.from(PRIVATE_IMAGE_BUCKET).download(path);
  if (error || !data) return null;
  return { buffer: Buffer.from(await data.arrayBuffer()), mime: data.type || "image/png" };
}

export async function removePrivateImage(path: string): Promise<void> {
  if (!supabaseDb || !path) return;
  const { error } = await supabaseDb.storage.from(PRIVATE_IMAGE_BUCKET).remove([path]);
  if (error) console.warn("[imageStorage] temporary image cleanup failed:", error.message);
}

export async function resolvePrivateImageUrl(value: string): Promise<string> {
  const path = parsePrivateImageRef(value);
  return path ? createPrivateImageSignedUrl(path) : value;
}
