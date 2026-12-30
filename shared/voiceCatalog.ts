export const DEFAULT_NIGERIAN_VOICE_ID = "en-NG-EzinneNeural";

export const NIGERIAN_VOICES = [
  { id: "en-NG-EzinneNeural", name: "Ezinne", description: "Clear, warm Nigerian English", accent: "Nigerian English", language: "en-NG", gender: "female", sample: "Hello, I am Ezinne, your LENORY reading voice. I am ready to help you learn." },
  { id: "en-NG-AbeoNeural", name: "Abeo", description: "Natural Nigerian English voice", accent: "Nigerian English", language: "en-NG", gender: "male", sample: "Welcome back. I will read this clearly and guide you through the lesson one step at a time." },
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
