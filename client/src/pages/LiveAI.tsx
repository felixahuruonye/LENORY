import { ArrowLeft, Headphones, Loader2, Mic, PhoneOff, Radio, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCredits } from "@/hooks/useCredits";
import { LenoryMarkdown } from "@/components/chat/LenoryMarkdown";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { useVoiceCall } from "@/contexts/VoiceCallContext";
import { apiRequest } from "@/lib/queryClient";

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

export default function LiveAI() {
  const [, navigate] = useLocation();
  const { user } = useAuth();
  const { toast } = useToast();
  const voice = useVoiceCall();
  const busy = voice.status === "connecting" || voice.status === "active";

  const { credits } = useCredits();
  // Saved choice wins; otherwise the admin (not charged) starts in Paid Mode.
  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem("lenory-live-paid"); } catch {}
    if (saved !== null) voice.setPaidMode(saved === "1");
    else if (credits?.isAdmin) voice.setPaidMode(true);
  }, [credits?.isAdmin, voice.setPaidMode]);
  const [chatId, setChatId] = useState("");
  const [uploading, setUploading] = useState(false);
  const { data: messages = [], refetch } = useQuery<any[]>({
    queryKey: ["/api/chat/messages", chatId],
    queryFn: async () => (await apiRequest("GET", `/api/chat/messages?sessionId=${chatId}`)).json(),
    enabled: !!chatId,
    refetchInterval: busy ? 3000 : false,
  });

  // Same analysis route and credit rules as the chat page.
  const upload = async (file?: File) => {
    if (!file || !chatId) return;
    setUploading(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = () => reject(new Error("Could not read that file."));
        reader.readAsDataURL(file);
      });
      const response = await apiRequest("POST", "/api/chat/analyze-vision-stream", { files: [{ base64, mimeType: file.type, fileName: file.name }], sessionId: chatId });
      const events = (await response.text()).split("\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)));
      const done = events.find((e) => e.type === "done");
      if (!done) throw new Error(events.find((e) => e.type === "error")?.message || "Could not analyze that file.");
      await apiRequest("POST", "/api/chat/save-message", { sessionId: chatId, role: "user", content: `[Uploaded ${file.name}]` });
      await apiRequest("POST", "/api/chat/save-message", { sessionId: chatId, role: "assistant", content: done.analysis });
      await refetch();
    } catch (error: any) {
      toast({ title: "Upload failed", description: String(error?.message).slice(0, 220), variant: "destructive" });
    } finally {
      setUploading(false);
    }
  };

  const start = async () => {
    try {
      const response = await apiRequest("POST", "/api/chat/sessions", {
        title: "Live AI Voice",
        mode: "chat",
      });
      const session = await response.json();
      if (!session?.id) throw new Error("LENORY could not create a chat session.");
      setChatId(session.id);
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
              <div className="rounded-lg border border-input bg-muted/30 px-3 py-3 text-left text-sm">
                <div className="font-medium">Live speech engine</div>
                <div className="mt-1 text-xs text-muted-foreground">Deepgram Flux speech-to-text and voice</div>
              </div>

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
              Speak naturally and pause when you have finished a thought. LENORY now waits for a shorter pause before starting its reply. Speak again to interrupt playback, or say “end the call” to hang up. Credits are settled per completed reply; idle silence is not billed as a LENORY turn.
            </p>
          </div>
        </Card>

        <Card className="space-y-3 p-5 text-sm">
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={voice.paidMode} onChange={(e) => {
              voice.setPaidMode(e.target.checked);
              try { localStorage.setItem("lenory-live-paid", e.target.checked ? "1" : "0"); } catch {}
            }} />
            Paid Mode: images, documents and tools (uses more credits, slower)
          </label>
          {chatId && (
            <label className="block">
              {uploading ? "Reading your file…" : "Upload a photo or PDF"}
              <input type="file" accept="image/*,application/pdf" disabled={uploading} className="mt-1 block w-full"
                onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          )}
        </Card>

        {messages.filter((m) => m.role === "assistant").slice(-3).map((m) => (
          <Card key={m.id} className="p-5">
            <LenoryMarkdown content={m.content} />
            {(m.attachments?.images || []).map((image: any) => {
              const src = typeof image === "string" ? image : image.url;
              return <img key={src} src={src} alt="Made by LENORY" className="mt-3 max-w-full rounded-lg" />;
            })}
          </Card>
        ))}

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
