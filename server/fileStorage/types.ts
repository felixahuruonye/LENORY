/** Provider-independent file object storage types for LENORY. */

export type StorageProviderId = "supabase" | "r2";

export type FileVisibility = "private" | "public";

export interface StoredObjectRef {
  provider: StorageProviderId;
  bucket: string;
  key: string;
  /** Stable absolute or signed URL when available. */
  url: string;
  sizeBytes: number;
  contentType: string;
  visibility: FileVisibility;
  ownerUserId: string;
  etag?: string;
}

export interface UploadInput {
  buffer: Uint8Array;
  contentType: string;
  /** Original filename — sanitized before use. */
  originalName: string;
  ownerUserId: string;
  /** Logical namespace, e.g. kb folder id, project id. */
  namespace: string;
  visibility?: FileVisibility;
  /** Optional idempotent key (offline retries). */
  stableKey?: string;
  /** Override bucket (legacy compatibility). */
  bucket?: string;
  maxBytes?: number;
}

export interface DownloadInput {
  provider: StorageProviderId;
  bucket: string;
  key: string;
  ownerUserId: string;
  /** When true, skip owner check (admin only — caller must enforce). */
  bypassOwnerCheck?: boolean;
}

export interface DeleteInput {
  provider: StorageProviderId;
  bucket: string;
  key: string;
  ownerUserId: string;
}

export interface SignedUrlInput {
  provider: StorageProviderId;
  bucket: string;
  key: string;
  ownerUserId: string;
  ttlSeconds?: number;
}

export interface FileStorageProvider {
  readonly id: StorageProviderId;
  upload(input: UploadInput): Promise<StoredObjectRef>;
  download(input: DownloadInput): Promise<{ buffer: Uint8Array; contentType: string; sizeBytes: number }>;
  delete(input: DeleteInput): Promise<void>;
  getSignedDownloadUrl(input: SignedUrlInput): Promise<{ url: string; expiresAt: Date }>;
  /** Lightweight existence / metadata probe. */
  head(input: { bucket: string; key: string }): Promise<{ sizeBytes: number; contentType: string } | null>;
}

export class FileStorageError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "NOT_CONFIGURED"
      | "UNAUTHORIZED"
      | "FORBIDDEN"
      | "INVALID_TYPE"
      | "INVALID_NAME"
      | "TOO_LARGE"
      | "NOT_FOUND"
      | "PROVIDER_ERROR"
      | "VALIDATION",
    public readonly status = 400,
  ) {
    super(message);
    this.name = "FileStorageError";
  }
}
