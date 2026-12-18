import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowLeft, Download, FileStack, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest } from "@/lib/queryClient";

type ArtifactItem = {
  id?: string;
  title?: string;
  name?: string;
  url?: string;
  mimeType?: string;
  createdAt?: string;
  sessionId?: string;
};

export default function Artifacts() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const [items, setItems] = useState<ArtifactItem[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      setBusy(true);
      setError("");
      try {
        // Prefer a dedicated list endpoint; fall back to empty if not present.
        const res = await apiRequest("GET", "/api/assistant/artifacts").catch(() => null);
        if (res && res.ok) {
          const data = await res.json();
          const list = Array.isArray(data) ? data : data?.artifacts || data?.items || [];
          if (!cancelled) setItems(list);
        } else if (!cancelled) {
          setItems([]);
        }
      } catch (e: any) {
        if (!cancelled) setError(e?.message || "Could not load artifacts");
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => { cancelled = true; };
  }, [user]);

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
        <div className="max-w-2xl mx-auto px-3 py-3 flex items-center gap-2">
          <Button variant="ghost" size="icon" className="shrink-0" onClick={() => setLocation("/chat")} aria-label="Back to chat">
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="font-bold text-lg">Artifacts</h1>
            <p className="text-xs text-muted-foreground">Files LENORY created across your chats</p>
          </div>
        </div>
      </header>
      <main className="max-w-2xl mx-auto px-3 py-4 space-y-3">
        {busy && (
          <div className="flex justify-center py-16 text-muted-foreground gap-2 text-sm">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading…
          </div>
        )}
        {!busy && error && <p className="text-sm text-destructive">{error}</p>}
        {!busy && !error && items.length === 0 && (
          <Card>
            <CardContent className="p-8 text-center space-y-2">
              <FileStack className="w-8 h-8 mx-auto text-muted-foreground" />
              <p className="text-sm font-medium">No artifacts yet</p>
              <p className="text-xs text-muted-foreground">
                When LENORY generates downloadable files in chat, they will appear here automatically.
              </p>
              <Button asChild variant="outline" size="sm" className="mt-2">
                <Link href="/chat">Back to chat</Link>
              </Button>
            </CardContent>
          </Card>
        )}
        {!busy && items.map((art, i) => (
          <Card key={art.id || art.url || i}>
            <CardContent className="p-3 flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                <FileStack className="w-4 h-4 text-primary" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium truncate">{art.title || art.name || "Artifact"}</p>
                <p className="text-[11px] text-muted-foreground truncate">{art.mimeType || art.url || ""}</p>
              </div>
              {art.url && (
                <Button size="sm" variant="outline" className="shrink-0" asChild>
                  <a href={art.url} download target="_blank" rel="noopener noreferrer">
                    <Download className="w-3.5 h-3.5" />
                  </a>
                </Button>
              )}
            </CardContent>
          </Card>
        ))}
      </main>
    </div>
  );
}
