import { useEffect, useId, useState } from "react";
import { Loader2 } from "lucide-react";

declare global {
  interface Window {
    mermaid?: {
      initialize: (cfg: Record<string, unknown>) => void;
      render: (id: string, text: string) => Promise<{ svg: string }>;
    };
  }
}

let loading: Promise<void> | null = null;

function ensureMermaid(): Promise<void> {
  if (window.mermaid) return Promise.resolve();
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const existing = document.querySelector("script[data-lenory-mermaid]");
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Mermaid failed to load")));
      return;
    }
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.min.js";
    s.async = true;
    s.dataset.lenoryMermaid = "1";
    s.onload = () => {
      try {
        window.mermaid?.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: document.documentElement.classList.contains("dark") ? "dark" : "default",
        });
        resolve();
      } catch (e) {
        reject(e);
      }
    };
    s.onerror = () => reject(new Error("Mermaid CDN unavailable"));
    document.head.appendChild(s);
  });
  return loading;
}

export function MermaidBlock({ title, diagram }: { title?: string; diagram: string }) {
  const reactId = useId().replace(/:/g, "");
  const [svg, setSvg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    setError("");
    (async () => {
      try {
        await ensureMermaid();
        if (!window.mermaid) throw new Error("Mermaid not available");
        const id = `lenorymmd${reactId}${Math.random().toString(36).slice(2, 6)}`;
        const out = await window.mermaid.render(id, diagram);
        if (!cancelled) setSvg(out.svg);
      } catch (e: any) {
        if (!cancelled) setError(String(e?.message || "Could not render diagram"));
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [diagram, reactId]);

  return (
    <div className="my-3 rounded-xl border border-border bg-card/40 p-3 overflow-x-auto">
      {title && <p className="text-sm font-semibold mb-2">{title}</p>}
      {busy && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground py-6 justify-center">
          <Loader2 className="w-4 h-4 animate-spin" /> Rendering diagram…
        </div>
      )}
      {error && (
        <div className="text-xs text-destructive space-y-2">
          <p>{error}</p>
          <pre className="text-[10px] bg-muted/40 p-2 rounded overflow-x-auto whitespace-pre-wrap">{diagram}</pre>
        </div>
      )}
      {!busy && !error && svg && (
        <div className="flex justify-center [&_svg]:max-w-full" dangerouslySetInnerHTML={{ __html: svg }} />
      )}
    </div>
  );
}
