// Phase 7 Live AI: Deepgram Flux speech recognition + LENORY shared chat router + Deepgram TTS speech.
import {
  createContext, useContext, useState, useCallback, useRef, useEffect,
  type ReactNode,
} from "react";
import { apiRequest, getAuthHeaders, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { downsampleToPcm16 } from "@/lib/liveAiAudio";
import { DEFAULT_NIGERIAN_VOICE_ID, resolveNigerianVoiceId } from "@shared/voiceCatalog";
import { getLiveAiVoiceCommand } from "@/lib/liveAiCommands";
import { normalizeLiveAiText, parseLiveAiSseChunk, parseLiveAiSseFinal, takeLiveAiSentences } from "@/lib/liveAiSse";

type VoiceStatus = "idle" | "connecting" | "active" | "error";

interface VoiceCallContextValue {
  status: VoiceStatus;
  paidMode: boolean;
  setPaidMode: (on: boolean) => void;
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
  const ttsWsRef = useRef<WebSocket | null>(null);
  const ttsAudioContextRef = useRef<AudioContext | null>(null);
  const ttsNextPlayTimeRef = useRef(0);
  const ttsSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const ttsPlaybackStartedAtRef = useRef<number | null>(null);
  const ttsLastInterruptOffsetRef = useRef(-1);
  const ttsHasAudioRef = useRef(false);
  const ttsFirstAudioResolveRef = useRef<((value: boolean) => void) | null>(null);
  const ttsReadyRef = useRef<Promise<void> | null>(null);
  const ttsPlaybackEnabledRef = useRef(true);
  const ttsBufferedPcmRef = useRef<ArrayBuffer[]>([]);
  const ttsPendingTextRef = useRef<string[]>([]);
  const ttsFlushRequestedRef = useRef(false);
  const flushTtsBufferRef = useRef<(() => void) | null>(null);
  const draftAbortRef = useRef<AbortController | null>(null);
  const draftTranscriptRef = useRef("");
  const draftPromiseRef = useRef<Promise<string> | null>(null);
  const draftAnswerRef = useRef("");
  const draftTailRef = useRef("");
  const paidModeRef = useRef(false);
  const [paidMode, setPaidModeState] = useState(false);
  const setPaidMode = useCallback((on: boolean) => { paidModeRef.current = on; setPaidModeState(on); }, []);
  const sttWsRef = useRef<WebSocket | null>(null);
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
  const lastVoiceTurnRef = useRef<{ sessionId: string; transcript: string; startedAt: number } | null>(null);
  const pendingContextRef = useRef("");
  const startPromiseRef = useRef(false);

  const setVoiceStatus = useCallback((next: VoiceStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const stopPlayback = useCallback(() => {
    turnSequenceRef.current += 1;
    turnAbortRef.current?.abort();
    turnAbortRef.current = null;
    try {
      if (ttsWsRef.current?.readyState === WebSocket.OPEN) {
        const context = ttsAudioContextRef.current;
        const playbackStart = ttsPlaybackStartedAtRef.current;
        const playedMs = context && playbackStart !== null ? Math.max(0, Math.floor((context.currentTime - playbackStart) * 1000)) : 0;
        const playbackOffset = Math.max(ttsLastInterruptOffsetRef.current + 1, playedMs);
        ttsLastInterruptOffsetRef.current = playbackOffset;
        ttsWsRef.current.send(JSON.stringify({ type: "Interrupt", playback_offset: { type: "time_ms", value: playbackOffset } }));
      }
    } catch {}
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
    const stt = sttWsRef.current;
    sttWsRef.current = null;
    try { stt?.close(1000); } catch {}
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

  const connectFluxTts = useCallback((ticket: string, sessionId: string, voice: string) => new Promise<void>((resolve, reject) => {
    const url = new URL("/ws/live-ai-tts", window.location.href);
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
      if (ttsPlaybackStartedAtRef.current === null) ttsPlaybackStartedAtRef.current = startAt;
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
        // Send any first sentences that arrived while TTS was still opening.
        for (const pendingText of ttsPendingTextRef.current.splice(0)) {
          socket.send(JSON.stringify({ type: "Speak", text: pendingText + " " }));
        }
        if (ttsFlushRequestedRef.current) {
          socket.send(JSON.stringify({ type: "Flush" }));
          ttsFlushRequestedRef.current = false;
        }
        resolve();
      } else if (message?.type === "SpeechInterrupted") {
        const spoken = String(message.text_spoken || "").trim();
        if (spoken) pendingContextRef.current = [pendingContextRef.current, "The previous spoken reply was interrupted after this text: " + spoken].filter(Boolean).join("\n\n");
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
    if (!cleaned) return false;
    if (!socket || socket.readyState === WebSocket.CONNECTING) {
      ttsPendingTextRef.current.push(cleaned);
      return true;
    }
    if (socket.readyState !== WebSocket.OPEN) return false;
    // Flux concatenates Speak messages verbatim; preserve sentence spacing across chunks.
    socket.send(JSON.stringify({ type: "Speak", text: cleaned + " " }));
    return true;
  }, []);

  const flushFluxTts = useCallback(() => {
    const socket = ttsWsRef.current;
    if (socket?.readyState === WebSocket.OPEN) {
      for (const pendingText of ttsPendingTextRef.current.splice(0)) {
        socket.send(JSON.stringify({ type: "Speak", text: pendingText + " " }));
      }
      socket.send(JSON.stringify({ type: "Flush" }));
    } else if (socket?.readyState === WebSocket.CONNECTING) {
      ttsFlushRequestedRef.current = true;
    }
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
    ttsPendingTextRef.current = [];
    ttsFlushRequestedRef.current = false;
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
      // Begin model generation immediately; the TTS queue will hold sentence
      // chunks until the parallel speech-output connection becomes ready.
      const response = await fetch("/api/live-ai/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...await getAuthHeaders() },
        credentials: "include",
        signal: controller.signal,
        body: JSON.stringify({ sessionId: voiceSessionId, chatSessionId, transcript: text, context: pendingContextRef.current || undefined }),
      });
      if (!response.ok || !response.body) throw new Error("Could not prepare the early voice response.");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finalAnswer = "";
      const handleEvent = (event: any) => {
        if (event.type === "token") {
          const token = String(event.token || "");
          draftAnswerRef.current += token;
          draftTailRef.current += token;
          const split = takeLiveAiSentences(draftTailRef.current);
          draftTailRef.current = split.remainder;
          for (const sentence of split.sentences) sendFluxTtsText(sentence);
        } else if (event.type === "done") {
          finalAnswer = String(event.answer || draftAnswerRef.current).trim();
        } else if (event.type === "error") {
          throw new Error(String(event.message || "Early voice generation failed."));
        }
      };
      try {
        while (!controller.signal.aborted) {
          const part = await reader.read();
          if (part.done) break;
          const parsed = parseLiveAiSseChunk(buffer, decoder.decode(part.value, { stream: true }));
          buffer = parsed.buffer;
          for (const event of parsed.events) handleEvent(event);
        }
        for (const event of parseLiveAiSseFinal(buffer)) handleEvent(event);
      } finally {
        try { reader.releaseLock(); } catch {}
      }
      if (controller.signal.aborted) throw new DOMException("Draft cancelled", "AbortError");
      finalAnswer = finalAnswer || draftAnswerRef.current.trim();
      if (!finalAnswer) throw new Error("The early voice response was empty.");
      if (!draftAnswerRef.current.trim()) draftTailRef.current = finalAnswer;
      const streamedFinal = normalizeLiveAiText(draftAnswerRef.current);
      if (streamedFinal && normalizeLiveAiText(finalAnswer) !== streamedFinal) {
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
    const previousTurn = lastVoiceTurnRef.current;
    const now = Date.now();
    if (
      previousTurn &&
      previousTurn.sessionId === voiceSessionId &&
      previousTurn.transcript === content &&
      now - previousTurn.startedAt < 1800
    ) return;
    lastVoiceTurnRef.current = { sessionId: voiceSessionId, transcript: content, startedAt: now };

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
      let answer = "";
      if (preparedAnswer) {
        // Prepared replies already streamed first sentences into a queue. Wait
        // for TTS only when committing the completed answer and releasing audio.
        if (ttsReadyRef.current) await ttsReadyRef.current;
        if (!ttsWsRef.current || ttsWsRef.current.readyState !== WebSocket.OPEN) {
          throw new Error("Live speech output is disconnected. Please reconnect.");
        }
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
            model: paidModeRef.current ? "lenory-vision" : "lenory-fast",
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
          const split = takeLiveAiSentences(sentenceBuffer + incoming);
          sentenceBuffer = split.remainder;
          for (const sentence of split.sentences) sendFluxTtsText(sentence);
        };
        const handleEvent = (event: any) => {
          if (event.type === "token") {
            const token = String(event.token || "");
            streamedText += token;
            queueCompleteSentences(token);
          } else if (event.type === "done") {
            finalPayload = event;
          } else if (event.type === "error") {
            streamError = String(event.message || "LENORY could not finish the response.");
          }
        };

        try {
          while (!controller.signal.aborted) {
            const part = await reader.read();
            if (part.done) break;
            const parsed = parseLiveAiSseChunk(buffer, decoder.decode(part.value, { stream: true }));
            buffer = parsed.buffer;
            for (const event of parsed.events) handleEvent(event);
          }
          for (const event of parseLiveAiSseFinal(buffer)) handleEvent(event);
        } finally {
          try { reader.releaseLock(); } catch {}
        }
        if (controller.signal.aborted || sequence !== turnSequenceRef.current) return;
        if (streamError) throw new Error(streamError);
        answer = String(finalPayload?.message || streamedText).trim();
        if (!finalPayload || !answer) throw new Error("LENORY did not return a complete voice response.");
        if (finalPayload.voiceTurnProcessed !== true) {
          throw new Error("LENORY could not complete and record this voice turn. No voice-turn credit was charged.");
        }
        if (ttsReadyRef.current) await ttsReadyRef.current;
        if (!ttsWsRef.current || ttsWsRef.current.readyState !== WebSocket.OPEN) {
          throw new Error("Live speech output is disconnected. Please reconnect.");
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

  const connectFluxStt = useCallback((stream: MediaStream, sessionId: string, ticket: string) => new Promise<void>((resolve, reject) => {
    const url = new URL("/ws/live-ai-stt", window.location.href);
    url.protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("ticket", ticket);
    url.searchParams.set("sessionId", sessionId);
    const socket = new WebSocket(url.toString());
    sttWsRef.current = socket;
    let ready = false;
    const timeout = window.setTimeout(() => socket.close(), 12000);

    const startCapture = () => {
      const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
      const audioContext: AudioContext = audioContextRef.current || new AudioContextCtor();
      audioContextRef.current = audioContext;
      void audioContext.resume();
      // Mobile browsers can leave the mic engine paused; say so and resume on the next tap.
      if (audioContext.state !== "running") {
        setTranscript("Tap the screen once to turn on the microphone.");
        document.addEventListener("pointerdown", () => { void audioContext.resume(); setTranscript(""); }, { once: true });
      }
      const source = audioContext.createMediaStreamSource(stream);
      const processor = audioContext.createScriptProcessor(2048, 1, 1);
      const mutedGain = audioContext.createGain();
      mutedGain.gain.value = 0;
      source.connect(processor);
      processor.connect(mutedGain);
      mutedGain.connect(audioContext.destination);
      sourceNodeRef.current = source;
      processorRef.current = processor;
      mutedGainRef.current = mutedGain;
      const queue: number[] = [];
      processor.onaudioprocess = (event) => {
        for (const v of downsampleToPcm16(event.inputBuffer.getChannelData(0), audioContext.sampleRate, SAMPLE_RATE)) queue.push(v);
        while (queue.length >= PCM_FRAME_SAMPLES) {
          const frame = Int16Array.from(queue.splice(0, PCM_FRAME_SAMPLES));
          if (socket.readyState === WebSocket.OPEN) socket.send(frame.buffer);
        }
      };
    };

    socket.onmessage = (event) => {
      let message: any;
      try { message = JSON.parse(String(event.data)); } catch { return; }
      if (message.type === "ready") {
        ready = true;
        window.clearTimeout(timeout);
        startCapture();
        resolve();
        return;
      }
      if (message.type === "Error") { setError(String(message.description || "Speech recognition failed.")); return; }
      if (message.type !== "TurnInfo") return;
      const text = String(message.transcript || "").trim();
      if (text) setTranscript(text);
      const command = text ? getLiveAiVoiceCommand(text) : null;
      if (message.event === "Update" || message.event === "StartOfTurn") {
        // Barge-in: two or more words, so a cough or speaker echo does not cut the reply.
        if (ttsSourcesRef.current.size > 0 && text.split(/\s+/).length >= 2) cancelSpeculativeDraft();
      } else if (message.event === "EagerEndOfTurn" && text && !command && !paidModeRef.current) {
        cancelSpeculativeDraft();
        void startSpeculativeDraft(text)?.catch(() => {});
      } else if (message.event === "TurnResumed") {
        cancelSpeculativeDraft();
      } else if (message.event === "EndOfTurn" && text) {
        if (command === "end_call") { endVoiceCall(); toast({ title: "Live AI", description: "Call ended by voice command." }); return; }
        if (command === "stop_speaking") { cancelSpeculativeDraft(); return; }
        const draft = draftTranscriptRef.current === text ? draftPromiseRef.current : null;
        if (!draft) { cancelSpeculativeDraft(); void processVoiceTurn(text); return; }
        const sequence = turnSequenceRef.current;
        void draft.then(
          (answer) => { if (sequence === turnSequenceRef.current) void processVoiceTurn(text, answer); },
          () => { if (sequence === turnSequenceRef.current) { cancelSpeculativeDraft(); void processVoiceTurn(text); } },
        );
      }
    };
    socket.onclose = () => {
      window.clearTimeout(timeout);
      if (!ready) reject(new Error("Could not connect to live speech recognition."));
      else if (sttWsRef.current === socket) setError("Speech recognition disconnected. End the call and start again.");
    };
  }), [cancelSpeculativeDraft, endVoiceCall, processVoiceTurn, startSpeculativeDraft, toast]);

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
    lastVoiceTurnRef.current = null;

    let voiceSessionId: string | null = null;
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

      // Start the mic engine now, before any network waits.
      if (!audioContextRef.current) {
        audioContextRef.current = new TtsAudioContextCtor();
        void audioContextRef.current!.resume();
      }

      // Ask for microphone permission before consuming a voice-session trial.
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      mediaStreamRef.current = stream;
      void refreshOutputDevices();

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

      // Deepgram WebSocket is now TTS-only. Groq Whisper transcribes captured
      // WAV utterances through the authenticated HTTP endpoint.
      const ttsTicketResponse = await apiRequest("POST", "/api/live-ai/tts-ticket", { sessionId: voiceSessionId });
      const ttsTicketData = await ttsTicketResponse.json();
      if (!ttsTicketData?.ticket) throw new Error("The speech-output connection could not be authenticated.");

      const voiceId = resolveNigerianVoiceId(typeof window !== "undefined" ? localStorage.getItem("lenory_default_voice") || localStorage.getItem("selectedVoice") || DEFAULT_NIGERIAN_VOICE_ID : DEFAULT_NIGERIAN_VOICE_ID);
      ttsHasAudioRef.current = false;
      ttsPlaybackStartedAtRef.current = null;
      ttsLastInterruptOffsetRef.current = -1;
      ttsNextPlayTimeRef.current = 0;
      // Establish TTS and STT upstream sockets concurrently. Previously the
      // microphone waited for the entire TTS handshake before STT even began.
      const ttsConnectionPromise = connectFluxTts(String(ttsTicketData.ticket), voiceSessionId, voiceId);
      ttsReadyRef.current = ttsConnectionPromise;
      // TTS warms up in parallel, but must not hold the microphone hostage.
      // processVoiceTurn awaits this same promise before sending speech.
      void ttsConnectionPromise.catch((ttsError: any) => {
        const detail = String(ttsError?.message || "Streamed voice output could not connect.").slice(0, 200);
        setError(detail);
        if (statusRef.current === "active") {
          toast({ title: "Live AI speech output", description: detail, variant: "destructive" });
        }
      });

      // Tickets are single-use, so speech recognition gets its own.
      const sttTicket = await (await apiRequest("POST", "/api/live-ai/tts-ticket", { sessionId: voiceSessionId })).json();
      await connectFluxStt(stream, voiceSessionId, String(sttTicket.ticket));
      setVoiceStatus("active");
    } catch (startError: any) {
      const message = explainApiError(startError, "Could not start Live AI.");
      setError(message);
      setVoiceStatus("error");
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
      setActiveSessionId(null);
      setCallDurationSeconds(0);
      await stopMicrophone();
      if (opts.onCreditError) opts.onCreditError(message);
      else toast({ title: "Could not start Live AI", description: message, variant: "destructive" });
    } finally {
      startPromiseRef.current = false;
    }
  }, [cancelSpeculativeDraft, connectFluxTts, endVoiceCall, finishBillingSession, processVoiceTurn, refreshOutputDevices, setVoiceStatus, connectFluxStt, stopMicrophone, stopPlayback, toast]);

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
      paidMode, setPaidMode,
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
