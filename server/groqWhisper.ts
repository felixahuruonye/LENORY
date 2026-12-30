export type GroqWhisperFetch = typeof fetch;

export async function transcribeWithGroqWhisper(
  audio: Buffer | Uint8Array,
  apiKey: string,
  fetcher: GroqWhisperFetch = fetch,
  model = process.env.GROQ_STT_MODEL || "whisper-large-v3",
): Promise<{ text: string; model: string }> {
  if (!apiKey) throw new Error("Groq speech recognition is not configured.");
  if (!audio || audio.byteLength < 1600) throw new Error("I couldn't hear enough speech. Please try again.");
  if (audio.byteLength > 8 * 1024 * 1024) throw new Error("That speech segment is too long. Please speak in shorter turns.");
  if (!["whisper-large-v3", "whisper-large-v3-turbo"].includes(model)) {
    throw new Error("The configured Groq speech model is not supported.");
  }

  const form = new FormData();
  const bytes = new Uint8Array(audio);
  form.append("file", new Blob([bytes.buffer as ArrayBuffer], { type: "audio/wav" }), "lenory-live-turn.wav");
  form.append("model", model);
  form.append("response_format", "json");
  form.append("temperature", "0");
  // Keep names used by LENORY and Nigerian education topics consistent.
  form.append("prompt", "LENORY, LENORY AI, Alvan, IMSU, FUTO, JAMB, WAEC, NECO, NABTEB.");

  const response = await fetcher("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    console.warn(`[live-ai-whisper] Groq transcription failed status=${response.status}`);
    throw new Error(response.status === 429
      ? "Groq speech recognition is busy right now. Please try again in a moment."
      : "Groq could not transcribe that speech. Please try again.");
  }
  const payload = await response.json() as { text?: unknown };
  const text = String(payload?.text || "").trim();
  if (!text) throw new Error("I couldn't make out any speech. Please try again.");
  return { text, model };
}
