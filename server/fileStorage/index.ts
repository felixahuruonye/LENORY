import type { FileStorageProvider, StorageProviderId, UploadInput, StoredObjectRef } from "./types";
import { FileStorageError } from "./types";
import { createSupabaseStorageProvider } from "./providers/supabaseStorage";
import { createCloudflareR2Provider, readR2Config } from "./providers/cloudflareR2";

export * from "./types";
export * from "./validation";
export { readR2Config, setR2S3ClientFactory } from "./providers/cloudflareR2";

let cached: FileStorageProvider | null = null;

export function resolveStorageProviderId(): StorageProviderId {
  const raw = String(process.env.FILE_STORAGE_PROVIDER || "auto").toLowerCase().trim();
  if (raw === "supabase") return "supabase";
  if (raw === "auto" || raw === "") {
    // Auto-enable R2 once every required server setting (including the HTTPS
    // public media domain) is present. Until then, preserve Supabase storage.
    return readR2Config() ? "r2" : "supabase";
  }
  if (raw === "r2" || raw === "cloudflare" || raw === "cloudflare-r2") {
    if (readR2Config()) return "r2";
    console.warn("[fileStorage] R2 was requested but configuration is incomplete — using supabase");
    return "supabase";
  }
  console.warn(`[fileStorage] Unknown FILE_STORAGE_PROVIDER="${raw}" — using supabase`);
  return "supabase";
}

export function getFileStorageProvider(force?: StorageProviderId): FileStorageProvider {
  const id = force || resolveStorageProviderId();
  if (!force && cached && cached.id === id) return cached;
  const provider = id === "r2" ? createCloudflareR2Provider() : createSupabaseStorageProvider();
  if (!force) cached = provider;
  return provider;
}

/** Reset cached provider (tests / config reload). */
export function resetFileStorageProviderCache(): void {
  cached = null;
}

/**
 * Upload via the active provider. Retries once on transient provider errors.
 * Does not write DB metadata — callers persist metadata only after success.
 */
export async function uploadFile(input: UploadInput, opts?: { provider?: StorageProviderId; retries?: number }): Promise<StoredObjectRef> {
  const provider = getFileStorageProvider(opts?.provider);
  const retries = opts?.retries ?? 1;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await provider.upload(input);
    } catch (e) {
      lastErr = e;
      if (e instanceof FileStorageError && e.code !== "PROVIDER_ERROR") throw e;
      if (attempt >= retries) break;
      await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
    }
  }
  throw lastErr;
}

export async function downloadFile(
  args: Parameters<FileStorageProvider["download"]>[0],
  opts?: { provider?: StorageProviderId },
) {
  return getFileStorageProvider(opts?.provider || args.provider).download(args);
}

export async function deleteFile(
  args: Parameters<FileStorageProvider["delete"]>[0],
  opts?: { provider?: StorageProviderId },
) {
  return getFileStorageProvider(opts?.provider || args.provider).delete(args);
}

export async function getSignedDownloadUrl(
  args: Parameters<FileStorageProvider["getSignedDownloadUrl"]>[0],
  opts?: { provider?: StorageProviderId },
) {
  return getFileStorageProvider(opts?.provider || args.provider).getSignedDownloadUrl(args);
}
