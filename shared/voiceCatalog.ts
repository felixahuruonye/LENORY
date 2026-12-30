export const DEFAULT_NIGERIAN_VOICE_ID = "flux-bukola-en";

export const NIGERIAN_VOICES = [
  { id: "flux-bukola-en", name: "Bukola", description: "Clear English with a Yoruba accent", accent: "Yoruba-accented English", language: "en", gender: "female", sample: "Hello, I am Bukola, your LENORY reading voice. I am ready to help you learn." },
  { id: "flux-tobi-en", name: "Tobi", description: "Natural English with a Yoruba accent", accent: "Yoruba-accented English", language: "en", gender: "male", sample: "Welcome back. I will read this clearly and guide you through the lesson one step at a time." },
  { id: "flux-aisha-en", name: "Aisha", description: "Clear English with a Hausa accent", accent: "Hausa-accented English", language: "en", gender: "female", sample: "Hello, I am Aisha, your LENORY reading voice. Let us work through this lesson together." },
  { id: "flux-omar-en", name: "Omar", description: "Natural English with a Hausa accent", accent: "Hausa-accented English", language: "en", gender: "male", sample: "Welcome back. I will explain each step clearly and help you understand the topic." },
] as const;

export type NigerianVoiceId = (typeof NIGERIAN_VOICES)[number]["id"];
export type NigerianVoice = (typeof NIGERIAN_VOICES)[number];

export function resolveNigerianVoiceId(value: unknown): NigerianVoiceId {
  const requested = String(value ?? "").trim().toLowerCase();
  const match = NIGERIAN_VOICES.find((voice) =>
    voice.id.toLowerCase() === requested || voice.name.toLowerCase() === requested
  );
  return match?.id ?? DEFAULT_NIGERIAN_VOICE_ID;
}
