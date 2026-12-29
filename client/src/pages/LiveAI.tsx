import { useState } from "react";
import { ArrowLeft, Headphones, Loader2, Mic, PhoneOff, Radio, Volume2 } from "lucide-react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { useVoiceCall } from "@/contexts/VoiceCallContext";
import { apiRequest } from "@/lib/queryClient";

const YARNGPT_VOICES = [
  { id: "Idera", label: "Idera" },
  { id: "Emma", label: "Emma" },
  { id: "Zainab", label: "Zainab" },
  { id: "Osagie", label: "Osagie" },
  { id: "Wura", label: "Wura" },
  { id: "Jude", label: "Jude" },
  { id: "Chinenye", label: "Chinenye" },
  { id: "Tayo", label: "Tayo" },
  { id: "Regina", label: "Regina" },
  { id: "Femi", label: "Femi" },
  { id: "Adaora", label: "Adaora" },
  { id: "Umar", label: "Umar" },
  { id: "Mary", label: "Mary" },
  { id: "Nonso", label: "Nonso" },
  { id: "Remi", label: "Remi" },
  { id: "Adam", label: "Adam" },
];

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

export default function LiveAI() {
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const { toast } = useToast();
  const voice = useVoiceCall();
  const [selectedVoice, setSelectedVoice] = useState(() => {
    try { return localStorage.getItem("lenory_default_voice") || "Idera"; }
    catch { return "Idera"; }
  });
  const busy = voice.status === "connecting" || voice.status === "active";

  const start = async () => {
    try {
      localStorage.setItem("lenory_default_voice", selectedVoice);
      const response = await apiRequest("POST", "/api/chat/sessions", {
        title: "Live AI Voice",
        mode: "chat",
      });
      const session = await response.json();
      if (!session?.id) throw new Error("LENORY could not create a chat session.");
      await voice.startVoiceCall({
        sessionId: session.id,
        userName: (user as any)?.firstName || (user as any)?.email?.split("@")[0],
        onCreditError: (message) => toast({ title: "Live AI could not start", description: message, variant: "destructive" }),
      });
    } catch (error: any) {
      toast({
        title: "Live AI could not start",
        description: String(error?.message || "Please check your connection and try again.").slice(0, 220),
        variant: "destructive",
      });
    }
  };

  const stateLabel =
    voice.status === "connecting" ? "Connecting securely…" :
    voice.status === "active" && voice.isSpeaking ? "LENORY is speaking" :
    voice.status === "active" ? "Listening for your next turn" :
    voice.status === "error" ? "Connection issue" : "Ready when you are";

  return (
    <div className="min-h-screen bg-background px-4 py-8">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <div className="flex items-center justify-between">
          <Button variant="ghost" onClick={() => navigate("/chat")} className="gap-2">
            <ArrowLeft className="h-4 w-4" /> Back to Chat
          </Button>
          <div className="text-xs text-muted-foreground">LENORY Live AI</div>
        </div>

        <Card className="overflow-hidden border-border/70 p-6 sm:p-8">
          <div className="flex flex-col items-center text-center">
            <div className={`relative mb-5 flex h-28 w-28 items-center justify-center rounded-full border ${voice.status === "active" ? "border-primary/60 bg-primary/10" : "border-border bg-muted/40"}`}>
              {voice.status === "connecting" ? (
                <Loader2 className="h-11 w-11 animate-spin text-primary" />
              ) : voice.isSpeaking ? (
                <Volume2 className="h-12 w-12 text-primary" />
              ) : voice.status === "active" ? (
                <Radio className="h-12 w-12 text-primary" />
              ) : (
                <Headphones className="h-12 w-12 text-muted-foreground" />
              )}
              {voice.status === "active" && (
                <span className="absolute -inset-2 rounded-full border border-primary/20 animate-pulse" />
              )}
            </div>

            <h1 className="text-2xl font-bold">Talk it through with LENORY</h1>
            <p className="mt-2 text-sm text-muted-foreground">{stateLabel}</p>
            {voice.status === "active" && (
              <p className="mt-1 font-mono text-xs text-muted-foreground">{formatDuration(voice.callDurationSeconds)}</p>
            )}
            {voice.error && (
              <p role="alert" className="mt-4 max-w-lg rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {voice.error}
              </p>
            )}

            <div className="mt-7 flex w-full max-w-sm flex-col gap-3">
              <label className="text-left text-sm font-medium" htmlFor="live-ai-voice">Spoken voice</label>
              <select
                id="live-ai-voice"
                value={selectedVoice}
                onChange={(event) => {
                  setSelectedVoice(event.target.value);
                  try { localStorage.setItem("lenory_default_voice", event.target.value); } catch {}
                }}
                disabled={busy}
                className="h-11 rounded-lg border border-input bg-background px-3 text-sm"
              >
                {YARNGPT_VOICES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>

              <label className="mt-2 text-left text-sm font-medium" htmlFor="live-ai-output">Audio output</label>
              <select
                id="live-ai-output"
                value={voice.selectedOutputDeviceId}
                onChange={(event) => void voice.setOutputDevice(event.target.value)}
                className="h-11 rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="default">System default (speaker / Bluetooth)</option>
                {voice.outputDevices.filter((item) => item.deviceId !== "default").map((item) => (
                  <option key={item.deviceId} value={item.deviceId}>{item.label}</option>
                ))}
              </select>
              <p className="text-left text-xs text-muted-foreground">
                Choose a Bluetooth headset here when your browser supports output selection, or set it as the system default.
              </p>

              {busy ? (
                <Button size="lg" variant="destructive" onClick={voice.endVoiceCall} className="mt-2 gap-2">
                  <PhoneOff className="h-4 w-4" /> End voice session
                </Button>
              ) : (
                <Button size="lg" onClick={start} className="mt-2 gap-2">
                  <Mic className="h-4 w-4" /> Start Live AI
                </Button>
              )}
            </div>

            <p className="mt-5 max-w-md text-xs leading-5 text-muted-foreground">
              Speak naturally and pause when you have finished a thought. LENORY uses the same Free/Paid model routing as Chat. Credits are settled per completed reply; idle silence is not billed as a LENORY turn.
            </p>
          </div>
        </Card>

        {(voice.transcript || voice.hasGreeted) && (
          <Card className="p-5">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Latest speech detected</div>
            <p className="text-sm leading-6">{voice.transcript || "Your conversation is ready."}</p>
          </Card>
        )}

        <div className="text-center text-xs text-muted-foreground">
          Microphone and playback use your browser’s selected input and output devices. Choose Bluetooth earbuds or a speaker in your device/browser audio settings.
        </div>
      </div>
    </div>
  );
}
