// Phase 7 Live AI: Deepgram Flux speech turns + LENORY shared chat router + Deepgram TTS speech.
import {
  createContext, useContext, useState, useCallback, useRef, useEffect,
  type ReactNode,
} from "react";
import { apiRequest, getAuthHeaders, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { getLiveAiSilenceTailBlocks } from "@/lib/liveAiAudio";
import { DEFAULT_NIGERIAN_VOICE_ID, resolveNigerianVoiceId } from "@shared/voiceCatalog";
import { getLiveAiVoiceCommand } from "@/lib/liveAiCommands";

type VoiceStatus = "idle" | "connecting" | "active" | "error";

interface VoiceCallContextValue {
  status: VoiceStatus;
  isSpeaking: boolean;
  hasGreeted: boolean;
  transcript: string;
  callDurationSeconds: number;
  error: string | null;
  activeSessionId: string | null;
  outputDevices: Array<{ deviceId: string; label: string }>;
  selectedOutputDeviceId: string;
  refreshOutputDevices: () => Promise<void>;
  setOutputDevice: (deviceId: string) => Promise<void>;
  startVoiceCall: (opts: {
    sessionId?: string | null;
    userId?: string;
    userName?: string;
    isAdmin?: boolean;
    chatHistory?: string;
    onCreditError?: (msg: string) => void;
  }) => Promise<void>;
  endVoiceCall: () => void;
  sendMidCallContext: (text: string) => void;
}

const VoiceCallContext = createContext<VoiceCallContextValue | null>(null);
const SAMPLE_RATE = 16000;
const PCM_FRAME_SAMPLES = 1280; // 80 ms at 16 kHz
const VOICE_RMS_THRESHOLD = 0.008;
const SILENCE_TAIL_MS = 4500;

function explainApiError(error: unknown, fallback: string): string {
  const raw = String((error as any)?.message || error || "");
  const colon = raw.indexOf(":");
  const possibleJson = colon >= 0 ? raw.slice(colon + 1).trim() : raw;
  try {
    const parsed = JSON.parse(possibleJson);
    return String(parsed?.message || parsed?.error || fallback);
  } catch {
    return raw.replace(/^\d+:\s*/, "").slice(0, 240) || fallback;
  }
}

function makeTurnId(): string {
  try { return crypto.randomUUID(); }
  catch { return `turn-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`; }
}

function downsampleLinear16(input: Float32Array, inputRate: number): number[] {
  const ratio = inputRate / SAMPLE_RATE;
  const length = Math.floor(input.length / ratio);
  const output = new Array<number>(length);
  for (let i = 0; i < length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.max(start + 1, Math.min(input.length, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let sample = start; sample < end; sample++) sum += input[sample] || 0;
    const value = Math.max(-1, Math.min(1, sum / Math.max(1, end - start)));
    output[i] = value < 0 ? Math.round(value * 32768) : Math.round(value * 32767);
  }
  return output;
}

export function VoiceCallProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [hasGreeted, setHasGreeted] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [callDurationSeconds, setCallDurationSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [outputDevices, setOutputDevices] = useState<Array<{ deviceId: string; label: string }>>([]);
  const [selectedOutputDeviceId, setSelectedOutputDeviceId] = useState(() => {
    try { return localStorage.getItem("lenory_live_ai_output") || "default"; }
    catch { return "default"; }
  });

  const statusRef = useRef<VoiceStatus>("idle");
  const wsRef = useRef<WebSocket | null>(null);
  const ttsWsRef = useRef<WebSocket | null>(null);
  const ttsAudioContextRef = useRef<AudioContext | null>(null);
  const ttsNextPlayTimeRef = useRef(0);
  const ttsSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const ttsHasAudioRef = useRef(false);
  const ttsFirstAudioResolveRef = useRef<((value: boolean) => void) | null>(null);
  const ttsReadyRef = useRef<Promise<void> | null>(null);
  const ttsPlaybackEnabledRef = useRef(true);
  const ttsBufferedPcmRef = useRef<ArrayBuffer[]>([]);
  const flushTtsBufferRef = useRef<(() => void) | null>(null);
  const draftAbortRef = useRef<AbortController | null>(null);
  const draftTranscriptRef = useRef("");
  const draftPromiseRef = useRef<Promise<string> | null>(null);
  const draftAnswerRef = useRef("");
  const draftTailRef = useRef("");
  const voiceSessionIdRef = useRef<string | null>(null);
  const chatSessionIdRef = useRef<string | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const mutedGainRef = useRef<GainNode | null>(null);
  const playbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const selectedOutputDeviceRef = useRef(selectedOutputDeviceId);
  const playbackUrlRef = useRef<string | null>(null);
  const turnAbortRef = useRef<AbortController | null>(null);
  const turnSequenceRef = useRef(0);
  const pendingContextRef = useRef("");
  const pendingPcmRef = useRef<number[]>([]);
  const silenceTailRef = useRef(0);
  const sendingSpeechRef = useRef(false);
  const startPromiseRef = useRef(false);

  const setVoiceStatus = useCallback((next: VoiceStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const stopPlayback = useCallback(() => {
    turnSequenceRef.current += 1;
    turnAbortRef.current?.abort();
    turnAbortRef.current = null;
    try { if (ttsWsRef.current?.readyState === WebSocket.OPEN) ttsWsRef.current.send(JSON.stringify({ type: "Interrupt" })); } catch {}
    for (const source of ttsSourcesRef.current) { try { source.stop(); } catch {} }
    ttsSourcesRef.current.clear();
    ttsBufferedPcmRef.current = [];
    if (ttsAudioContextRef.current) ttsNextPlayTimeRef.current = ttsAudioContextRef.current.currentTime + 0.025;
    const audio = playbackAudioRef.current;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute("src");
      try { audio.load(); } catch {}
      playbackAudioRef.current = null;
    }
    if (playbackUrlRef.current) {
      URL.revokeObjectURL(playbackUrlRef.current);
      playbackUrlRef.current = null;
    }
    setIsSpeaking(false);
  }, []);

  const stopMicrophone = useCallback(async () => {
    const processor = processorRef.current;
    if (processor) {
      processor.onaudioprocess = null;
      try { processor.disconnect(); } catch {}
      processorRef.current = null;
    }
    try { sourceNodeRef.current?.disconnect(); } catch {}
    sourceNodeRef.current = null;
    try { mutedGainRef.current?.disconnect(); } catch {}
    mutedGainRef.current = null;
    const stream = mediaStreamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      mediaStreamRef.current = null;
    }
    const audioContext = audioContextRef.current;
    audioContextRef.current = null;
    if (audioContext && audioContext.state !== "closed") {
      try { await audioContext.close(); } catch {}
    }
    pendingPcmRef.current = [];
    silenceTailRef.current = 0;
    sendingSpeechRef.current = false;
  }, []);

  const finishBillingSession = useCallback((sessionId: string | null) => {
    if (!sessionId) return;
    void apiRequest("POST", "/api/live-ai/voice-end", { sessionId })
      .catch((e) => console.warn("[live-ai] voice-end failed:", String(e?.message || e).slice(0, 160)));
  }, []);

  const endVoiceCall = useCallback(() => {
    const sessionId = voiceSessionIdRef.current;
    voiceSessionIdRef.current = null;
    const chatSessionId = chatSessionIdRef.current;
    chatSessionIdRef.current = null;
    const socket = wsRef.current;
    wsRef.current = null;
    if (socket && socket.readyState < WebSocket.CLOSING) {
      try { socket.close(1000, "User ended voice session"); } catch {}
    }
    const ttsSocket = ttsWsRef.current;
    ttsWsRef.current = null;
    if (ttsSocket && ttsSocket.readyState < WebSocket.CLOSING) {
      try { ttsSocket.send(JSON.stringify({ type: "Close" })); ttsSocket.close(1000, "Voice session ended"); } catch {}
    }
    ttsReadyRef.current = null;
    for (const source of ttsSourcesRef.current) { try { source.stop(); } catch {} }
    ttsSourcesRef.current.clear();
    ttsBufferedPcmRef.current = [];
    if (ttsAudioContextRef.current) {
      const ttsContext = ttsAudioContextRef.current;
      ttsAudioContextRef.current = null;
      void ttsContext.close().catch(() => {});
    }
    stopPlayback();
    void stopMicrophone();
    finishBillingSession(sessionId);
    if (chatSessionId) {
      queryClient.invalidateQueries({ queryKey: ["/api/chat/messages", chatSessionId] });
    }
    setVoiceStatus("idle");
    setActiveSessionId(null);
    setCallDurationSeconds(0);
    setTranscript("");
    setHasGreeted(false);
    setError(null);
    startPromiseRef.current = false;
  }, [finishBillingSession, setVoiceStatus, stopMicrophone, stopPlayback]);

  const refreshOutputDevices = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const devices = await navigator.mediaDevices.enumerateDevices();
      const outputs = devices
        .filter((device) => device.kind === "audiooutput")
        .map((device, index) => ({
          deviceId: device.deviceId || (index === 0 ? "default" : ""),
          label: device.label || (device.deviceId === "default" ? "System default" : `Audio output ${index + 1}`),
        }))
        .filter((device, index, all) => !!device.deviceId && all.findIndex((other) => other.deviceId === device.deviceId) === index);
      setOutputDevices(outputs);
      if (outputs.length && !outputs.some((device) => device.deviceId === selectedOutputDeviceRef.current)) {
        selectedOutputDeviceRef.current = outputs[0].deviceId;
        setSelectedOutputDeviceId(outputs[0].deviceId);
      }
    } catch (deviceError) {
      console.warn("[live-ai] Could not enumerate audio outputs:", String((deviceError as any)?.message || deviceError).slice(0, 120));
    }
  }, []);

  const setOutputDevice = useCallback(async (deviceId: string) => {
    const selected = deviceId || "default";
    selectedOutputDeviceRef.current = selected;
    setSelectedOutputDeviceId(selected);
    try { localStorage.setItem("lenory_live_ai_output", selected); } catch {}
    const ttsContext = ttsAudioContextRef.current as (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (ttsContext?.setSinkId) {
      try { await ttsContext.setSinkId(selected); } catch {}
    }
    const audio = playbackAudioRef.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (audio?.setSinkId) {
      await audio.setSinkId(selected);
    } else if (selected !== "default") {
      toast({
        title: "System audio output",
        description: "This browser cannot switch output devices directly. Select your Bluetooth device in your system or browser audio settings.",
      });
    }
  }, [toast]);

  const playSpeechResponse = useCallback(async (response: Response, signal: AbortSignal) => {
    if (!response.body) throw new Error("The speech provider returned an empty audio stream.");
    const mediaType = response.headers.get("content-type")?.split(";")[0] || "audio/mpeg";
    const canStream = typeof MediaSource !== "undefined" && MediaSource.isTypeSupported(mediaType);

    if (!canStream) {
      const blob = await response.blob();
      if (!blob.size) throw new Error("The speech provider returned no audio.");
      const url = URL.createObjectURL(blob);
      playbackUrlRef.current = url;
      const audio = new Audio(url);
      playbackAudioRef.current = audio;
      const outputId = selectedOutputDeviceRef.current;
      if ((audio as any).setSinkId) {
        try { await (audio as any).setSinkId(outputId); } catch {}
      }
      audio.onended = () => {
        if (playbackAudioRef.current === audio) playbackAudioRef.current = null;
        if (playbackUrlRef.current === url) playbackUrlRef.current = null;
        URL.revokeObjectURL(url);
        setIsSpeaking(false);
      };
      audio.onerror = () => setIsSpeaking(false);
      const finished = new Promise<void>((resolve) => {
        audio.addEventListener("ended", () => resolve(), { once: true });
        audio.addEventListener("error", () => resolve(), { once: true });
        signal.addEventListener("abort", () => resolve(), { once: true });
      });
      setIsSpeaking(true);
      await audio.play();
      await finished;
      return;
    }

    const mediaSource = new MediaSource();
    const objectUrl = URL.createObjectURL(mediaSource);
    playbackUrlRef.current = objectUrl;
    const audio = new Audio(objectUrl);
    playbackAudioRef.current = audio;
    const outputId = selectedOutputDeviceRef.current;
    if ((audio as any).setSinkId) {
      try { await (audio as any).setSinkId(outputId); } catch {}
    }
    audio.onended = () => {
      if (playbackAudioRef.current === audio) playbackAudioRef.current = null;
      setIsSpeaking(false);
    };
    audio.onerror = () => setIsSpeaking(false);
    await new Promise<void>((resolve, reject) => {
      mediaSource.addEventListener("sourceopen", () => resolve(), { once: true });
      mediaSource.addEventListener("error", () => reject(new Error("Audio playback could not be opened.")), { once: true });
    });
    if (signal.aborted) {
      if (playbackAudioRef.current === audio) playbackAudioRef.current = null;
      if (playbackUrlRef.current === objectUrl) playbackUrlRef.current = null;
      URL.revokeObjectURL(objectUrl);
      return;
    }
    const sourceBuffer = mediaSource.addSourceBuffer(mediaType);
    const append = (bytes: ArrayBuffer) => new Promise<void>((resolve, reject) => {
      const done = () => resolve();
      const failed = () => reject(new Error("Audio playback buffer failed."));
      sourceBuffer.addEventListener("updateend", done, { once: true });
      sourceBuffer.addEventListener("error", failed, { once: true });
      sourceBuffer.appendBuffer(bytes);
    });
    const reader = response.body.getReader();
    let received = false;
    const playbackFinished = new Promise<void>((resolve) => {
      audio.addEventListener("ended", () => resolve(), { once: true });
      audio.addEventListener("error", () => resolve(), { once: true });
      signal.addEventListener("abort", () => resolve(), { once: true });
    });
    try {
      setIsSpeaking(true);
      while (!signal.aborted) {
        const part = await reader.read();
        if (part.done) break;
        if (!part.value?.byteLength) continue;
        received = true;
        const bytes = part.value.buffer.slice(part.value.byteOffset, part.value.byteOffset + part.value.byteLength);
        await append(bytes);
        if (playbackAudioRef.current === audio && audio.paused) {
          try { await audio.play(); } catch {}
        }
      }
      if (!received) throw new Error("The speech provider returned no audio.");
      if (mediaSource.readyState === "open") mediaSource.endOfStream();
      if (!signal.aborted && audio.paused) {
        try { await audio.play(); } catch {}
      }
      if (!signal.aborted) await playbackFinished;
    } finally {
      try { reader.releaseLock(); } catch {}
      if (signal.aborted) {
        try { if (mediaSource.readyState === "open") mediaSource.endOfStream(); } catch {}
      }
      if (playbackAudioRef.current === audio) playbackAudioRef.current = null;
      if (playbackUrlRef.current === objectUrl) {
        playbackUrlRef.current = null;
        URL.revokeObjectURL(objectUrl);
      }
      setIsSpeaking(false);
    }
  }, []);


  const connectFluxTts = useCallback((ticket: string, sessionId: string, voice: string) => new Promise<void>((resolve, reject) => {
    const url = new URL("/ws/live-ai-flux", window.location.href);
    url.protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("ticket", ticket);
    url.searchParams.set("sessionId", sessionId);
    url.searchParams.set("mode", "tts");
    url.searchParams.set("voice", voice);
    const socket = new WebSocket(url.toString());
    socket.binaryType = "arraybuffer";
    ttsWsRef.current = socket;
    let ready = false;
    const timeout = window.setTimeout(() => {
      if (!ready) {
        try { socket.close(); } catch {}
        reject(new Error("Live speech output timed out while connecting."));
      }
    }, 12000);

    const playPcm = async (raw: ArrayBuffer) => {
      if (!raw.byteLength || raw.byteLength < 2) return;
      if (!ttsPlaybackEnabledRef.current) {
        ttsBufferedPcmRef.current.push(raw.slice(0));
        ttsHasAudioRef.current = true;
        if (ttsFirstAudioResolveRef.current) {
          ttsFirstAudioResolveRef.current(true);
          ttsFirstAudioResolveRef.current = null;
        }
        return;
      }
      const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextCtor) throw new Error("This browser cannot play streamed voice audio.");
      let context = ttsAudioContextRef.current;
      if (!context || context.state === "closed") {
        context = new AudioContextCtor({ sampleRate: 24000 });
        ttsAudioContextRef.current = context;
        const sinkContext = context as AudioContext & { setSinkId?: (id: string) => Promise<void> };
        if (sinkContext.setSinkId && selectedOutputDeviceRef.current !== "default") {
          try { await sinkContext.setSinkId(selectedOutputDeviceRef.current); } catch {}
        }
      }
      if (context.state === "suspended") await context.resume();
      const samples = new Int16Array(raw, 0, Math.floor(raw.byteLength / 2));
      const audioBuffer = context.createBuffer(1, samples.length, 24000);
      const channel = audioBuffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) channel[i] = samples[i] / (samples[i] < 0 ? 32768 : 32767);
      const source = context.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(context.destination);
      const startAt = Math.max(context.currentTime + 0.025, ttsNextPlayTimeRef.current);
      ttsNextPlayTimeRef.current = startAt + audioBuffer.duration;
      ttsSourcesRef.current.add(source);
      source.onended = () => {
        ttsSourcesRef.current.delete(source);
        if (ttsSourcesRef.current.size === 0 && context.currentTime >= ttsNextPlayTimeRef.current - 0.08) setIsSpeaking(false);
      };
      ttsHasAudioRef.current = true;
      if (ttsFirstAudioResolveRef.current) {
        ttsFirstAudioResolveRef.current(true);
        ttsFirstAudioResolveRef.current = null;
      }
      setIsSpeaking(true);
      source.start(startAt);
    };

    flushTtsBufferRef.current = () => {
      ttsPlaybackEnabledRef.current = true;
      const buffered = ttsBufferedPcmRef.current.splice(0);
      for (const frame of buffered) {
        void playPcm(frame).catch((e) => setError(String(e?.message || "Could not play buffered voice audio.")));
      }
    };

    socket.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        void playPcm(event.data).catch((e) => setError(String(e?.message || "Could not play streamed voice audio.")));
        return;
      }
      if (event.data instanceof Blob) {
        void event.data.arrayBuffer().then(playPcm).catch(() => {});
        return;
      }
      let message: any;
      try { message = JSON.parse(String(event.data)); } catch { return; }
      if (message?.type === "ready" && !ready) {
        ready = true;
        window.clearTimeout(timeout);
        resolve();
      } else if (message?.type === "error") {
        const detail = String(message.message || "Flux speech output failed.");
        if (!ready) {
          window.clearTimeout(timeout);
          reject(new Error(detail));
        } else {
          setError(detail);
        }
      }
    };
    socket.onerror = () => {
      window.clearTimeout(timeout);
      if (!ready) reject(new Error("Could not connect to streamed voice output."));
    };
    socket.onclose = () => {
      if (!ready) {
        window.clearTimeout(timeout);
        reject(new Error("Streamed voice output closed before it was ready."));
      }
    };
  }), []);

  const sendFluxTtsText = useCallback((text: string) => {
    const cleaned = String(text || "").trim();
    const socket = ttsWsRef.current;
    if (!cleaned || !socket || socket.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify({ type: "Speak", text: cleaned }));
    return true;
  }, []);

  const flushFluxTts = useCallback(() => {
    const socket = ttsWsRef.current;
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "Flush" }));
  }, []);

  const waitForFluxAudio = useCallback((signal: AbortSignal, timeoutMs = 10000) => {
    if (ttsHasAudioRef.current) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      if (signal.aborted) return resolve(false);
      const done = (value: boolean) => {
        window.clearTimeout(timer);
        if (ttsFirstAudioResolveRef.current === done) ttsFirstAudioResolveRef.current = null;
        resolve(value);
      };
      const timer = window.setTimeout(() => done(false), timeoutMs);
      ttsFirstAudioResolveRef.current = done;
      signal.addEventListener("abort", () => done(false), { once: true });
    });
  }, []);


  const cancelSpeculativeDraft = useCallback(() => {
    draftAbortRef.current?.abort();
    draftAbortRef.current = null;
    draftPromiseRef.current = null;
    draftTranscriptRef.current = "";
    draftAnswerRef.current = "";
    draftTailRef.current = "";
    stopPlayback();
    ttsPlaybackEnabledRef.current = true;
    ttsBufferedPcmRef.current = [];
  }, [stopPlayback]);

  const startSpeculativeDraft = useCallback((transcript: string) => {
    const text = String(transcript || "").trim();
    const voiceSessionId = voiceSessionIdRef.current;
    const chatSessionId = chatSessionIdRef.current;
    if (!text || !voiceSessionId || !chatSessionId) return null;
    if (draftTranscriptRef.current === text && draftPromiseRef.current) return draftPromiseRef.current;
    draftAbortRef.current?.abort();
    draftAnswerRef.current = "";
    draftTailRef.current = "";
    draftTranscriptRef.current = text;
    ttsHasAudioRef.current = false;
    ttsPlaybackEnabledRef.current = false;
    ttsBufferedPcmRef.current = [];
    const controller = new AbortController();
    draftAbortRef.current = controller;
    const promise = (async () => {
      if (ttsReadyRef.current) await ttsReadyRef.current;
      const response = await fetch("/api/live-ai/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...await getAuthHeaders() },
        credentials: "include",
        signal: controller.signal,
        body: JSON.stringify({ sessionId: voiceSessionId, chatSessionId, transcript: text }),
      });
      if (!response.ok || !response.body) throw new Error("Could not prepare the early voice response.");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finalAnswer = "";
      try {
        while (!controller.signal.aborted) {
          const part = await reader.read();
          if (part.done) break;
          buffer += decoder.decode(part.value, { stream: true });
          const frames = buffer.split(/\\r?\\n\\r?\\n/);
          buffer = frames.pop() || "";
          for (const frame of frames) {
            const data = frame.split(/\\r?\\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("\\n");
            if (!data) continue;
            let event: any;
            try { event = JSON.parse(data); } catch { continue; }
            if (event.type === "token") {
              const token = String(event.token || "");
              draftAnswerRef.current += token;
              draftTailRef.current += token;
              let match: RegExpMatchArray | null;
              while ((match = draftTailRef.current.match(/^([\\s\\S]*?[.!?][)"'’”\\]]*)(?:\\s+|$)/))) {
                const sentence = String(match[1] || "").trim();
                draftTailRef.current = draftTailRef.current.slice(match[0].length);
                if (sentence) sendFluxTtsText(sentence);
              }
            } else if (event.type === "done") {
              finalAnswer = String(event.answer || draftAnswerRef.current).trim();
            } else if (event.type === "error") {
              throw new Error(String(event.message || "Early voice generation failed."));
            }
          }
        }
      } finally {
        try { reader.releaseLock(); } catch {}
      }
      if (controller.signal.aborted) throw new DOMException("Draft cancelled", "AbortError");
      finalAnswer = finalAnswer || draftAnswerRef.current.trim();
      if (!finalAnswer) throw new Error("The early voice response was empty.");
      const streamedFinal = draftAnswerRef.current.trim().replace(/\\s+/g, " ");
      if (streamedFinal && finalAnswer.replace(/\\s+/g, " ") !== streamedFinal) {
        throw new Error("The speculative response changed after streaming began.");
      }
      return finalAnswer;
    })();
    draftPromiseRef.current = promise;
    return promise;
  }, [sendFluxTtsText]);

  const processVoiceTurn = useCallback(async (spokenText: string, preparedAnswer?: string) => {
    const content = spokenText.trim();
    const voiceSessionId = voiceSessionIdRef.current;
    const chatSessionId = chatSessionIdRef.current;
    if (!content || !voiceSessionId || !chatSessionId) return;

    if (!preparedAnswer) {
      stopPlayback();
      ttsHasAudioRef.current = false;
      ttsPlaybackEnabledRef.current = true;
      ttsBufferedPcmRef.current = [];
    }
    const sequence = ++turnSequenceRef.current;
    const controller = new AbortController();
    turnAbortRef.current = controller;
    const turnId = makeTurnId();
    const extraContext = pendingContextRef.current;
    pendingContextRef.current = "";

    try {
      if (ttsReadyRef.current) await ttsReadyRef.current;
      if (!ttsWsRef.current || ttsWsRef.current.readyState !== WebSocket.OPEN) {
        throw new Error("Live speech output is disconnected. Please reconnect.");
      }

      let answer = "";
      if (preparedAnswer) {
        answer = preparedAnswer.trim();
        const commitDraft = await fetch("/api/live-ai/commit-draft", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...await getAuthHeaders() },
          credentials: "include",
          signal: controller.signal,
          body: JSON.stringify({ sessionId: voiceSessionId, chatSessionId, turnId, transcript: content, answer }),
        });
        const committed = await commitDraft.json().catch(() => ({}));
        if (!commitDraft.ok || committed.voiceTurnProcessed !== true) {
          throw new Error(committed.message || "Could not save the prepared voice reply.");
        }
        if (draftTailRef.current.trim()) sendFluxTtsText(draftTailRef.current.trim());
        draftTailRef.current = "";
        flushFluxTts();
        flushTtsBufferRef.current?.();
        draftAbortRef.current = null;
        draftPromiseRef.current = null;
        draftTranscriptRef.current = "";
        draftAnswerRef.current = "";
      } else {
        const chatResponse = await fetch("/api/chat/send", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...await getAuthHeaders() },
          credentials: "include",
          signal: controller.signal,
          body: JSON.stringify({
            content,
            sessionId: chatSessionId,
            stream: true,
            liveAiSessionId: voiceSessionId,
            liveAiTurnId: turnId,
            context: extraContext || undefined,
            autoLearn: true,
          }),
        });
        if (!chatResponse.ok || !chatResponse.body) {
          const detail = await chatResponse.text().catch(() => "");
          let message = "LENORY could not process that voice turn. Please try again.";
          try { message = JSON.parse(detail)?.message || JSON.parse(detail)?.error || message; } catch {}
          throw new Error(message);
        }

        const reader = chatResponse.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let streamedText = "";
        let sentenceBuffer = "";
        let finalPayload: any = null;
        let streamError: string | null = null;
        const queueCompleteSentences = (incoming: string) => {
          sentenceBuffer += incoming;
          let match: RegExpMatchArray | null;
          while ((match = sentenceBuffer.match(/^([\\s\\S]*?[.!?][)"'’”\\]]*)(?:\\s+|$)/))) {
            const sentence = String(match[1] || "").trim();
            sentenceBuffer = sentenceBuffer.slice(match[0].length);
            if (sentence) sendFluxTtsText(sentence);
          }
        };

        while (!controller.signal.aborted) {
          const part = await reader.read();
          if (part.done) break;
          buffer += decoder.decode(part.value, { stream: true });
          const frames = buffer.split(/\\r?\\n\\r?\\n/);
          buffer = frames.pop() || "";
          for (const frame of frames) {
            const data = frame.split(/\\r?\\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("\\n");
            if (!data) continue;
            let event: any;
            try { event = JSON.parse(data); } catch { continue; }
            if (event.type === "token") {
              const token = String(event.token || "");
              streamedText += token;
              queueCompleteSentences(token);
            }
            if (event.type === "done") finalPayload = event;
            if (event.type === "error") streamError = String(event.message || "LENORY could not finish the response.");
          }
        }
        try { reader.releaseLock(); } catch {}
        if (controller.signal.aborted || sequence !== turnSequenceRef.current) return;
        if (streamError) throw new Error(streamError);
        answer = String(finalPayload?.message || streamedText).trim();
        if (!finalPayload || !answer) throw new Error("LENORY did not return a complete voice response.");
        if (finalPayload.voiceTurnProcessed !== true) {
          throw new Error("LENORY could not complete and record this voice turn. No voice-turn credit was charged.");
        }
        if (!streamedText) sentenceBuffer = answer;
        if (sentenceBuffer.trim()) sendFluxTtsText(sentenceBuffer.trim());
        flushFluxTts();
      }

      if (!answer) throw new Error("LENORY returned an empty voice response.");
      const audioStarted = await waitForFluxAudio(controller.signal);
      if (!audioStarted || controller.signal.aborted || sequence !== turnSequenceRef.current) {
        throw new Error("Flux did not return speech audio. No voice-turn credits were charged.");
      }

      const billResponse = await fetch("/api/live-ai/turn", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...await getAuthHeaders() },
        credentials: "include",
        signal: controller.signal,
        body: JSON.stringify({ sessionId: voiceSessionId, turnId }),
      });
      const billData = await billResponse.json().catch(() => ({}));
      if (billResponse.status === 402) {
        toast({ title: "Voice credits are low", description: "More credits are needed to continue Live AI.", variant: "destructive" });
        endVoiceCall();
        return;
      }
      if (!billResponse.ok) throw new Error(billData?.message || "Could not validate the voice turn charge.");

      const commitResponse = await fetch("/api/live-ai/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...await getAuthHeaders() },
        credentials: "include",
        signal: controller.signal,
        body: JSON.stringify({ sessionId: voiceSessionId, turnId, text: answer, commitOnly: true }),
      });
      const commitData = await commitResponse.json().catch(() => ({}));
      if (!commitResponse.ok) throw new Error(commitData?.message || "Could not commit the voice turn charge.");
      if (sequence !== turnSequenceRef.current || controller.signal.aborted) return;

      setHasGreeted(true);
      queryClient.invalidateQueries({ queryKey: ["/api/chat/messages", chatSessionId] });
    } catch (turnError: any) {
      if (turnError?.name === "AbortError" || controller.signal.aborted) return;
      // Do not keep playing a reply if persistence or billing could not be confirmed.
      stopPlayback();
      ttsPlaybackEnabledRef.current = true;
      ttsBufferedPcmRef.current = [];
      draftAbortRef.current = null;
      draftPromiseRef.current = null;
      draftTranscriptRef.current = "";
      draftAnswerRef.current = "";
      draftTailRef.current = "";
      const message = String(turnError?.message || "Voice processing failed. Please try again.").slice(0, 220);
      setError(message);
      toast({ title: "Live AI", description: message, variant: "destructive" });
    } finally {
      if (turnAbortRef.current === controller) turnAbortRef.current = null;
    }
  }, [endVoiceCall, flushFluxTts, sendFluxTtsText, stopPlayback, toast, waitForFluxAudio]);

  const startMicrophonePipeline = useCallback((stream: MediaStream, socket: WebSocket) => {
    const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextCtor) throw new Error("This browser does not support live audio.");
    const audioContext: AudioContext = new AudioContextCtor();
    audioContextRef.current = audioContext;
    void audioContext.resume();

    const source = audioContext.createMediaStreamSource(stream);
    const processor = audioContext.createScriptProcessor(4096, 1, 1);
    const mutedGain = audioContext.createGain();
    mutedGain.gain.value = 0;
    source.connect(processor);
    processor.connect(mutedGain);
    mutedGain.connect(audioContext.destination);
    sourceNodeRef.current = source;
    processorRef.current = processor;
    mutedGainRef.current = mutedGain;
    pendingPcmRef.current = [];
    silenceTailRef.current = 0;
    sendingSpeechRef.current = false;

    processor.onaudioprocess = (event) => {
      if (socket.readyState !== WebSocket.OPEN) return;
      const input = event.inputBuffer.getChannelData(0);
      let energy = 0;
      for (let i = 0; i < input.length; i++) energy += input[i] * input[i];
      const rms = Math.sqrt(energy / Math.max(1, input.length));
      const voiced = rms >= VOICE_RMS_THRESHOLD;
      if (voiced) {
        sendingSpeechRef.current = true;
        silenceTailRef.current = getLiveAiSilenceTailBlocks(audioContext.sampleRate, input.length, SILENCE_TAIL_MS);
      } else if (sendingSpeechRef.current && silenceTailRef.current > 0) {
        silenceTailRef.current -= 1;
      } else {
        sendingSpeechRef.current = false;
        pendingPcmRef.current = [];
        return; // No background/silence audio is sent to Deepgram.
      }

      const downsampled = voiced
        ? downsampleLinear16(input, audioContext.sampleRate)
        : new Array<number>(Math.floor(input.length * SAMPLE_RATE / audioContext.sampleRate)).fill(0);
      const queue = pendingPcmRef.current;
      for (const value of downsampled) queue.push(value);
      while (queue.length >= PCM_FRAME_SAMPLES) {
        const frame = queue.splice(0, PCM_FRAME_SAMPLES);
        const pcm = new Int16Array(frame);
        socket.send(pcm.buffer);
      }
      if (!voiced && silenceTailRef.current === 0 && queue.length > 0) {
        while (queue.length < PCM_FRAME_SAMPLES) queue.push(0);
        socket.send(new Int16Array(queue.splice(0, PCM_FRAME_SAMPLES)).buffer);
        pendingPcmRef.current = [];
        sendingSpeechRef.current = false;
      }
    };
  }, []);

  const startVoiceCall = useCallback(async (opts: {
    sessionId?: string | null; userId?: string; userName?: string; isAdmin?: boolean;
    chatHistory?: string; onCreditError?: (msg: string) => void;
  }) => {
    if (startPromiseRef.current || statusRef.current === "connecting" || statusRef.current === "active") return;
    startPromiseRef.current = true;
    setVoiceStatus("connecting");
    setError(null);
    setHasGreeted(false);
    setCallDurationSeconds(0);
    setTranscript("");

    let voiceSessionId: string | null = null;
    let ws: WebSocket | null = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Microphone access is unavailable. Open LENORY in a secure browser tab and allow microphone access.");
      }
      // Create/resume output audio inside the start gesture so mobile browsers do not block the first frame.
      const TtsAudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
      if (!TtsAudioContextCtor) throw new Error("This browser cannot play live voice audio.");
      if (!ttsAudioContextRef.current || ttsAudioContextRef.current.state === "closed") {
        ttsAudioContextRef.current = new TtsAudioContextCtor({ sampleRate: 24000 });
      }
      if (ttsAudioContextRef.current.state === "suspended") await ttsAudioContextRef.current.resume();

      // Ask for microphone permission before consuming a voice-session trial.
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      mediaStreamRef.current = stream;
      await refreshOutputDevices();

      let chatSessionId = opts.sessionId || null;
      if (!chatSessionId) {
        const created = await apiRequest("POST", "/api/chat/sessions", { title: "Live AI Voice", mode: "chat" });
        const data = await created.json();
        chatSessionId = String(data?.id || "");
      }
      if (!chatSessionId) throw new Error("LENORY could not create a chat session for this voice call.");
      chatSessionIdRef.current = chatSessionId;
      setActiveSessionId(chatSessionId);

      const started = await apiRequest("POST", "/api/live-ai/voice-start", {});
      const billingSession = await started.json();
      voiceSessionId = String(billingSession?.id || "");
      if (!voiceSessionId) throw new Error("The Live AI server did not return a voice session.");
      voiceSessionIdRef.current = voiceSessionId;

      const ticketResponse = await apiRequest("POST", "/api/live-ai/ws-ticket", { sessionId: voiceSessionId });
      const ticketData = await ticketResponse.json();
      if (!ticketData?.ticket) throw new Error("The voice connection could not be authenticated.");

      const voiceId = resolveNigerianVoiceId(typeof window !== "undefined" ? localStorage.getItem("lenory_default_voice") || localStorage.getItem("selectedVoice") || DEFAULT_NIGERIAN_VOICE_ID : DEFAULT_NIGERIAN_VOICE_ID);
      ttsHasAudioRef.current = false;
      ttsReadyRef.current = connectFluxTts(String(ticketData.ticket), voiceSessionId, voiceId);
      await ttsReadyRef.current;

      const wsUrl = new URL("/ws/live-ai-flux", window.location.href);
      wsUrl.protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      wsUrl.searchParams.set("ticket", ticketData.ticket);
      wsUrl.searchParams.set("sessionId", voiceSessionId);
      ws = new WebSocket(wsUrl.toString());
      wsRef.current = ws;

      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error("Live speech connection timed out. Please try again.")), 15_000);
        let ready = false;
        ws!.onmessage = (event) => {
          let message: any;
          try { message = JSON.parse(String(event.data)); } catch { return; }
          if (message?.type === "ready" && !ready) {
            ready = true;
            window.clearTimeout(timeout);
            try {
              startMicrophonePipeline(stream, ws!);
              setVoiceStatus("active");
              resolve();
            } catch (err) {
              reject(err);
            }
            return;
          }
          if (message?.type === "error") {
            const detail = String(message.message || "Live speech could not connect.");
            setError(detail);
            if (!ready) {
              window.clearTimeout(timeout);
              reject(new Error(detail));
            } else {
              toast({ title: "Live AI connection", description: detail, variant: "destructive" });
              endVoiceCall();
            }
            return;
          }
          if (message?.type === "TurnInfo") {
            const eventName = String(message.event || "");
            const eventTranscript = String(message.transcript || "").trim();
            if (eventName === "StartOfTurn") {
              // Flux's own turn boundary is the barge-in signal.
              cancelSpeculativeDraft();
              setTranscript(eventTranscript);
            } else if (eventName === "Update") {
              if (eventTranscript) setTranscript(eventTranscript);
            } else if (eventName === "EagerEndOfTurn") {
              if (eventTranscript) {
                setTranscript(eventTranscript);
                void startSpeculativeDraft(eventTranscript)?.catch((draftError: any) => {
                  if (draftError?.name !== "AbortError") console.warn("[live-ai] speculative draft failed:", String(draftError?.message || draftError).slice(0, 120));
                });
              }
            } else if (eventName === "TurnResumed") {
              // The user continued speaking; discard the speculative answer and audio.
              cancelSpeculativeDraft();
            } else if (eventName === "EndOfTurn") {
              const finalTranscript = eventTranscript;
              if (finalTranscript) {
                setTranscript(finalTranscript);
                const command = getLiveAiVoiceCommand(finalTranscript);
                if (command === "end_call") {
                  endVoiceCall();
                  toast({ title: "Live AI", description: "Call ended by voice command." });
                  return;
                }
                if (command === "stop_speaking") {
                  cancelSpeculativeDraft();
                  return;
                }
                if (draftTranscriptRef.current === finalTranscript && draftPromiseRef.current) {
                  const prepared = draftPromiseRef.current;
                  void prepared.then(
                    (answer) => {
                      if (draftTranscriptRef.current === finalTranscript) void processVoiceTurn(finalTranscript, answer);
                    },
                    () => {
                      if (draftTranscriptRef.current === finalTranscript) {
                        cancelSpeculativeDraft();
                        void processVoiceTurn(finalTranscript);
                      }
                    },
                  );
                } else {
                  cancelSpeculativeDraft();
                  void processVoiceTurn(finalTranscript);
                }
              }
            }
          }
          if (message?.type === "provider_closed" && statusRef.current === "active") {
            const detail = "The speech-recognition connection ended. Please reconnect.";
            endVoiceCall();
            setError(detail);
            setVoiceStatus("error");
          }
        };
        ws!.onerror = () => {
          window.clearTimeout(timeout);
          reject(new Error("The live speech connection failed. Please try again."));
        };
        ws!.onclose = () => {
          if (!ready && statusRef.current === "connecting") {
            window.clearTimeout(timeout);
            reject(new Error("The live speech connection closed before it was ready."));
          } else if (statusRef.current === "active") {
            const detail = "The live speech connection was closed. Please reconnect.";
            endVoiceCall();
            setError(detail);
            setVoiceStatus("error");
          }
        };
      });
    } catch (startError: any) {
      const message = explainApiError(startError, "Could not start Live AI.");
      setError(message);
      setVoiceStatus("error");
      if (ws && ws.readyState < WebSocket.CLOSING) {
        try { ws.close(1000, "Startup failed"); } catch {}
      }
      const failedTtsSocket = ttsWsRef.current;
      ttsWsRef.current = null;
      ttsReadyRef.current = null;
      if (failedTtsSocket && failedTtsSocket.readyState < WebSocket.CLOSING) {
        try { failedTtsSocket.close(1000, "Voice startup failed"); } catch {}
      }
      if (ttsAudioContextRef.current) {
        const failedContext = ttsAudioContextRef.current;
        ttsAudioContextRef.current = null;
        void failedContext.close().catch(() => {});
      }
      if (voiceSessionId) finishBillingSession(voiceSessionId);
      voiceSessionIdRef.current = null;
      chatSessionIdRef.current = null;
      wsRef.current = null;
      setActiveSessionId(null);
      setCallDurationSeconds(0);
      await stopMicrophone();
      if (opts.onCreditError) opts.onCreditError(message);
      else toast({ title: "Could not start Live AI", description: message, variant: "destructive" });
    } finally {
      startPromiseRef.current = false;
    }
  }, [cancelSpeculativeDraft, connectFluxTts, endVoiceCall, finishBillingSession, processVoiceTurn, refreshOutputDevices, setVoiceStatus, startMicrophonePipeline, startSpeculativeDraft, stopMicrophone, stopPlayback, toast]);

  const sendMidCallContext = useCallback((text: string) => {
    const cleaned = String(text || "").trim().slice(0, 12_000);
    if (!cleaned) return;
    pendingContextRef.current = [pendingContextRef.current, cleaned].filter(Boolean).join("\n\n");
  }, []);

  useEffect(() => {
    if (status !== "active") return;
    const timer = window.setInterval(() => setCallDurationSeconds((seconds) => seconds + 1), 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  useEffect(() => () => {
    const socket = wsRef.current;
    if (socket && socket.readyState < WebSocket.CLOSING) {
      try { socket.close(1000, "Voice provider unmounted"); } catch {}
    }
    const ttsSocket = ttsWsRef.current;
    if (ttsSocket && ttsSocket.readyState < WebSocket.CLOSING) {
      try { ttsSocket.close(1000, "Voice provider unmounted"); } catch {}
    }
    draftAbortRef.current?.abort();
    for (const source of ttsSourcesRef.current) { try { source.stop(); } catch {} }
    ttsSourcesRef.current.clear();
    if (ttsAudioContextRef.current) void ttsAudioContextRef.current.close().catch(() => {});
    stopPlayback();
    void stopMicrophone();
    finishBillingSession(voiceSessionIdRef.current);
  }, [finishBillingSession, stopMicrophone, stopPlayback]);

  return (
    <VoiceCallContext.Provider value={{
      status, isSpeaking, hasGreeted, transcript, callDurationSeconds, error,
      activeSessionId, outputDevices, selectedOutputDeviceId, refreshOutputDevices, setOutputDevice,
      startVoiceCall, endVoiceCall, sendMidCallContext,
    }}>
      {children}
    </VoiceCallContext.Provider>
  );
}

export function useVoiceCall() {
  const ctx = useContext(VoiceCallContext);
  if (!ctx) throw new Error("useVoiceCall must be used within a VoiceCallProvider");
  return ctx;
}
