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

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  endpoint: string;
  signedUrlTtlSeconds: number;
  publicBaseUrl?: string;
}

export function readR2Config(): R2Config | null {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID || "";
  const accessKeyId = process.env.R2_ACCESS_KEY_ID || "";
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY || "";
  const bucket = process.env.R2_BUCKET_NAME || "";
  const endpoint =
    process.env.R2_ENDPOINT ||
    (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : "");
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !endpoint) {
    return null;
  }
  const configuredTtl = Number(process.env.R2_SIGNED_URL_TTL_SECONDS || 300);
  const signedUrlTtlSeconds = Number.isFinite(configuredTtl)
    ? Math.min(604800, Math.max(60, Math.floor(configuredTtl)))
    : 300;
  const publicBaseUrl = String(process.env.R2_PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");
  // Public Knowledge Base media needs a durable HTTPS custom domain. Requiring
  // it before auto-activation prevents a partially configured R2 bucket from
  // accepting uploads whose URLs cannot be used by the app.
  if (!publicBaseUrl) return null;
  let parsed: URL;
  try { parsed = new URL(publicBaseUrl); } catch { return null; }
  if (parsed.protocol !== "https:" || !parsed.hostname) return null;
  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucket,
    endpoint,
    signedUrlTtlSeconds,
    publicBaseUrl: publicBaseUrl || undefined,
  };
}

type S3ClientLike = {
  send: (command: unknown) => Promise<any>;
};

/** Injectable factory for tests. */
let s3Factory: ((cfg: R2Config) => Promise<S3ClientLike>) | null = null;

export function setR2S3ClientFactory(factory: ((cfg: R2Config) => Promise<S3ClientLike>) | null) {
  s3Factory = factory;
}

async function getS3(cfg: R2Config): Promise<S3ClientLike> {
  if (s3Factory) return s3Factory(cfg);
  try {
    const { S3Client } = await import("@aws-sdk/client-s3");
    return new S3Client({
      region: "auto",
      endpoint: cfg.endpoint,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
    }) as S3ClientLike;
  } catch {
    throw new FileStorageError(
      "R2 requires @aws-sdk/client-s3. Install the dependency or configure FILE_STORAGE_PROVIDER=supabase.",
      "NOT_CONFIGURED",
      503,
    );
  }
}

