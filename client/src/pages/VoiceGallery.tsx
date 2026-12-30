import { useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Link } from "wouter";
import { ArrowLeft, Play, Square, Check, Loader2, Star } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useVoice } from "@/lib/useVoice";
import { NIGERIAN_VOICES, resolveNigerianVoiceId } from "@shared/voiceCatalog";

export default function VoiceGallery() {
  const { toast } = useToast();
  const { speak, stop, isPlaying, selectedVoice, setSelectedVoice } = useVoice();
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);

  useEffect(() => {
    if (!isPlaying) setPlayingId(null);
  }, [isPlaying]);

  const playVoice = async (voiceId: string, sample: string) => {
    if (playingId === voiceId && isPlaying) {
      stop();
      setPlayingId(null);
      return;
    }

    stop();
    setLoadingId(voiceId);
    try {
      // This uses the same authenticated Deepgram Flux TTS route as Chat Read Aloud.
      // There is intentionally no local or browser-speech fallback.
      await speak(sample, voiceId);
      setPlayingId(voiceId);
    } catch (error: any) {
      toast({
        title: "Nigerian voice unavailable",
        description: error?.message || "Deepgram Flux TTS could not generate this voice sample.",
        variant: "destructive",
      });
    } finally {
      setLoadingId(null);
    }
  };

  const setAsDefault = (voiceId: string, name: string) => {
    setSelectedVoice(voiceId);
    toast({ title: "Default voice saved", description: `${name} will be used for Deepgram Flux TTS Read Aloud.` });
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-primary/5">
      <header className="sticky top-0 z-50 backdrop-blur-xl bg-background/80 border-b border-primary/10">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <div className="flex items-center gap-4">
              <Button variant="ghost" size="icon" asChild>
                <Link href="/settings"><ArrowLeft className="h-5 w-5" /></Link>
              </Button>
              <div>
                <h1 className="text-xl font-bold">LENORY Nigerian Voice Gallery</h1>
                <p className="text-xs text-muted-foreground">Choose the Nigerian voice used across LENORY</p>
              </div>
            </div>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-5">
        <section>
          <div className="flex items-center gap-3 mb-4">
            <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center">
              <span className="text-base">🇳🇬</span>
            </div>
            <div>
              <h2 className="font-bold text-lg">Nigerian and West African-accented English voices</h2>
              <p className="text-sm text-muted-foreground">Voice previews use Deepgram Flux TTS, including Yoruba- and Hausa-accented English voices.</p>
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            {NIGERIAN_VOICES.map((voice) => {
              const isDefault = resolveNigerianVoiceId(selectedVoice) === voice.id;
              const isPlayingThis = playingId === voice.id && isPlaying;
              const isLoading = loadingId === voice.id;
              return (
                <Card key={voice.id} className={`transition-all ${isDefault ? "border-primary/50 bg-primary/5" : ""}`} data-testid={`card-voice-${voice.id}`}>
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold">{voice.name}</span>
                          {isDefault && (
                            <Badge variant="outline" className="text-xs border-primary/40 text-primary gap-1">
                              <Star className="h-2.5 w-2.5" /> Default
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">{voice.description}</p>
                        <Badge variant="secondary" className="text-xs mt-1.5">{voice.accent}</Badge>
                      </div>
                      <div className="flex flex-col gap-1.5 flex-shrink-0">
                        <Button
                          size="sm"
                          variant={isPlayingThis ? "default" : "outline"}
                          onClick={() => void playVoice(voice.id, voice.sample)}
                          disabled={isLoading || (!!loadingId && loadingId !== voice.id)}
                          className="h-8 px-3 gap-1.5"
                          data-testid={`button-play-${voice.id}`}
                        >
                          {isLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : isPlayingThis ? <><Square className="h-3 w-3" />Stop</> : <><Play className="h-3 w-3" />Test voice</>}
                        </Button>
                        {!isDefault && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setAsDefault(voice.id, voice.name)}
                            className="h-8 px-3 gap-1.5 text-xs"
                            data-testid={`button-set-default-${voice.id}`}
                          >
                            <Check className="h-3 w-3" /> Use voice
                          </Button>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>

        <p className="text-xs text-muted-foreground text-center pb-4">
          Your chosen Nigerian voice is shared by Chat Read Aloud, Settings voice tests, and Live AI replies.
        </p>
      </main>
    </div>
  );
}
