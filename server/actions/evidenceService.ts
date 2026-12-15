/**
 * Private evidence storage for Actions screenshots/reports.
 * Uses existing Supabase storage; falls back to data URL only in memory mode
 * (not ideal for production — configure Supabase).
 */
import { supabaseDb } from "../db";

const BUCKET = process.env.ACTIONS_EVIDENCE_BUCKET || "lenory-actions-evidence";

export async function uploadEvidence(input: {
  userId: string;
  taskId: string;
  buffer: Buffer;
  mimeType: string;
  fileName: string;
}): Promise<{ url: string; path: string } | null> {
  const pathKey = `${input.userId}/${input.taskId}/${input.fileName.replace(/[^\w.\-]+/g, "_")}`;

  if (!supabaseDb) {
    // Dev fallback: inline data URL (small screenshots only)
    if (input.buffer.length < 900_000) {
      return {
        path: pathKey,
        url: `data:${input.mimeType};base64,${input.buffer.toString("base64")}`,
      };
    }
    return null;
  }

  try {
    await supabaseDb.storage.createBucket(BUCKET, { public: false, fileSizeLimit: 10 * 1024 * 1024 }).catch(() => {});
    const { error } = await supabaseDb.storage
      .from(BUCKET)
      .upload(pathKey, input.buffer, { contentType: input.mimeType, upsert: true });
    if (error) {
      // Evidence may contain account or learning data. Never fall back to a public bucket.
      console.warn("[actions evidence] private upload unavailable; keeping evidence on the user's device.");
      return null;
    }
    // Signed URL (1 hour) for private bucket
    const { data: signed, error: signErr } = await supabaseDb.storage
      .from(BUCKET)
      .createSignedUrl(pathKey, 3600);
    if (!signErr && signed?.signedUrl) {
      return { url: signed.signedUrl, path: pathKey };
    }
    return null;
  } catch (e: any) {
    console.warn("[actions evidence]", e?.message);
    return null;
  }
}
