export const DEFAULT_NIGERIAN_VOICE_ID = "idera";

export const NIGERIAN_VOICES = [
  { id: "idera", name: "Idera", description: "Melodic and gentle", accent: "Nigerian English", language: "en-NG", gender: "female", sample: "Hello, I am Idera, your Nigerian voice assistant from LENORY. I am ready to help you learn." },
  { id: "emma", name: "Emma", description: "Authoritative and deep", accent: "Nigerian English", language: "en-NG", gender: "female", sample: "Welcome back. I am Emma, and I will guide you through this lesson clearly, one step at a time." },
  { id: "zainab", name: "Zainab", description: "Soothing and gentle", accent: "Nigerian English", language: "en-NG", gender: "female", sample: "Good day. I am Zainab, your LENORY learning assistant. What would you like us to study today?" },
  { id: "osagie", name: "Osagie", description: "Smooth and calm", accent: "Nigerian English", language: "en-NG", gender: "male", sample: "Alright, let us get started. I will explain this topic carefully and make each step easy to follow." },
  { id: "wura", name: "Wura", description: "Bright and friendly", accent: "Nigerian English", language: "en-NG", gender: "female", sample: "Hi there. I am Wura. Let us make learning simple, useful, and enjoyable today." },
  { id: "jude", name: "Jude", description: "Warm and confident", accent: "Nigerian English", language: "en-NG", gender: "male", sample: "Good morning. I am Jude from LENORY. Tell me what you are working on, and we will tackle it together." },
  { id: "chinenye", name: "Chinenye", description: "Engaging and warm", accent: "Nigerian English", language: "en-NG", gender: "female", sample: "Welcome. I am Chinenye. Let us explore something new and make sure you understand it properly." },
  { id: "tayo", name: "Tayo", description: "Upbeat and energetic", accent: "Nigerian English", language: "en-NG", gender: "male", sample: "Let us get this study session started. I am Tayo, and I am ready when you are." },
  { id: "regina", name: "Regina", description: "Mature and reassuring", accent: "Nigerian English", language: "en-NG", gender: "female", sample: "Hello, I am Regina. Take your time, and I will help you work through today's lesson." },
  { id: "femi", name: "Femi", description: "Rich and reassuring", accent: "Nigerian English", language: "en-NG", gender: "male", sample: "No worries. I am Femi, and we will break this topic down until it makes sense." },
  { id: "adaora", name: "Adaora", description: "Warm and engaging", accent: "Nigerian English", language: "en-NG", gender: "female", sample: "Nnoo, welcome. I am Adaora. Let us make today's learning clear and practical." },
  { id: "umar", name: "Umar", description: "Calm and smooth", accent: "Nigerian English", language: "en-NG", gender: "male", sample: "Sannu. I am Umar. Let us begin today's lesson and take it one step at a time." },
  { id: "mary", name: "Mary", description: "Lively and youthful", accent: "Nigerian English", language: "en-NG", gender: "female", sample: "Hey, welcome back. I am Mary. Are you ready to learn something new today?" },
  { id: "nonso", name: "Nonso", description: "Bold and resonant", accent: "Nigerian English", language: "en-NG", gender: "male", sample: "Let's tackle this topic with confidence. I am Nonso, and I will keep the explanation straightforward." },
  { id: "remi", name: "Remi", description: "Melodious and warm", accent: "Nigerian English", language: "en-NG", gender: "female", sample: "How far. I am Remi, your LENORY voice assistant. Tell me what you would like to learn." },
  { id: "adam", name: "Adam", description: "Deep and clear", accent: "Nigerian English", language: "en-NG", gender: "male", sample: "Good day. I am Adam. Let's get straight into the topic and make the key ideas clear." },
] as const;

export type NigerianVoiceId = (typeof NIGERIAN_VOICES)[number]["id"];
export type NigerianVoice = (typeof NIGERIAN_VOICES)[number];

export function resolveNigerianVoiceId(value: unknown): NigerianVoiceId {
  const requested = String(value ?? "").trim().toLowerCase();
  const match = NIGERIAN_VOICES.find(
    (voice) => voice.id === requested || voice.name.toLowerCase() === requested,
  );
  return match?.id ?? DEFAULT_NIGERIAN_VOICE_ID;
}
