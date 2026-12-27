import type {
  DeleteInput,
  DownloadInput,
  FileStorageProvider,
  SignedUrlInput,
  StoredObjectRef,
  UploadInput,
} from "../types";
import { FileStorageError } from "../types";
import {
  assertFileSize,
  assertKeyOwnedByUser,
  assertSafeStorageKey,
  buildObjectKey,
  DEFAULT_MAX_UPLOAD_BYTES,
  validateMimeAndExtension,
} from "../validation";

const DEFAULT_BUCKET = process.env.SUPABASE_STORAGE_BUCKET || "lenory-kb-media";

async function getSupabase(): Promise<any> {
  // Dynamic import keeps provider testable without compiling the full DB module graph.
  const importer = new Function('s', 'return import(s)') as (s: string) => Promise<any>;
  const mod: any = await importer('../../db');
  const supabaseDb = mod.supabaseDb;
  if (!supabaseDb?.storage) {
    throw new FileStorageError("Supabase storage is not configured", "NOT_CONFIGURED", 503);
  }
  return supabaseDb;
}

export function createSupabaseStorageProvider(): FileStorageProvider {
  return {
    id: "supabase",

    async upload(input: UploadInput): Promise<StoredObjectRef> {
      validateMimeAndExtension(input.contentType, input.originalName);
      assertFileSize(input.buffer.length, input.maxBytes ?? DEFAULT_MAX_UPLOAD_BYTES);
      const bucket = input.bucket || DEFAULT_BUCKET;
      const key = buildObjectKey({
        ownerUserId: input.ownerUserId,
        namespace: input.namespace,
        originalName: input.originalName,
        stableKey: input.stableKey,
      });
      assertSafeStorageKey(key);
      const visibility = input.visibility ?? "public"; // legacy KB media was public
      const supabase = await getSupabase();

      let { error } = await supabase.storage.from(bucket).upload(key, input.buffer, {
        contentType: input.contentType || "application/octet-stream",
        upsert: !!input.stableKey,
      });
      if (error && /bucket not found/i.test(error.message || "")) {
        await supabase.storage.createBucket(bucket, {
          public: visibility === "public",
          fileSizeLimit: input.maxBytes ?? DEFAULT_MAX_UPLOAD_BYTES,
        }).catch(() => undefined);
        ({ error } = await supabase.storage.from(bucket).upload(key, input.buffer, {
          contentType: input.contentType || "application/octet-stream",
          upsert: !!input.stableKey,
        }));
      }
      if (error) {
        throw new FileStorageError(error.message || "Supabase upload failed", "PROVIDER_ERROR", 502);
      }

      let url = "";
      if (visibility === "public") {
        url = supabase.storage.from(bucket).getPublicUrl(key).data.publicUrl;
      } else {
        const signed = await supabase.storage.from(bucket).createSignedUrl(key, Number(process.env.R2_SIGNED_URL_TTL_SECONDS || 300));
        url = signed.data?.signedUrl || "";
      }

      return {
        provider: "supabase",
        bucket,
        key,
        url,
        sizeBytes: input.buffer.length,
        contentType: input.contentType || "application/octet-stream",
        visibility,
        ownerUserId: input.ownerUserId,
      };
    },

    async download(input: DownloadInput) {
      if (!input.bypassOwnerCheck) assertKeyOwnedByUser(input.key, input.ownerUserId);
      assertSafeStorageKey(input.key);
      const supabase = await getSupabase();
      const { data, error } = await supabase.storage.from(input.bucket).download(input.key);
      if (error || !data) {
        throw new FileStorageError(error?.message || "Not found", "NOT_FOUND", 404);
      }
      const buffer = new Uint8Array(await data.arrayBuffer());
      return { buffer, contentType: data.type || "application/octet-stream", sizeBytes: buffer.length };
    },

    async delete(input: DeleteInput) {
      assertKeyOwnedByUser(input.key, input.ownerUserId);
      assertSafeStorageKey(input.key);
      const supabase = await getSupabase();
      const { error } = await supabase.storage.from(input.bucket).remove([input.key]);
      if (error) throw new FileStorageError(error.message || "Delete failed", "PROVIDER_ERROR", 502);
    },

    async getSignedDownloadUrl(input: SignedUrlInput) {
      assertKeyOwnedByUser(input.key, input.ownerUserId);
      assertSafeStorageKey(input.key);
      const ttl = input.ttlSeconds ?? Number(process.env.R2_SIGNED_URL_TTL_SECONDS || 300);
      const supabase = await getSupabase();
      const { data, error } = await supabase.storage.from(input.bucket).createSignedUrl(input.key, ttl);
      if (error || !data?.signedUrl) {
        throw new FileStorageError(error?.message || "Could not sign URL", "PROVIDER_ERROR", 502);
      }
      return { url: data.signedUrl, expiresAt: new Date(Date.now() + ttl * 1000) };
    },

    async head(input) {
      assertSafeStorageKey(input.key);
      const supabase = await getSupabase();
      const { data, error } = await supabase.storage.from(input.bucket).list(input.key.split("/").slice(0, -1).join("/"), {
        search: input.key.split("/").pop(),
        limit: 1,
      });
      if (error || !data?.length) return null;
      const row = data[0] as { metadata?: { size?: number; mimetype?: string }; name?: string };
      return {
        sizeBytes: Number(row.metadata?.size || 0),
        contentType: String(row.metadata?.mimetype || "application/octet-stream"),
      };
    },
  };
}