export function createCloudflareR2Provider(cfg?: R2Config | null): FileStorageProvider {
  const config = cfg === undefined ? readR2Config() : cfg;
  if (!config) {
    return {
      id: "r2",
      async upload() {
        throw new FileStorageError("Cloudflare R2 is not configured", "NOT_CONFIGURED", 503);
      },
      async download() {
        throw new FileStorageError("Cloudflare R2 is not configured", "NOT_CONFIGURED", 503);
      },
      async delete() {
        throw new FileStorageError("Cloudflare R2 is not configured", "NOT_CONFIGURED", 503);
      },
      async getSignedDownloadUrl() {
        throw new FileStorageError("Cloudflare R2 is not configured", "NOT_CONFIGURED", 503);
      },
      async head() {
        return null;
      },
    };
  }

  return {
    id: "r2",

    async upload(input: UploadInput): Promise<StoredObjectRef> {
      validateMimeAndExtension(input.contentType, input.originalName);
      assertFileSize(input.buffer.length, input.maxBytes ?? DEFAULT_MAX_UPLOAD_BYTES);
      const bucket = input.bucket || config.bucket;
      const key = buildObjectKey({
        ownerUserId: input.ownerUserId,
        namespace: input.namespace,
        originalName: input.originalName,
        stableKey: input.stableKey,
      });
      assertSafeStorageKey(key);
      const visibility = input.visibility ?? "private";
      // Public URLs are durable and are persisted by legacy KB pages. Never store
      // a short-lived presigned URL as a permanent public media reference.
      if (visibility === "public" && !config.publicBaseUrl) {
        throw new FileStorageError("R2_PUBLIC_BASE_URL is required for public objects; keep legacy public media on Supabase until a public R2 domain is configured.", "NOT_CONFIGURED", 503);
      }

      try {
        const client = await getS3(config);
        const { PutObjectCommand } = await import("@aws-sdk/client-s3");
        const out = await client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: input.buffer,
            ContentType: input.contentType || "application/octet-stream",
            Metadata: {
              owner: input.ownerUserId,
              visibility,
            },
          }),
        );
        // Public objects use a durable configured custom domain; private objects
        // receive a short-lived URL intended only for immediate access.
        const url = visibility === "public"
          ? `${config.publicBaseUrl}/${key.split("/").map(encodeURIComponent).join("/")}`
          : (await this.getSignedDownloadUrl({
              provider: "r2",
              bucket,
              key,
              ownerUserId: input.ownerUserId,
              ttlSeconds: config.signedUrlTtlSeconds,
            })).url;
        return {
          provider: "r2",
          bucket,
          key,
          url,
          sizeBytes: input.buffer.length,
          contentType: input.contentType || "application/octet-stream",
          visibility,
          ownerUserId: input.ownerUserId,
          etag: out?.ETag,
        };
      } catch (e: any) {
        if (e instanceof FileStorageError) throw e;
        throw new FileStorageError(e?.message || "R2 upload failed", "PROVIDER_ERROR", 502);
      }
    },

    async download(input: DownloadInput) {
      assertKeyOwnedByUser(input.key, input.ownerUserId);
      assertSafeStorageKey(input.key);
      try {
        const client = await getS3(config);
        const { GetObjectCommand } = await import("@aws-sdk/client-s3");
        const out = await client.send(
          new GetObjectCommand({ Bucket: input.bucket, Key: input.key }),
        );
        const stream = out.Body;
        if (!stream) throw new FileStorageError("Not found", "NOT_FOUND", 404);
        const chunks: Uint8Array[] = [];
        for await (const chunk of stream as AsyncIterable<Uint8Array>) {
          chunks.push(Uint8Array.from(chunk));
        }
        const buffer = (() => { const total = chunks.reduce((n, b) => n + b.length, 0); const out = new Uint8Array(total); let o=0; for (const b of chunks) { out.set(b, o); o += b.length; } return out; })();
        return {
          buffer,
          contentType: String(out.ContentType || "application/octet-stream"),
          sizeBytes: buffer.length,
        };
      } catch (e: any) {
        if (e instanceof FileStorageError) throw e;
        throw new FileStorageError(e?.message || "R2 download failed", "PROVIDER_ERROR", 502);
      }
    },

    async delete(input: DeleteInput) {
      assertKeyOwnedByUser(input.key, input.ownerUserId);
      assertSafeStorageKey(input.key);
      try {
        const client = await getS3(config);
        const { DeleteObjectCommand } = await import("@aws-sdk/client-s3");
        await client.send(new DeleteObjectCommand({ Bucket: input.bucket, Key: input.key }));
      } catch (e: any) {
        if (e instanceof FileStorageError) throw e;
        throw new FileStorageError(e?.message || "R2 delete failed", "PROVIDER_ERROR", 502);
      }
    },

    async getSignedDownloadUrl(input: SignedUrlInput) {
      assertKeyOwnedByUser(input.key, input.ownerUserId);
      assertSafeStorageKey(input.key);
      const ttl = input.ttlSeconds ?? config.signedUrlTtlSeconds;
      if (!Number.isInteger(ttl) || ttl < 1 || ttl > 604800) {
        throw new FileStorageError("Signed URL lifetime must be between 1 second and 7 days", "VALIDATION", 400);
      }
      try {
        const client = await getS3(config);
        const { GetObjectCommand } = await import("@aws-sdk/client-s3");
        const { getSignedUrl } = await import("@aws-sdk/s3-request-presigner");
        const url = await getSignedUrl(
          client as any,
          new GetObjectCommand({ Bucket: input.bucket, Key: input.key }),
          { expiresIn: ttl },
        );
        return { url, expiresAt: new Date(Date.now() + ttl * 1000) };
      } catch (e: any) {
        if (e instanceof FileStorageError) throw e;
        throw new FileStorageError(e?.message || "R2 sign URL failed", "PROVIDER_ERROR", 502);
      }
    },

    async head(input) {
      assertKeyOwnedByUser(input.key, input.ownerUserId);
      assertSafeStorageKey(input.key);
      try {
        const client = await getS3(config);
        const { HeadObjectCommand } = await import("@aws-sdk/client-s3");
        const out = await client.send(new HeadObjectCommand({ Bucket: input.bucket, Key: input.key }));
        return {
          sizeBytes: Number(out.ContentLength || 0),
          contentType: String(out.ContentType || "application/octet-stream"),
        };
      } catch {
        return null;
      }
    },
  };
}
