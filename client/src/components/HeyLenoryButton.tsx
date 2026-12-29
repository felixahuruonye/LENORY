import { useState, useRef, useEffect, useCallback } from "react";
import { Mic, MicOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

interface HeyLenoryButtonProps {
  onTranscript?: (text: string) => void;
  onWakeWord?: () => void;
  wakeSuspended?: boolean;
  className?: string;
}

export default function HeyLenoryButton({ onTranscript, onWakeWord, wakeSuspended = false, className }: HeyLenoryButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [silenceTimer, setSilenceTimer] = useState<NodeJS.Timeout | null>(null);
  const [useAssemblyAI, setUseAssemblyAI] = useState(true);
  const [wakeEnabled, setWakeEnabled] = useState(() => {
    try { return localStorage.getItem("lenory_wake_word_enabled") === "1"; }
    catch { return false; }
  });
  const [wakeListening, setWakeListening] = useState(false);
  const [wakeUnavailable, setWakeUnavailable] = useState(false);

  // Drag state
  const [position, setPosition] = useState({ x: -1, y: -1 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ mx: number; my: number; px: number; py: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<any>(null);
  const wakeRecognitionRef = useRef<any>(null);
  const wakeRestartTimerRef = useRef<number | null>(null);
  const wakeEnabledRef = useRef(wakeEnabled);
  const wakeSuspendedRef = useRef(wakeSuspended);
  const wakePausedRef = useRef(false);
  const wakeTriggerPendingRef = useRef(false);
  const onWakeWordRef = useRef(onWakeWord);
  const startWakeListeningRef = useRef<() => void>(() => {});
  const { toast } = useToast();

  useEffect(() => { wakeEnabledRef.current = wakeEnabled; }, [wakeEnabled]);
  useEffect(() => { wakeSuspendedRef.current = wakeSuspended; }, [wakeSuspended]);
  useEffect(() => { onWakeWordRef.current = onWakeWord; }, [onWakeWord]);

  // Initialize position to bottom-right on mount
  useEffect(() => {
    const saved = localStorage.getItem("heylenory-pos");
    if (saved) {
      try {
        setPosition(JSON.parse(saved));
      } catch {
        setPosition({ x: window.innerWidth - 80, y: window.innerHeight - 80 });
      }
    } else {
      setPosition({ x: window.innerWidth - 80, y: window.innerHeight - 80 });
    }
  }, []);

  // Clamp position to viewport
  const clampPos = useCallback((x: number, y: number) => {
    const W = window.innerWidth;
    const H = window.innerHeight;
    return {
      x: Math.max(8, Math.min(x, W - 72)),
      y: Math.max(8, Math.min(y, H - 72)),
    };
  }, []);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { mx: e.clientX, my: e.clientY, px: position.x, py: position.y };
    setIsDragging(false);
  }, [position]);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.mx;
    const dy = e.clientY - dragStartRef.current.my;
    if (!isDragging && Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
    setIsDragging(true);
    const newPos = clampPos(dragStartRef.current.px + dx, dragStartRef.current.py + dy);
    setPosition(newPos);
  }, [isDragging, clampPos]);

  const onPointerUp = useCallback((e: React.PointerEvent) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.mx;
    const dy = e.clientY - dragStartRef.current.my;
    const wasDrag = Math.abs(dx) > 5 || Math.abs(dy) > 5;
    dragStartRef.current = null;
    if (wasDrag) {
      localStorage.setItem("heylenory-pos", JSON.stringify(position));
    } else {
      setIsOpen(prev => !prev);
    }
    setTimeout(() => setIsDragging(false), 50);
  }, [position]);

  const stopListening = useCallback(() => {
    setIsListening(false);
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    if (socketRef.current) {
      socketRef.current.close();
      socketRef.current = null;
    }
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
    recorderRef.current = null;
    if (silenceTimer) clearTimeout(silenceTimer);
    if (wakeRestartTimerRef.current !== null) window.clearTimeout(wakeRestartTimerRef.current);
    if (wakeEnabledRef.current && !wakeSuspendedRef.current && document.visibilityState === "visible") {
      wakeRestartTimerRef.current = window.setTimeout(() => {
        wakeRestartTimerRef.current = null;
        wakePausedRef.current = false;
        startWakeListeningRef.current();
      }, 500);
    }
  }, [silenceTimer]);

  const handleSend = useCallback((text: string) => {
    if (!text.trim()) return;
    if (onTranscript) onTranscript(text.trim());
    setTranscript("");
    stopListening();
    setIsOpen(false);
    toast({ title: "Voice sent to LENORY", description: text.trim().slice(0, 60) });
  }, [onTranscript, stopListening, toast]);

  const stopWakeListening = useCallback((pause = true) => {
    wakePausedRef.current = pause;
    if (wakeRestartTimerRef.current !== null) {
      window.clearTimeout(wakeRestartTimerRef.current);
      wakeRestartTimerRef.current = null;
    }
    const recognition = wakeRecognitionRef.current;
    if (recognition) {
      recognition.onend = null;
      recognition.onerror = null;
      try { recognition.stop(); } catch {}
      wakeRecognitionRef.current = null;
    }
    wakeTriggerPendingRef.current = false;
    setWakeListening(false);
  }, []);

  const startWakeListening = useCallback(() => {
    if (!wakeEnabledRef.current || wakeSuspendedRef.current || wakePausedRef.current) return;
    if (document.visibilityState !== "visible" || wakeRecognitionRef.current) return;
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setWakeUnavailable(true);
      setWakeEnabled(false);
      wakeEnabledRef.current = false;
      try { localStorage.removeItem("lenory_wake_word_enabled"); } catch {}
      toast({
        title: "Wake phrase is not supported here",
        description: "Use a Chromium-based browser with speech recognition support, or tap the Hey LENORY microphone to speak.",
        variant: "destructive",
      });
      return;
    }

    wakePausedRef.current = false;
    const recognition = new SpeechRecognition();
    recognition.lang = "en-NG";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    wakeRecognitionRef.current = recognition;

    recognition.onresult = (event: any) => {
      const heard = Array.from(event.results || [])
        .map((result: any) => String(result?.[0]?.transcript || ""))
        .join(" ")
        .toLowerCase()
        .replace(/[^a-z0-9\\s]/g, " ")
        .replace(/\\s+/g, " ")
        .trim();
      if (!/\\bhey\\s+lenor(?:y|i)\\b/.test(heard)) return;

      wakeTriggerPendingRef.current = true;
      setTranscript("Hey LENORY");
      try { recognition.stop(); } catch {
        wakeTriggerPendingRef.current = false;
      }
    };

    recognition.onerror = (event: any) => {
      const code = String(event?.error || "");
      if (code === "not-allowed" || code === "service-not-allowed" || code === "audio-capture") {
        wakePausedRef.current = true;
        wakeEnabledRef.current = false;
        setWakeEnabled(false);
        setWakeUnavailable(true);
        try { localStorage.removeItem("lenory_wake_word_enabled"); } catch {}
        toast({
          title: "Wake phrase microphone access blocked",
          description: "Allow microphone access for LENORY, then enable wake phrase mode again.",
          variant: "destructive",
        });
      }
    };

    recognition.onend = () => {
      if (wakeRecognitionRef.current === recognition) wakeRecognitionRef.current = null;
      setWakeListening(false);

      if (wakeTriggerPendingRef.current) {
        wakeTriggerPendingRef.current = false;
        wakePausedRef.current = true;
        // Let the browser fully release its speech-recognition microphone
        // before Live AI requests the call microphone.
        window.setTimeout(() => {
          if (wakeEnabledRef.current && !wakeSuspendedRef.current) {
            onWakeWordRef.current?.();
          }
        }, 300);
        return;
      }

      if (wakeEnabledRef.current && !wakePausedRef.current && !wakeSuspendedRef.current && document.visibilityState === "visible") {
        wakeRestartTimerRef.current = window.setTimeout(() => {
          wakeRestartTimerRef.current = null;
          startWakeListeningRef.current();
        }, 500);
      }
    };

    try {
      recognition.start();
      setWakeListening(true);
      setWakeUnavailable(false);
    } catch (error: any) {
      wakeRecognitionRef.current = null;
      setWakeListening(false);
      setWakeUnavailable(true);
      toast({
        title: "Could not start wake phrase mode",
        description: String(error?.message || "The browser could not start speech recognition. Try again."),
        variant: "destructive",
      });
    }
  }, [toast]);

  useEffect(() => {
    startWakeListeningRef.current = startWakeListening;
  }, [startWakeListening]);

  const toggleWakeWord = useCallback((enabled: boolean) => {
    setWakeEnabled(enabled);
    wakeEnabledRef.current = enabled;
    try {
      if (enabled) localStorage.setItem("lenory_wake_word_enabled", "1");
      else localStorage.removeItem("lenory_wake_word_enabled");
    } catch {}
    if (enabled) {
      wakePausedRef.current = false;
      startWakeListeningRef.current();
    } else {
      stopWakeListening(true);
      setWakeUnavailable(false);
    }
  }, [stopWakeListening]);

  useEffect(() => {
    if (wakeEnabled && !wakeSuspended && document.visibilityState === "visible") {
      wakePausedRef.current = false;
      startWakeListening();
    } else {
      stopWakeListening(true);
    }
  }, [wakeEnabled, wakeSuspended, startWakeListening, stopWakeListening]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState !== "visible") {
        stopWakeListening(true);
      } else if (wakeEnabledRef.current && !wakeSuspendedRef.current) {
        wakePausedRef.current = false;
        startWakeListeningRef.current();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleVisibility);
    const handleBlur = () => stopWakeListening(true);
    window.addEventListener("blur", handleBlur);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleVisibility);
      window.removeEventListener("blur", handleBlur);
      stopWakeListening(true);
    };
  }, [stopWakeListening]);

  const startListeningAssemblyAI = useCallback(async () => {
    try {
      const tokenRes = await apiRequest("POST", "/api/assemblyai/token", {});
      if (!tokenRes.ok) throw new Error("Token failed");
      const { token } = await tokenRes.json();

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ws = new WebSocket(`wss://api.assemblyai.com/v2/realtime/ws?sample_rate=16000&token=${token}`);
      socketRef.current = ws;

      ws.onopen = () => {
        setIsListening(true);
        const recorder = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus" });
        recorderRef.current = recorder;
        recorder.addEventListener("dataavailable", (e) => {
          if (e.data.size > 0 && ws.readyState === WebSocket.OPEN) {
            e.data.arrayBuffer().then((buffer) => ws.send(buffer));
          }
        });
        recorder.start(250);
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.message_type === "FinalTranscript" && msg.text) {
          setTranscript((prev) => (prev ? prev + " " + msg.text : msg.text));
          if (silenceTimer) clearTimeout(silenceTimer);
          const t = setTimeout(() => { if (msg.text) handleSend(msg.text); }, 3000);
          setSilenceTimer(t);
        } else if (msg.message_type === "PartialTranscript" && msg.text) {
          setTranscript(msg.text);
        }
      };

      ws.onerror = () => {
        setUseAssemblyAI(false);
        startListeningWebSpeech();
      };

      ws.onclose = () => {
        stream.getTracks().forEach((t) => t.stop());
        setIsListening(false);
      };
    } catch {
      setUseAssemblyAI(false);
      startListeningWebSpeech();
    }
  }, [silenceTimer, handleSend]);

  const startListeningWebSpeech = useCallback(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      toast({ title: "Microphone unavailable", description: "Please allow microphone access and try again.", variant: "destructive" });
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = "en-NG";
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onresult = (e: any) => {
      const text = Array.from(e.results).map((r: any) => r[0].transcript).join(" ");
      setTranscript(text);
      if (e.results[e.results.length - 1].isFinal) {
        handleSend(text);
      }
    };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);
    recognitionRef.current = recognition;
    recognition.start();
    setIsListening(true);
  }, [toast, handleSend]);

  const startListening = useCallback(() => {
    stopWakeListening(true);
    if (useAssemblyAI) {
      startListeningAssemblyAI();
    } else {
      startListeningWebSpeech();
    }
  }, [useAssemblyAI, startListeningAssemblyAI, startListeningWebSpeech, stopWakeListening]);

  const stopListeningRef = useRef(stopListening);
  useEffect(() => { stopListeningRef.current = stopListening; }, [stopListening]);

  useEffect(() => {
    return () => {
      stopListeningRef.current();
      stopWakeListening(true);
      if (wakeRestartTimerRef.current !== null) window.clearTimeout(wakeRestartTimerRef.current);
    };
  }, [stopWakeListening]);

  useEffect(() => {
    if (!isOpen) {
      stopListening();
      setTranscript("");
    }
  }, [isOpen, stopListening]);

  if (position.x < 0) return null;

  const panelLeft = position.x > window.innerWidth / 2;

  return (
    <div
      ref={containerRef}
      className={`fixed z-50 flex flex-col items-end gap-3 ${className || ""}`}
      style={{ left: position.x, top: position.y }}
    >
      {isOpen && (
        <div
          className={`absolute bottom-16 ${panelLeft ? "right-0" : "left-0"} bg-background/95 backdrop-blur-xl border border-primary/30 rounded-2xl p-4 shadow-2xl w-72 animate-in fade-in slide-in-from-bottom-3`}
          onPointerDown={e => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className={`h-2 w-2 rounded-full ${isListening ? "bg-red-500 animate-pulse" : "bg-muted-foreground"}`} />
              <span className="text-sm font-semibold">Hey LENORY</span>
            </div>
            <Button size="icon" variant="ghost" onClick={() => setIsOpen(false)} data-testid="button-close-voice">
              <X className="h-4 w-4" />
            </Button>
          </div>

          <div className="min-h-16 bg-secondary/30 rounded-lg p-3 mb-3 text-sm text-muted-foreground">
            {transcript || (isListening ? "Listening… speak now" : "Tap the mic and speak")}
          </div>

          <div className="mt-3 rounded-xl border border-primary/15 bg-primary/5 p-3 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold">Hands-free wake phrase</p>
                <p className="text-xs text-muted-foreground">Say “Hey LENORY” to start a Live AI call.</p>
              </div>
              <Switch
                checked={wakeEnabled}
                onCheckedChange={toggleWakeWord}
                disabled={wakeSuspended}
                aria-label="Enable Hey LENORY wake phrase"
                data-testid="switch-wake-word"
              />
            </div>
            {wakeEnabled && (
              <p className="text-xs text-muted-foreground">
                {wakeSuspended ? "Paused during your Live AI call." : wakeListening ? "Listening for “Hey LENORY” while this tab is visible." : "Wake mode is enabled and will resume when this tab is active."}
              </p>
            )}
            {wakeUnavailable && (
              <p className="text-xs text-destructive">Wake phrase recognition is unavailable or microphone access was blocked.</p>
            )}
            <p className="text-[11px] leading-4 text-muted-foreground">
              Wake detection uses your browser’s speech-recognition service, which may process audio. It runs only while LENORY is visible and pauses during calls.
            </p>
          </div>

          <div className="flex gap-2">
            <Button
              className="flex-1 gap-2"
              variant={isListening ? "destructive" : "default"}
              onClick={isListening ? stopListening : startListening}
              data-testid="button-toggle-listen"
            >
              {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              {isListening ? "Stop" : "Start Speaking"}
            </Button>
            {transcript && (
              <Button variant="outline" onClick={() => handleSend(transcript)} data-testid="button-send-transcript">
                Send
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-2 text-center">
            3 seconds of silence = auto-send to chat
          </p>
        </div>
      )}

      <button
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        className={`h-14 w-14 rounded-full flex items-center justify-center shadow-2xl transition-all select-none touch-none ${
          isDragging ? "cursor-grabbing scale-110 shadow-primary/30 shadow-2xl" :
          isOpen
            ? "bg-primary text-primary-foreground ring-4 ring-primary/30 cursor-grab"
            : wakeListening
            ? "bg-emerald-500 text-white ring-4 ring-emerald-500/30 animate-pulse cursor-grab"
            : isListening
            ? "bg-red-500 text-white ring-4 ring-red-500/30 animate-pulse cursor-grab"
            : "bg-background/90 backdrop-blur text-foreground border border-primary/30 hover:bg-primary hover:text-primary-foreground cursor-grab"
        }`}
        data-testid="button-hey-lenory"
        title={wakeListening ? "Wake phrase is listening for Hey LENORY" : "Hey LENORY — drag to move, tap to open voice assistant"}
      >
        <Mic className="h-6 w-6 pointer-events-none" />
      </button>
    </div>
  );
}

