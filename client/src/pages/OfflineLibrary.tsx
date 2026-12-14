import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { getLocalRecords, getOfflineBlobs, deleteOfflineBlob } from "@/lib/offlineDatabase";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ArrowLeft, RefreshCw, Download, Play, Image as ImageIcon, Music, FolderOpen, FileText, Briefcase, Trash2, HardDrive, ChevronDown, ChevronRight, BookOpen } from "lucide-react";

type LocalBlob = { id: string; blob: Blob; metadata: Record<string, unknown>; updatedAt: number };
type LocalItem = { id: string; value: any; updatedAt: number };

export default function OfflineLibrary() {
  const { user } = useAuth();
  const [blobs, setBlobs] = useState<LocalBlob[]>([]);
  const [kbFolders, setKbFolders] = useState<any[]>([]);
  const [kbFiles, setKbFiles] = useState<LocalItem[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [busy, setBusy] = useState(true);
  const [isOnline, setIsOnline] = useState(typeof navigator !== "undefined" ? navigator.onLine : false);
  const [expandedFolder, setExpandedFolder] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!user?.id) return;
    setBusy(true);
    try {
      const [savedBlobs, folders, files, projectRows] = await Promise.all([
        getOfflineBlobs(user.id),
        getLocalRecords<any[]>(user.id, "kbFolders"),
        getLocalRecords<any[]>(user.id, "kbFiles"),
        getLocalRecords<any[]>(user.id, "projects"),
      ]);
      setBlobs(savedBlobs.sort((a,b) => b.updatedAt-a.updatedAt));
      setKbFolders(folders.flatMap(row => Array.isArray(row.value) ? row.value : []));
      setKbFiles(files);
      setProjects(projectRows.flatMap(row => Array.isArray(row.value) ? row.value : []));
    } catch (error) {
      console.error("Could not read offline library:", error);
    } finally { setBusy(false); }
  }, [user?.id]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { const online=()=>setIsOnline(true); const offline=()=>setIsOnline(false); window.addEventListener("online",online); window.addEventListener("offline",offline); return()=>{window.removeEventListener("online",online);window.removeEventListener("offline",offline);}; }, []);
  const lectureFolders = useMemo(() => { const groups=new Map<string,LocalBlob[]>(); for(const item of blobs){const m=item.metadata||{};const key=String(m.pageId||[m.notebookId||"unfiled",m.topicId||"lecture",m.startedAt||item.id].join(":"));groups.set(key,[...(groups.get(key)||[]),item]);} return Array.from(groups.entries()).map(([id,items])=>({id,items,title:String(items[0]?.metadata.topicName||"Saved lecture"),date:items[0]?.updatedAt||Date.now()})).sort((a,b)=>b.date-a.date); },[blobs]);

  const downloadBlob = (item: LocalBlob) => {
    const url = URL.createObjectURL(item.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = String(item.metadata.name || item.id);
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const mediaType = (item: LocalBlob) => {
    const role = String(item.metadata.role || "");
    if (role.includes("photo") || item.blob.type.startsWith("image/")) return "image";
    if (role.includes("recording") || item.blob.type.startsWith("audio/")) return "audio";
    return "file";
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
        <div className="w-full max-w-4xl mx-auto px-3 sm:px-4 py-3 flex items-center gap-2 sm:gap-3">
          <Link href="/dashboard"><Button variant="ghost" size="icon"><ArrowLeft className="w-5 h-5"/></Button></Link>
          <div className="flex-1 min-w-0"><h1 className="font-bold text-lg">Offline Library</h1><p className="text-xs text-muted-foreground">Files saved on this device</p></div>
          <Button size="sm" variant="outline" onClick={() => void refresh()} disabled={busy}><RefreshCw className={`w-4 h-4 mr-2 ${busy ? "animate-spin" : ""}`}/>Refresh</Button>
        </div>
      </header>
      <main className="w-full max-w-4xl mx-auto px-3 sm:px-4 py-4 pb-24 space-y-5 overflow-x-hidden">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Card><CardContent className="p-3"><Music className="w-5 h-5 mb-2 text-primary"/><p className="text-xl font-bold">{blobs.filter(x=>mediaType(x)==="audio").length}</p><p className="text-xs text-muted-foreground">Recordings</p></CardContent></Card>
          <Card><CardContent className="p-3"><ImageIcon className="w-5 h-5 mb-2 text-primary"/><p className="text-xl font-bold">{blobs.filter(x=>mediaType(x)==="image").length}</p><p className="text-xs text-muted-foreground">Board images</p></CardContent></Card>
          <Card><CardContent className="p-3"><FolderOpen className="w-5 h-5 mb-2 text-primary"/><p className="text-xl font-bold">{kbFolders.length}</p><p className="text-xs text-muted-foreground">KB folders</p></CardContent></Card>
          <Card><CardContent className="p-3"><Briefcase className="w-5 h-5 mb-2 text-primary"/><p className="text-xl font-bold">{projects.length}</p><p className="text-xs text-muted-foreground">Projects</p></CardContent></Card>
        </div>

        <section className="space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold flex items-center gap-2"><HardDrive className="w-4 h-4"/> Offline lecture folders</h2><Badge variant="secondary">{lectureFolders.length} folders</Badge></div>
          {!lectureFolders.length && !busy && <Card><CardContent className="p-5 text-center text-sm text-muted-foreground">No local lectures yet. Stop a recording to save it on this device.</CardContent></Card>}
          {lectureFolders.map(folder=>{const open=expandedFolder===folder.id;const audio=folder.items.filter(x=>mediaType(x)==="audio");const images=folder.items.filter(x=>mediaType(x)==="image");return <Card key={folder.id} className="overflow-hidden"><CardContent className="p-3 space-y-3">
            <button className="w-full flex items-center gap-3 text-left min-w-0" onClick={()=>setExpandedFolder(open?null:folder.id)}><FolderOpen className="w-5 h-5 shrink-0"/><span className="flex-1 min-w-0"><span className="block text-sm font-semibold truncate">{folder.title}</span><span className="block text-xs text-muted-foreground">{audio.length} recording(s) · {images.length} board image(s) · {new Date(folder.date).toLocaleString()}</span></span>{open?<ChevronDown className="w-4 h-4"/>:<ChevronRight className="w-4 h-4"/>}</button>
            {open && <><div className="space-y-2">{folder.items.map(item=>{const type=mediaType(item);return <div key={item.id} className="flex items-center gap-2 rounded-md border p-2 min-w-0">{type==="audio"?<Music className="w-4 h-4 shrink-0"/>:<ImageIcon className="w-4 h-4 shrink-0"/>}<span className="flex-1 min-w-0 text-xs truncate">{String(item.metadata.name||(type==="audio"?"Lecture recording":"Board image"))} · {Math.max(1,Math.round(item.blob.size/1024))} KB</span>{type==="audio"&&<Button size="icon" variant="ghost" className="shrink-0" onClick={()=>{const u=URL.createObjectURL(item.blob);const a=new Audio(u);void a.play();a.onended=()=>URL.revokeObjectURL(u);}}><Play className="w-4 h-4"/></Button>}<Button size="icon" variant="ghost" className="shrink-0" onClick={()=>downloadBlob(item)}><Download className="w-4 h-4"/></Button></div>;})}</div>
            <Button className="w-full" disabled={!isOnline} onClick={()=>{window.location.href="/live-session";}}><BookOpen className="w-4 h-4 mr-2"/>Generate My Note</Button>{!isOnline&&<p className="text-xs text-muted-foreground">Connect to the internet to generate the transcript and notes. Your media stays saved locally.</p>}</>}
          </CardContent></Card>;})}
        </section>

        <section className="space-y-3">
          <h2 className="font-semibold flex items-center gap-2"><FolderOpen className="w-4 h-4"/> Knowledge Base saved locally</h2>
          <Card><CardContent className="p-4 space-y-2">
            {kbFolders.length ? kbFolders.map((folder:any)=><div key={folder.id} className="flex items-center justify-between gap-2 text-sm border-b last:border-0 py-2"><span className="truncate">{folder.name}</span><Badge variant={folder.isPendingSync?"secondary":"outline"}>{folder.isPendingSync?"Waiting to sync":"On device"}</Badge></div>) : <p className="text-sm text-muted-foreground">No cached Knowledge Base folders found.</p>}
            <p className="text-xs text-muted-foreground">{kbFiles.reduce((n,row)=>n+(Array.isArray(row.value)?row.value.length:0),0)} cached file entries across folders.</p>
            <Link href="/knowledge-base"><Button variant="outline" size="sm">Open Knowledge Base</Button></Link>
          </CardContent></Card>
        </section>

        <section className="space-y-3">
          <h2 className="font-semibold flex items-center gap-2"><Briefcase className="w-4 h-4"/> Project Workspace saved locally</h2>
          <Card><CardContent className="p-4 space-y-2">
            {projects.length ? projects.map((project:any)=><div key={project.id} className="flex items-center justify-between gap-2 text-sm border-b last:border-0 py-2"><span className="truncate">{project.name}</span><Badge variant={project.isPendingSync?"secondary":"outline"}>{project.isPendingSync?"Waiting to sync":"On device"}</Badge></div>) : <p className="text-sm text-muted-foreground">No cached projects found.</p>}
            <Link href="/project-workspace"><Button variant="outline" size="sm">Open Project Workspace</Button></Link>
          </CardContent></Card>
        </section>
      </main>
    </div>
  );
}
