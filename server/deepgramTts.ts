import { DEFAULT_NIGERIAN_VOICE_ID, resolveNigerianVoiceId } from "../shared/voiceCatalog";

/** Build the authenticated Deepgram Flux TTS batch URL. Voice IDs are allow-listed. */
export function buildDeepgramFluxTtsUrl(value: unknown = DEFAULT_NIGERIAN_VOICE_ID): string {
  const model = resolveNigerianVoiceId(value);
  const url = new URL("https://api.deepgram.com/v2/speak");
  url.searchParams.set("model", model);
  url.searchParams.set("encoding", "mp3");
  return url.toString();
}
