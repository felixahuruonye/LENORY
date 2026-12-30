import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "@/lib/queryClient";
import {
  DEFAULT_NIGERIAN_VOICE_ID,
  NIGERIAN_VOICES,
  resolveNigerianVoiceId,
  type NigerianVoiceId,
} from "@shared/voiceCatalog";

export { NIGERIAN_VOICES };
export const AVAILABLE_VOICES = NIGERIAN_VOICES;

function preprocessTextForSpeech(text: string): string {
  return String(text || "")
    .replace(/`{3}[\s\S]*?`{3}/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/#{1,6}\s+/g, "")
    .replace(/^\s*[-•*]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/\[([^\]]+)\]\([^\)]+\)/g, "$1")
    .replace(/\n{2,}/g, ". ")
    .replace(/\s+/g, " ")
    .trim();
}

function createRequestId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `tts-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  }
}

function friendlyTtsError(error: unknown): Error {
  const raw = String((error as any)?.message || error || "Microsoft Speech could not create speech.");
  const colon = raw.indexOf(":");
  const body = colon >= 0 ? raw.slice(colon + 1).trim() : raw;
  try {
    const parsed = JSON.parse(body);
    const message = parsed?.message || parsed?.error?.user_message || parsed?.error?.message;
    if (message) return new Error(String(message));
  } catch {}
  return new Error(raw.replace(/^\d+:\s*/, "").slice(0, 260));
}

export function useVoice() {
  const [selectedVoice, setSelectedVoiceState] = useState<NigerianVoiceId>(() => {
    if (typeof window === "undefined") return DEFAULT_NIGERIAN_VOICE_ID;
    try {
      return resolveNigerianVoiceId(
        localStorage.getItem("lenory_default_voice") || localStorage.getItem("selectedVoice"),
      );
    } catch {
      return DEFAULT_NIGERIAN_VOICE_ID;
    }
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const setSelectedVoice = useCallback((value: string) => {
    const canonical = resolveNigerianVoiceId(value);
    setSelectedVoiceState(canonical);
    try {
      localStorage.setItem("lenory_default_voice", canonical);
      localStorage.setItem("selectedVoice", canonical);
    } catch {}
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("lenory_default_voice", selectedVoice);
      localStorage.setItem("selectedVoice", selectedVoice);
    } catch {}
  }, [selectedVoice]);

  const stop = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute("src");
      try { audio.load(); } catch {}
      audioRef.current = null;
    }
    setIsPlaying(false);
  }, []);

  const speak = useCallback(async (text: string, voiceOverride?: string) => {
    const processedText = preprocessTextForSpeech(text).slice(0, 2000);
    if (!processedText) {
      setIsPlaying(false);
      return;
    }

    const voiceId = resolveNigerianVoiceId(voiceOverride || (
      typeof window !== "undefined"
        ? localStorage.getItem("lenory_default_voice") || selectedVoice
        : selectedVoice
    ));

    stop();
    setIsPlaying(true);
    const requestHeaders: Record<string, string> = {
      "Idempotency-Key": createRequestId(),
    };

    try {
      const response = await apiRequest(
        "POST",
        "/api/tts/azure",
        { text: processedText, speaker: voiceId },
        requestHeaders,
      );
      const payload = await response.json();
      if (!payload?.audioBase64) {
        throw new Error("Microsoft Speech returned no audio for this Nigerian voice.");
      }

      const audio = new Audio(
        `data:${payload.mimeType || "audio/mpeg"};base64,${payload.audioBase64}`,
      );
      audioRef.current = audio;
      audio.onended = () => {
        if (audioRef.current === audio) audioRef.current = null;
        setIsPlaying(false);
      };
      audio.onerror = () => {
        if (audioRef.current === audio) audioRef.current = null;
        setIsPlaying(false);
      };
      await audio.play();
    } catch (error) {
      setIsPlaying(false);
      throw friendlyTtsError(error);
    }
  }, [selectedVoice, stop]);

  return {
    speak,
    stop,
    isPlaying,
    selectedVoice,
    setSelectedVoice,
    availableVoices: AVAILABLE_VOICES,
    isSpeechAvailable: true,
  };
}
