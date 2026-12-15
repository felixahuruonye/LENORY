import { useEffect, useState } from "react";
import { Link } from "wouter";
import { ArrowLeft, Globe, FileText, Brain, FolderOpen, Sparkles, Wrench, Terminal, Briefcase, Bot, Settings2, WifiOff } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

type Caps = {
  webSearch: boolean; fileCreation: boolean; artifacts: boolean; memory: boolean;
  knowledgeBase: boolean; toolAccess: "auto" | "on_demand" | "always";
  kbWrite: boolean; codeExecution: boolean; projects: boolean; lenoryActions: boolean;
  browserAutomation: boolean; requireApprovalForSensitive: boolean;
};
type Avail = { codeExecution: boolean; imageGeneration: boolean; webSearch: boolean };
const DEFAULTS: Caps = {
  webSearch: true, fileCreation: true, artifacts: true, memory: true,
  knowledgeBase: true, toolAccess: "auto", kbWrite: true, codeExecution: false,
  projects: true, lenoryActions: false, browserAutomation: false,
  requireApprovalForSensitive: true,
};
const STORAGE_KEY = "lenory_capabilities_v1";

export default function Capabilities() {
  const { toast } = useToast();
  const isOnline = useOnlineStatus();
  const [caps, setCaps] = useState<Caps>(() => {
    try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") }; }
    catch { return DEFAULTS; }
  });
  const [saving, setSaving] = useState(false);
  const [avail, setAvail] = useState<Avail | null>(null);
  const [webLimit, setWebLimit] = useState<{ exhausted: boolean; resetsAt: string | null } | null>(null);

  useEffect(() => {
    if (!isOnline) return;
    let active = true;
    (async () => {
      try {
        const res = await apiRequest("GET", "/api/capabilities");
        const data = await res.json();
        if (!active) return;
        if (data?.availability) setAvail(data.availability);
        if (data?.webSearchLimit) setWebLimit(data.webSearchLimit);
        if (data?.capabilities) {
          setCaps((current) => {
            const next = { ...current, ...data.capabilities };
            try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {}
            return next;
          });
        }
      } catch { /* Keep this device's last saved settings. */ }
    })();
    return () => { active = false; };
  }, [isOnline]);

  const save = async (next: Caps) => {
    setCaps(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {}
    if (!isOnline) {
      toast({ title: "Saved on this device", description: "This preference will sync when you're online." });
      return;
    }
    setSaving(true);
    try {
      await apiRequest("PUT", "/api/capabilities", next);
      toast({ title: "Capabilities updated" });
    } catch {
      toast({ title: "Saved on this device", description: "Server sync failed. Your local preference is preserved." });
    } finally { setSaving(false); }
  };

  const toggle = (key: keyof Caps) => save({ ...caps, [key]: !(caps as any)[key] } as Caps);
  const setMode = (toolAccess: Caps["toolAccess"]) => save({ ...caps, toolAccess });

  return (
    <div className="min-h-screen bg-background text-foreground pb-24">
      <div className="sticky top-0 z-10 bg-background/95 backdrop-blur border-b px-4 py-3 flex items-center gap-3">
        <Link href="/settings"><button className="p-2 rounded-full hover:bg-muted" aria-label="Back"><ArrowLeft className="w-5 h-5" /></button></Link>
        <h1 className="text-lg font-semibold flex-1">Capabilities</h1>
        {!isOnline && <span className="text-xs text-amber-600 flex items-center gap-1"><WifiOff className="h-3 w-3" /> Offline</span>}
        {saving && <span className="text-xs text-muted-foreground">Saving…</span>}
      </div>

      <div className="max-w-lg mx-auto px-4 py-6 space-y-8">
        <section>
          <h2 className="text-sm font-medium text-muted-foreground mb-3">Tools</h2>
          <Card><CardContent className="p-0 divide-y">
            <Row icon={<Globe className="w-5 h-5" />} title="Web search" desc={!isOnline ? "Unavailable offline. Your preference is preserved." : "Search the web when current information is needed"} on={caps.webSearch && !webLimit?.exhausted} disabled={!isOnline || !!webLimit?.exhausted} onToggle={() => { if (webLimit?.exhausted) { toast({ title: "Web search is resting", description: `Provider limit used up. Back at ${webLimit.resetsAt ? new Date(webLimit.resetsAt).toLocaleString() : "the next reset"}.` }); return; } toggle("webSearch"); }} />
            <Row icon={<FileText className="w-5 h-5" />} title="File creation" desc="Create downloadable documents and files where the required local feature is available" on={caps.fileCreation} onToggle={() => toggle("fileCreation")} />
            <Row icon={<Sparkles className="w-5 h-5" />} title="Artifacts" desc="Show download cards and structured deliverables in chat" on={caps.artifacts} onToggle={() => toggle("artifacts")} />
            <Row icon={<FolderOpen className="w-5 h-5" />} title="Knowledge Base" desc="Read your notebooks and notes when available on this device" on={caps.knowledgeBase} onToggle={() => toggle("knowledgeBase")} />
            <Row icon={<FolderOpen className="w-5 h-5" />} title="KB write" desc="Allow creating folders and attaching generated files" on={caps.kbWrite} onToggle={() => toggle("kbWrite")} />
            <Row icon={<Brain className="w-5 h-5" />} title="Memory" desc="Use and update locally available memory" on={caps.memory} onToggle={() => toggle("memory")} />
            <Row icon={<Briefcase className="w-5 h-5" />} title="Projects" desc="Use project information available on this device" on={caps.projects} onToggle={() => toggle("projects")} />
            <Row icon={<Terminal className="w-5 h-5" />} title="Code execution" desc={!isOnline ? "Online sandbox unavailable while offline" : avail && !avail.codeExecution ? "Sandbox is not configured on this server (CODE_SANDBOX_URL)." : "Run code in an isolated online sandbox"} on={caps.codeExecution && !!avail?.codeExecution && isOnline} disabled={!isOnline || !avail?.codeExecution} onToggle={() => toggle("codeExecution")} />
          </CardContent></Card>
        </section>

        <section>
          <h2 className="text-sm font-medium text-muted-foreground mb-3 flex items-center gap-2"><Bot className="w-4 h-4" /> LENORY ACTIONS</h2>
          <Card><CardContent className="p-0 divide-y">
            <div className="flex items-start gap-3 px-4 py-3">
              <div className="mt-0.5 text-muted-foreground"><Bot className="w-5 h-5" /></div>
              <div className="flex-1 min-w-0">
                <div className="font-medium">LENORY ACTIONS</div>
                <div className="text-sm text-muted-foreground">Use connected tools and supported websites to complete permitted workflows. Online-only while offline.</div>
                <div className="mt-2 flex flex-wrap gap-2 items-center">
                  <Link href="/capabilities/actions"><button type="button" className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-md border bg-background hover:bg-muted"><Settings2 className="w-3.5 h-3.5" /> Configure</button></Link>
                  <span className="text-xs text-muted-foreground">{!isOnline ? "Unavailable offline" : caps.lenoryActions ? (caps.browserAutomation ? "Browser on" : "Enabled · browser off") : "Disabled"}</span>
                </div>
              </div>
              <Switch checked={!!caps.lenoryActions} disabled={!isOnline} onCheckedChange={() => { const next = { ...caps, lenoryActions: !caps.lenoryActions } as Caps; if (!next.lenoryActions) next.browserAutomation = false; else next.browserAutomation = true; save(next); }} />
            </div>
          </CardContent></Card>
        </section>

        <section>
          <h2 className="text-sm font-medium text-muted-foreground mb-3 flex items-center gap-2"><Wrench className="w-4 h-4" /> Tool access</h2>
          <Card><CardContent className="p-0 divide-y">
            {([["auto", "Auto", "LENORY chooses tools when needed"], ["on_demand", "On demand", "Tools only when the request clearly needs them"], ["always", "Always available", "Tools ready from the start of each message"]] as const).map(([id, title, desc]) => (
              <button key={id} type="button" disabled={!isOnline} onClick={() => setMode(id)} className="w-full text-left px-4 py-3 flex items-start gap-3 hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-40">
                <div className="flex-1"><div className={`font-medium ${caps.toolAccess === id ? "text-primary" : ""}`}>{title}</div><div className="text-sm text-muted-foreground">{desc}</div></div>
                {caps.toolAccess === id && <span className="text-primary text-sm">✓</span>}
              </button>
            ))}
          </CardContent></Card>
          <p className="text-xs text-muted-foreground mt-3 leading-relaxed">Online tool access is paused while offline. Your selected mode is retained on this device.</p>
        </section>
      </div>
    </div>
  );
}

function Row({ icon, title, desc, on, onToggle, disabled = false }: { icon: React.ReactNode; title: string; desc: string; on: boolean; onToggle: () => void; disabled?: boolean }) {
  return (
    <div className={`flex items-start gap-3 px-4 py-3 ${disabled ? "opacity-50" : ""}`}>
      <div className="mt-0.5 text-muted-foreground">{icon}</div>
      <div className="flex-1 min-w-0"><div className="font-medium">{title}</div><div className="text-sm text-muted-foreground">{desc}</div></div>
      <Switch checked={on} disabled={disabled} onCheckedChange={onToggle} />
    </div>
  );
}
