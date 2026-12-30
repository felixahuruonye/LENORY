export const DEFAULT_AZURE_SPEECH_VOICE = "en-NG-EzinneNeural" as const;

export const AZURE_NIGERIAN_VOICES = [
  { id: "en-NG-EzinneNeural", name: "Ezinne", gender: "female" },
  { id: "en-NG-AbeoNeural", name: "Abeo", gender: "male" },
] as const;

export type AzureNigerianVoiceId = (typeof AZURE_NIGERIAN_VOICES)[number]["id"];

export function resolveAzureSpeechVoice(value: unknown): AzureNigerianVoiceId {
  const requested = String(value ?? "").trim().toLowerCase();
  const match = AZURE_NIGERIAN_VOICES.find(
    (voice) => voice.id.toLowerCase() === requested || voice.name.toLowerCase() === requested,
  );
  return match?.id ?? DEFAULT_AZURE_SPEECH_VOICE;
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

export function buildAzureSpeechSsml(text: string, voice: AzureNigerianVoiceId): string {
  const safeText = escapeXml(String(text || "").slice(0, 12000));
  return `<speak version="1.0" xml:lang="en-NG"><voice name="${voice}">${safeText}</voice></speak>`;
}
