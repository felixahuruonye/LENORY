import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { getLocalRecords, getOfflineBlobs, deleteOfflineBlob } from "@/lib/offlineDatabase";
import { checkLenoryAppUpdate } from "@/components/UpdateAvailableBanner";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ArrowLeft, RefreshCw, Download, Play, Pause, X, Image as ImageIcon, Music, FolderOpen, Briefcase, Trash2, HardDrive, Sparkles, ChevronDown, ChevronRight } from "lucide-react";

type LocalBlob = { id: string; blob: Blob; metadata: Record<string, unknown>; updatedAt: number };
type LocalItem = { id: string; value: any; updatedAt: number };
type LectureFolder = { id: string; notebookId: string; topicId: string; pageId: string; title: string; items: LocalBlob[] };

export default function OfflineLibrary() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [, setLocation] = useLocation();
  const [blobs, setBlobs] = useState<LocalBlob[]>([]);
  const [kbFolders, setKbFolders] = useState<any[]>([]);
  const [kbFiles, setKbFiles] = useState<LocalItem[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [busy, setBusy] = useState(true);
  const [isOnline, setIsOnline] = useState(typeof navigator !== "undefined" ? navigator.onLine : false);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});
  const [previewImage, setPreviewImage] = useState<{ url: string; name: string } | null>(null);
  const [currentAudioId, setCurrentAudioId] = useState<string | null>(null);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [audioProgress, setAudioProgress] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const refresh = useCallback(async () => {
    if (!user?.id) return;
    setBusy(true);
    try {
      const [savedBlobs, folders, files, projectRows] = await Promise.all([
        getOfflineBlobs(user.id), getLocalRecords<any[]>(user.id, "kbFolders"),
        getLocalRecords<any[]>(user.id, "kbFiles"), getLocalRecords<any[]>(user.id, "projects"),
      ]);
      setBlobs(savedBlobs.sort((a,b) => b.updatedAt-a.updatedAt));
      setKbFolders(folders.flatMap(row => Array.isArray(row.value) ? row.value : []));
      setKbFiles(files); setProjects(projectRows.flatMap(row => Array.isArray(row.value) ? row.value : []));
    } catch (error) { console.error("Could not read offline library:", error); }
    finally { setBusy(false); }
  }, [user?.id]);

  useEffect(() => {
    void refresh();
    const onResume = () => { if (document.visibilityState !== "hidden") void refresh(); };
    window.addEventListener("pageshow", onResume);
    window.addEventListener("focus", onResume);
    document.addEventListener("visibilitychange", onResume);
    return () => {
      window.removeEventListener("pageshow", onResume);
      window.removeEventListener("focus", onResume);
      document.removeEventListener("visibilitychange", onResume);
    };
  }, [refresh]);

  // Keep object URLs alive for as long as their local blobs are in the gallery.
  // This makes image thumbnails and the full-screen viewer work without internet.
  useEffect(() => {
    const next: Record<string, string> = {};
    for (const item of blobs) {
      if (mediaType(item) !== "image") continue;
      // Some camera/browser paths persist a Blob with an empty MIME type.
      // Give the browser an explicit image type so offline decoding works.
      const mime = item.blob.type || String(item.metadata.mimeType || "image/jpeg");
      const previewBlob = item.blob.type ? item.blob : new Blob([item.blob], { type: mime });
      next[item.id] = URL.createObjectURL(previewBlob);
    }
    setImageUrls(next);
    return () => Object.values(next).forEach(url => URL.revokeObjectURL(url));
  }, [blobs]);

  useEffect(() => {
    return () => {
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        URL.revokeObjectURL(audio.src);
        audioRef.current = null;
      }
    };
  }, []);

  const toggleAudio = async (item: LocalBlob) => {
    const existing = audioRef.current;
    if (currentAudioId === item.id && existing) {
      if (existing.paused) {
        try { await existing.play(); } catch (error) {
          console.error("Could not resume offline recording:", error);
          setIsAudioPlaying(false);
        }
      } else {
        existing.pause();
      }
      return;
    }

    if (existing) {
      existing.pause();
      existing.ontimeupdate = null;
      existing.onloadedmetadata = null;
      URL.revokeObjectURL(existing.src);
    }
    const audioMime = item.blob.type || String(item.metadata.mimeType || "audio/webm");
    const playableBlob = item.blob.type ? item.blob : new Blob([item.blob], { type: audioMime });
    const audioUrl = URL.createObjectURL(playableBlob);
    const audio = new Audio(audioUrl);
    audio.preload = "metadata";
    audioRef.current = audio;
    setCurrentAudioId(item.id);
    setIsAudioPlaying(false);
    setAudioProgress(0);
    const metaDuration = Number(item.metadata.duration || item.metadata.durationSec || 0);
    setAudioDuration(Number.isFinite(metaDuration) && metaDuration > 0 ? metaDuration : 0);
    audio.onplay = () => setIsAudioPlaying(true);
    audio.onpause = () => setIsAudioPlaying(false);
    audio.onended = () => {
      setIsAudioPlaying(false);
      setAudioProgress(audio.duration || metaDuration || 0);
    };
    audio.onerror = () => {
      setIsAudioPlaying(false);
      console.error("Could not play this saved offline recording.");
    };
    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setAudioDuration(audio.duration);
      }
    };
    audio.ontimeupdate = () => {
      if (Number.isFinite(audio.currentTime)) setAudioProgress(audio.currentTime);
    };
    try {
      await audio.play();
    } catch (error) {
      console.error("Could not play offline recording:", error);
      setIsAudioPlaying(false);
    }
  };

  const seekAudio = (seconds: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(seconds)) return;
    try {
      audio.currentTime = Math.max(0, Math.min(seconds, audio.duration || seconds));
      setAudioProgress(audio.currentTime);
    } catch (error) {
      console.warn("Seek not supported for this offline recording:", error);
    }
  };

  const formatTime = (seconds: number) => {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
  };
  useEffect(() => {
    const online = () => setIsOnline(true), offline = () => setIsOnline(false);
    window.addEventListener("online", online); window.addEventListener("offline", offline);
    return () => { window.removeEventListener("online", online); window.removeEventListener("offline", offline); };
  }, []);

  const mediaType = (item: LocalBlob) => {
    const role = String(item.metadata.role || "").toLowerCase();
    const mime = String(item.blob.type || item.metadata.mimeType || "").toLowerCase();
    const source = String(item.metadata.source || "").toLowerCase();
    if (role.includes("photo") || mime.startsWith("image/")) return "image";
    if (role.includes("recording") || mime.startsWith("audio/") || source === "write-my-note") return "audio";
    return "file";
  };
  const topicNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of kbFiles) if (Array.isArray(row.value)) for (const file of row.value) if (file?.id) map.set(String(file.id), String(file.name || "Lecture"));
    return map;
  }, [kbFiles]);
  const notebookNames = useMemo(() => new Map<string, string>(kbFolders.map(folder => [String(folder.id), String(folder.name || "Notebook")])), [kbFolders]);
  const lectureFolders = useMemo<LectureFolder[]>(() => {
    const groups = new Map<string, LectureFolder>();
    for (const item of blobs) {
      if (mediaType(item) === "file") continue;
      const notebookId = String(item.metadata.notebookId || "");
      const topicId = String(item.metadata.topicId || "");
      // Media share a draft session while recording and a permanent page ID after saving.
      const pageId = String(item.metadata.pageId || item.metadata.sessionId || item.metadata.draftSessionId ||
        item.metadata.recordingId || item.id.replace(/^live-(recording|photo)-/, ""));
      const groupId = [notebookId || "local", topicId || "unassigned", pageId].join(":");
      let group = groups.get(groupId);
      if (!group) {
        const pageLabel = pageId ? pageId.replace(/^page_/, "Lecture ") : "Saved lecture";
        group = { id: groupId, notebookId, topicId, pageId, title: topicNames.get(topicId) || pageLabel, items: [] };
        groups.set(groupId, group);
      }
      group.items.push(item);
    }
    return [...groups.values()].sort((a,b) => Math.max(...b.items.map(x=>x.updatedAt)) - Math.max(...a.items.map(x=>x.updatedAt)));
  }, [blobs, topicNames]);

  const downloadBlob = (item: LocalBlob) => {
    const url = URL.createObjectURL(item.blob), a = document.createElement("a");
    a.href = url; a.download = String(item.metadata.name || item.id); a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };
  const toggleFolder = (id: string) => setExpanded(current => current.includes(id) ? current.filter(x=>x!==id) : [...current,id]);
  const generateNote = (folder: LectureFolder) => {
    if (!isOnline || !folder.notebookId || !folder.topicId) return;
    setLocation(`/live-session?offlineGenerate=1&notebookId=${encodeURIComponent(folder.notebookId)}&topicId=${encodeURIComponent(folder.topicId)}&pageId=${encodeURIComponent(folder.pageId)}`);
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur">
        <div className="max-w-4xl mx-auto w-full px-3 sm:px-4 py-3 flex items-center gap-2 sm:gap-3">
          <Link href="/dashboard"><Button variant="ghost" size="icon" className="shrink-0"><ArrowLeft className="w-5 h-5"/></Button></Link>
          <div className="flex-1 min-w-0"><h1 className="font-bold text-lg">Offline Library</h1><p className="text-xs text-muted-foreground">Files saved on this device</p></div>
          <Badge variant={isOnline ? "outline" : "secondary"} className="shrink-0">{isOnline ? "Online" : "Offline"}</Badge>
          <Button size="sm" variant="outline" className="shrink-0 px-2 sm:px-3" disabled={checkingUpdate} onClick={async () => {
            setCheckingUpdate(true);
            try {
              const status = await checkLenoryAppUpdate();
              if (status === "updated") toast({ title: "Update ready", description: "Tap Refresh on the purple banner to load the new version." });
              else if (status === "current") toast({ title: "You are up to date", description: "No newer app version is waiting." });
              else if (status === "offline") toast({ title: "Go online to check for updates", variant: "destructive" });
              else toast({ title: "Could not check for updates" });
            } finally { setCheckingUpdate(false); }
          }}><RefreshCw className={`w-4 h-4 sm:mr-2 ${checkingUpdate ? "animate-spin" : ""}`}/><span className="hidden sm:inline">{checkingUpdate ? "Checking…" : "App update"}</span></Button>
          <Button size="sm" variant="outline" className="shrink-0 px-2 sm:px-3" onClick={() => void refresh()} disabled={busy}><RefreshCw className={`w-4 h-4 sm:mr-2 ${busy ? "animate-spin" : ""}`}/><span className="hidden sm:inline">Refresh</span></Button>
        </div>
      </header>
      <main className="w-full max-w-4xl mx-auto px-3 sm:px-4 py-4 space-y-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
          <Card><CardContent className="p-3"><Music className="w-5 h-5 mb-2 text-primary"/><p className="text-xl font-bold">{blobs.filter(x=>mediaType(x)==="audio").length}</p><p className="text-xs text-muted-foreground">Recordings</p></CardContent></Card>
          <Card><CardContent className="p-3"><ImageIcon className="w-5 h-5 mb-2 text-primary"/><p className="text-xl font-bold">{blobs.filter(x=>mediaType(x)==="image").length}</p><p className="text-xs text-muted-foreground">Board images</p></CardContent></Card>
          <Card><CardContent className="p-3"><FolderOpen className="w-5 h-5 mb-2 text-primary"/><p className="text-xl font-bold">{kbFolders.length}</p><p className="text-xs text-muted-foreground">KB folders</p></CardContent></Card>
          <Card><CardContent className="p-3"><Briefcase className="w-5 h-5 mb-2 text-primary"/><p className="text-xl font-bold">{projects.length}</p><p className="text-xs text-muted-foreground">Projects</p></CardContent></Card>
        </div>
        <section className="space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2"><h2 className="font-semibold flex items-center gap-2 min-w-0"><HardDrive className="w-4 h-4 shrink-0"/><span className="truncate">Saved recordings and board images</span></h2><Badge variant="secondary" className="shrink-0">{lectureFolders.length} folders</Badge></div>
          {!lectureFolders.length && !busy && <Card><CardContent className="p-5 text-center text-sm text-muted-foreground">No local lecture media saved yet. Start a live recording, capture board photos, then stop the recording — media is stored on this device automatically.</CardContent></Card>}
          <div className="space-y-3">
            {lectureFolders.map(folder => {
              const opened = expanded.includes(folder.id);
              const audioCount = folder.items.filter(x=>mediaType(x)==="audio").length;
              const imageCount = folder.items.filter(x=>mediaType(x)==="image").length;
              const notebookName = notebookNames.get(folder.notebookId) || "Offline recordings";
              return <Card key={folder.id} className="overflow-hidden"><CardContent className="p-0">
                <button type="button" onClick={()=>toggleFolder(folder.id)} className="w-full min-w-0 flex items-center gap-3 p-3 sm:p-4 text-left hover:bg-muted/40">
                  <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0"><FolderOpen className="w-5 h-5 text-primary"/></div>
                  <div className="flex-1 min-w-0"><p className="font-semibold text-sm truncate">{folder.title}</p><p className="text-xs text-muted-foreground truncate">{notebookName} · {audioCount} recording{audioCount===1?"":"s"} · {imageCount} board image{imageCount===1?"":"s"}</p></div>
                  {opened ? <ChevronDown className="w-4 h-4 shrink-0"/> : <ChevronRight className="w-4 h-4 shrink-0"/>}
                </button>
                {opened && <div className="border-t p-3 sm:p-4 space-y-3"><div className="space-y-2">
                  {folder.items.map(item => {
                    const type = mediaType(item);
                    const name = String(item.metadata.name || (type === "audio" ? "Lecture recording" : "Board image"));
                    const metaDuration = Number(item.metadata.duration || item.metadata.durationSec || 0);
                    const savedAt = Number(item.metadata.savedAt || item.updatedAt || 0);
                    const when = savedAt ? new Date(savedAt).toLocaleString() : "";
                    const isActive = currentAudioId === item.id;
                    const displayDuration = isActive && audioDuration > 0 ? audioDuration : metaDuration;
                    return (
                      <div key={item.id} className="rounded-lg border p-2 sm:p-3 space-y-2 min-w-0">
                        <div className="flex min-w-0 items-center gap-2">
                          {type === "image" && imageUrls[item.id] ? (
                            <button type="button" onClick={() => setPreviewImage({ url: imageUrls[item.id], name })} className="w-12 h-12 rounded-md border bg-muted shrink-0 overflow-hidden" aria-label={`Open full image: ${name}`}>
                              <img src={imageUrls[item.id]} alt={name} className="w-full h-full object-cover" />
                            </button>
                          ) : (
                            <div className="w-10 h-10 rounded-md bg-primary/10 flex items-center justify-center shrink-0">{type === "audio" ? <Music className="w-5 h-5" /> : <ImageIcon className="w-5 h-5" />}</div>
                          )}
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium truncate">{name}</p>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {item.blob.type || String(item.metadata.mimeType || "Local file")} · {Math.max(1, Math.round(item.blob.size / 1024))} KB
                              {displayDuration > 0 ? ` · ${formatTime(displayDuration)}` : ""}
                              {when ? ` · ${when}` : ""}
                            </p>
                          </div>
                          {type === "audio" && (
                            <div className="flex shrink-0 items-center gap-1">
                              {isActive && <span className="text-[10px] sm:text-[11px] font-semibold text-primary whitespace-nowrap">{isAudioPlaying ? "Playing" : "Paused"}</span>}
                              <Button size="icon" variant={isActive && isAudioPlaying ? "secondary" : "ghost"} className="shrink-0" onClick={() => void toggleAudio(item)} title={isActive && isAudioPlaying ? "Pause recording" : "Play recording"} aria-label={isActive && isAudioPlaying ? "Pause recording" : "Play recording"}>
                                {isActive && isAudioPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                              </Button>
                            </div>
                          )}
                          {type === "image" && imageUrls[item.id] && <span className="text-[10px] text-muted-foreground shrink-0 hidden sm:inline">Tap image</span>}
                          <Button size="icon" variant="ghost" className="shrink-0" onClick={() => downloadBlob(item)} title="Download"><Download className="w-4 h-4" /></Button>
                          <Button size="icon" variant="ghost" className="shrink-0" onClick={async () => { if (confirm("Delete this local file from this device?")) { await deleteOfflineBlob(user!.id, item.id); await refresh(); } }} title="Delete local copy"><Trash2 className="w-4 h-4" /></Button>
                        </div>
                        {type === "audio" && isActive && (
                          <div className="pl-0 sm:pl-12 space-y-1">
                            <input
                              type="range"
                              min={0}
                              max={Math.max(1, displayDuration || 1)}
                              step={0.1}
                              value={Math.min(audioProgress, displayDuration || audioProgress)}
                              onChange={(e) => seekAudio(Number(e.target.value))}
                              className="w-full accent-primary"
                              aria-label="Seek recording"
                            />
                            <div className="flex justify-between text-[10px] text-muted-foreground tabular-nums">
                              <span>{formatTime(audioProgress)}</span>
                              <span>{formatTime(displayDuration)}</span>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div><div className="flex flex-col sm:flex-row gap-2">
                  <Button className="w-full sm:w-auto gap-2" disabled={!isOnline || !folder.notebookId || !folder.topicId || !folder.items.some(x=>mediaType(x)==="audio")} onClick={()=>generateNote(folder)}><Sparkles className="w-4 h-4"/>Generate My Note</Button>
                  {!isOnline && <p className="text-xs text-muted-foreground self-center">Connect to the internet to generate your Smart Note.</p>}
                  {isOnline && !folder.items.some(x=>mediaType(x)==="audio") && <p className="text-xs text-muted-foreground self-center">This folder has no saved recording.</p>}
                </div></div>}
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
      {previewImage && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/95 p-2 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={previewImage.name}
          onClick={() => setPreviewImage(null)}
        >
          <div className="absolute top-3 right-3 z-[101] flex items-center gap-2">
            <span className="max-w-[65vw] truncate rounded-md bg-black/60 px-3 py-2 text-xs text-white">{previewImage.name}</span>
            <Button type="button" variant="secondary" size="icon" onClick={() => setPreviewImage(null)} aria-label="Close image preview">
              <X className="w-5 h-5" />
            </Button>
          </div>
          <img
            src={previewImage.url}
            alt={previewImage.name}
            className="max-h-[88dvh] max-w-full object-contain"
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}