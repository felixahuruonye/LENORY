import type { Request, Response, NextFunction } from "express";
import { FileStorageError } from "./types";
import { downloadFile, getSignedDownloadUrl } from "./index";
import type { StorageProviderId } from "./types";

/**
 * Express helper: stream or redirect a private object after ownership checks.
 * Expects req.userId from supabaseAuth middleware.
 */
export async function serveOwnedFile(
  req: Request & { userId?: string },
  res: Response,
  opts: {
    provider: StorageProviderId;
    bucket: string;
    key: string;
    mode?: "stream" | "redirect";
  },
): Promise<void> {
  try {
    if (!req.userId) {
      res.status(401).json({ message: "Unauthorized" });
      return;
    }
    if (opts.mode === "redirect") {
      const signed = await getSignedDownloadUrl({
        provider: opts.provider,
        bucket: opts.bucket,
        key: opts.key,
        ownerUserId: req.userId,
      });
      res.redirect(302, signed.url);
      return;
    }
    const file = await downloadFile({
      provider: opts.provider,
      bucket: opts.bucket,
      key: opts.key,
      ownerUserId: req.userId,
    });
    res.setHeader("Content-Type", file.contentType);
    res.setHeader("Content-Length", String(file.sizeBytes));
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).send(file.buffer);
  } catch (e) {
    if (e instanceof FileStorageError) {
      res.status(e.status).json({ message: e.message, code: e.code });
      return;
    }
    res.status(500).json({ message: "File access failed" });
  }
}

export function mapFileStorageError(err: unknown, res: Response, next?: NextFunction): void {
  if (err instanceof FileStorageError) {
    res.status(err.status).json({ message: err.message, code: err.code });
    return;
  }
  if (next) next(err);
  else res.status(500).json({ message: "Storage error" });
}
