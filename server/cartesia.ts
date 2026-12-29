const CARTESIA_API_BASE = "https://api.cartesia.ai";
export const CARTESIA_API_VERSION = "2026-08-14";
export const CARTESIA_MAX_CLIP_BYTES = 16 * 1024 * 1024;
const ALLOWED_CLIP_TYPES = new Set([
  "audio/flac",
  "audio/mpeg",
  "audio/mp3",
  "audio/ogg",
  "audio/wav",
  "audio/webm",
  "audio/x-wav",
]);

export interface CartesiaAccessToken {
  token: string;
  expiresInSeconds: number;
}

export async function createCartesiaTtsAccessToken(
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<CartesiaAccessToken> {
  if (!apiKey?.trim()) throw new Error("CARTESIA_API_KEY is not configured.");
  const response = await fetcher(`${CARTESIA_API_BASE}/access-token`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Cartesia-Version": CARTESIA_API_VERSION,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ grants: { tts: true }, expires_in: 60 }),
    signal: AbortSignal.timeout(10_000),
  });
  const payload = await response.json().catch(() => ({})) as any;
  if (!response.ok || typeof payload?.token !== "string" || !payload.token) {
    throw new Error(`Cartesia access token request failed (${response.status}).`);
  }
  return {
    token: payload.token,
    expiresInSeconds: Number.isFinite(payload.expires_in) ? payload.expires_in : 60,
  };
}

export interface CartesiaVoiceCloneInput {
  apiKey: string;
  clip: Buffer;
  mimeType: string;
  filename: string;
  name: string;
  fetcher?: typeof fetch;
}

export interface CartesiaVoiceCloneResult {
  id: string;
  name: string;
  access: "private";
  language: string;
}

export async function clonePrivateCartesiaVoice(
  input: CartesiaVoiceCloneInput,
): Promise<CartesiaVoiceCloneResult> {
  const { apiKey, clip, name } = input;
  const mimeType = String(input.mimeType || "").split(";")[0].trim().toLowerCase();
  const safeName = String(name || "").trim().slice(0, 48);
  if (!apiKey?.trim()) throw new Error("CARTESIA_API_KEY is not configured.");
  if (!Buffer.isBuffer(clip) || clip.length < 10_000 || clip.length > CARTESIA_MAX_CLIP_BYTES) {
    throw new Error("Voice recordings must be between 10 KB and 16 MB.");
  }
  if (!ALLOWED_CLIP_TYPES.has(mimeType)) throw new Error("Upload a WAV, MP3, OGG, FLAC or WebM audio recording.");
  if (safeName.length < 2) throw new Error("Give your voice clone a name.");

  const form = new FormData();
  form.append("clip", new Blob([new Uint8Array(clip)], { type: mimeType }), String(input.filename || "voice-sample").slice(0, 100));
  form.append("name", safeName);
  form.append("tagline", "Personal voice");
  form.append("description", "Private personal voice created by its speaker in LENORY.");
  form.append("language", "en");
  form.append("access", "private");

  const response = await (input.fetcher || fetch)(`${CARTESIA_API_BASE}/voices/clone`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Cartesia-Version": CARTESIA_API_VERSION,
    },
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  const payload = await response.json().catch(() => ({})) as any;
  if (!response.ok || typeof payload?.id !== "string" || !payload.id) {
    throw new Error(`Cartesia voice cloning failed (${response.status}).`);
  }
  return {
    id: payload.id,
    name: String(payload.name || safeName),
    access: "private",
    language: String(payload.language || "en"),
  };
}

export async function deleteCartesiaVoice(
  apiKey: string,
  voiceId: string,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  if (!apiKey?.trim()) throw new Error("CARTESIA_API_KEY is not configured.");
  if (!/^[a-zA-Z0-9-]{16,80}$/.test(voiceId)) throw new Error("Invalid voice ID.");
  const response = await fetcher(`${CARTESIA_API_BASE}/voices/${encodeURIComponent(voiceId)}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Cartesia-Version": CARTESIA_API_VERSION,
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(`Cartesia voice deletion failed (${response.status}).`);
  }
}
