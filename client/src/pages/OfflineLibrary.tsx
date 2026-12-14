import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { getLocalRecords, getOfflineBlobs, deleteOfflineBlob } from "@/lib/offlineDatabase";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ArrowLeft, RefreshCw, Download, Play, Image as ImageIcon, Music, FolderOpen, FileText, Briefcase, Trash2, HardDrive } from "lucide-react";

type LocalBlob = { id: string; blob: Blob; metadata: Record<string, unknown>; updatedAt: number };
type LocalItem = { id: string; value: any; updatedAt: number };

export default function OfflineLibrary() {
  const { user } = useAuth();
  const [blobs, setBlobs] = useState<LocalBlob[]>([]);
  const [kbFolders, setKbFolders] = useState<any[]>([]);
  const [kbFiles, setKbFiles] = useState<LocalItem[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [busy, setBusy] = useState(true);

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
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center gap-3">
          <Link href="/dashboard"><Button variant="ghost" size="icon"><ArrowLeft className="w-5 h-5"/></Button></Link>
          <div className="flex-1 min-w-0"><h1 className="font-bold text-lg">Offline Library</h1><p className="text-xs text-muted-foreground">Files saved on this device</p></div>
          <Button size="sm" variant="outline" onClick={() => void refresh()} disabled={busy}><RefreshCw className={`w-4 h-4 mr-2 ${busy ? "animate-spin" : ""}`}/>Refresh</Button>
        </div>
      </header>
      <main className="max-w-4xl mx-auto p-4 space-y-6">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Card><CardContent className="p-3"><Music className="w-5 h-5 mb-2 text-primary"/><p className="text-xl font-bold">{blobs.filter(x=>mediaType(x)==="audio").length}</p><p className="text-xs text-muted-foreground">Recordings</p></CardContent></Card>
          <Card><CardContent className="p-3"><ImageIcon className="w-5 h-5 mb-2 text-primary"/><p className="text-xl font-bold">{blobs.filter(x=>mediaType(x)==="image").length}</p><p className="text-xs text-muted-foreground">Board images</p></CardContent></Card>
          <Card><CardContent className="p-3"><FolderOpen className="w-5 h-5 mb-2 text-primary"/><p className="text-xl font-bold">{kbFolders.length}</p><p className="text-xs text-muted-foreground">KB folders</p></CardContent></Card>
          <Card><CardContent className="p-3"><Briefcase className="w-5 h-5 mb-2 text-primary"/><p className="text-xl font-bold">{projects.length}</p><p className="text-xs text-muted-foreground">Projects</p></CardContent></Card>
        </div>

        <section className="space-y-3">
          <div className="flex items-center justify-between"><h2 className="font-semibold flex items-center gap-2"><HardDrive className="w-4 h-4"/> Saved recordings and images</h2><Badge variant="secondary">{blobs.length} files</Badge></div>
          {!blobs.length && !busy && <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">No local media saved yet. Record a lecture or capture a board image and it will appear here.</CardContent></Card>}
          <div className="grid gap-3 sm:grid-cols-2">
            {blobs.map(item => {
              const type=mediaType(item);
              const name=String(item.metadata.name || (type==="audio" ? "Lecture recording" : type==="image" ? "Board image" : item.id));
              return <Card key={item.id}><CardContent className="p-3 flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">{type==="audio"?<Music className="w-5 h-5"/>:type==="image"?<ImageIcon className="w-5 h-5"/>:<FileText className="w-5 h-5"/>}</div>
                <div className="flex-1 min-w-0"><p className="font-medium text-sm truncate">{name}</p><p className="text-xs text-muted-foreground">{item.blob.type || "Local file"} · {Math.max(1,Math.round(item.blob.size/1024))} KB</p><Badge variant="outline" className="mt-1 text-[10px]">Saved on device</Badge></div>
                {type==="audio" && <Button size="icon" variant="ghost" onClick={()=>{const u=URL.createObjectURL(item.blob);const a=new Audio(u);void a.play();a.onended=()=>URL.revokeObjectURL(u);}} title="Play"><Play className="w-4 h-4"/></Button>}
                <Button size="icon" variant="ghost" onClick={()=>downloadBlob(item)} title="Download"><Download className="w-4 h-4"/></Button>
                <Button size="icon" variant="ghost" onClick={async()=>{if(confirm("Delete this local file from this device?")){await deleteOfflineBlob(user!.id,item.id);await refresh();}}} title="Delete local copy"><Trash2 className="w-4 h-4"/></Button>
              </CardContent></Card>;
            })}
          </div>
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
