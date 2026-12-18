import { useState, useRef, useEffect, useCallback } from "react";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  Mic, Square, Pause, Play, ArrowLeft, Loader2, BookOpen, X, Trash2, Search,
  Upload, Plus, Folder, Share2, Camera, Pencil, Save, FileText, MessageSquare, Eye,
  ChevronRight, HardDrive, Link2, Globe, Lock, AlertTriangle, Image as ImageIcon,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import { useToast } from "@/hooks/use-toast";
import HandwrittenDigitize, { type DigitizeResult } from "@/components/notes/HandwrittenDigitize";
import { supabase } from "@/lib/supabase";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getAuthHeaders } from "@/lib/queryClient";
import { getLocalRecord, putLocalRecord, deleteLocalRecord, putOfflineBlob, getOfflineBlob, enqueueOfflineOperation } from "@/lib/offlineDatabase";

const FOLDER_STORAGE_LIMIT = 100 * 1024 * 1024;
const TOPIC_STORAGE_LIMIT = 50 * 1024 * 1024;
const FOLDER_COLORS = ["bg-emerald-500","bg-blue-500","bg-purple-500","bg-amber-500","bg-rose-500","bg-cyan-500","bg-indigo-500","bg-orange-500"];

type View = "home" | "notebook" | "topic" | "recording" | "transcript" | "formatted";

interface NotebookMeta { academicSession?: string; semester?: string; lecturer?: string; tags?: string[]; }
interface Notebook {
  id: string; name: string; description?: string | null;
  storage_used?: number; storageUsed?: number; created_at?: string; updated_at?: string; meta?: NotebookMeta;
}
interface TopicFile {
  id: string; name: string; size_bytes?: number; sizeBytes?: number;
  extracted_text?: string | null; extractedText?: string | null; created_at?: string; createdAt?: string;
}
interface TopicPage {
  id: string;
  pageNumber: number;
  title?: string;
  createdAt: string;
  transcript?: string;
  formattedNotes?: string;
  segments?: Array<{ text: string; start: number; end: number; speaker?: string }>;
  duration?: number;
  photos?: string[];
  /** Local IndexedDB blob IDs for photos captured while offline. */
  photoBlobIds?: string[];
  language?: string;
  photoCount?: number;
  hasRecording?: boolean;
  recordingUrl?: string;
  recordingBlobId?: string;
  uploadedFiles?: Array<{ name: string; type: string; size?: number; url?: string }>;
  /** Full enhanced edition from Smart Note (LENORY recorder only) */
  enhancedNotes?: string;
  /** Summarized section under enhanced edition */
  summaryNotes?: string;
  /** How this page's audio was captured */
  recordingSource?: "lenory" | "upload" | "video" | "scan" | "unknown";
}
/** v2 multi-page topic document (legacy single-page fields still accepted) */
interface TopicPayload {
  version?: number;
  pages?: TopicPage[];
  // legacy single-page fields
  transcript?: string; formattedNotes?: string;
  segments?: Array<{ text: string; start: number; end: number; speaker?: string }>;
  duration?: number; photos?: string[]; language?: string;
  photoCount?: number; hasRecording?: boolean;
  recordingUrl?: string;
  uploadedFiles?: Array<{ name: string; type: string; size?: number; url?: string }>;
}
interface TranscriptSegment { text: string; start: number; end: number; speaker?: string; }

/** Real topic documents only — exclude board/scan media that polluted the topic list */
function isTopicFile(f: any): boolean {
  const type = String(f.file_type || f.fileType || f.type || "").toLowerCase();
  const src = String(f.source_type || f.sourceType || "").toLowerCase();
  if (src === "write_my_note_media") return false;
  if (["image", "audio", "video", "upload"].includes(type)) return false;
  const name = String(f.name || "");
  if (/^scan-/i.test(name)) return false;
  return true;
}

function parseMeta(description?: string | null): NotebookMeta {
  if (!description) return {};
  try { const j = JSON.parse(description); if (j && typeof j === "object") return j; } catch {}
  return {};
}
function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60); const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}
function colorForId(id: string): string {
  let h = 0; for (let i = 0; i < id.length; i++) h = (h + id.charCodeAt(i) * 17) % FOLDER_COLORS.length;
  return FOLDER_COLORS[h];
}
function relativeTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso); const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return "Today"; if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`; return d.toLocaleDateString();
}
function parseTopicPayload(raw?: string | null): TopicPayload {
  if (!raw) return { version: 2, pages: [] };
  try {
    const j = JSON.parse(raw);
    if (j && typeof j === "object") {
      // Already multi-page
      if (Array.isArray(j.pages)) return { version: 2, pages: j.pages, ...j };
      // Legacy single blob → migrate to one page
      if (j.transcript || j.formattedNotes || j.recordingUrl || j.photos) {
        const page: TopicPage = {
          id: j.id || `page_legacy_${Date.now()}`,
          pageNumber: 1,
          title: j.title || "Page 1",
          createdAt: j.createdAt || new Date().toISOString(),
          transcript: j.transcript,
          formattedNotes: j.formattedNotes,
          segments: j.segments,
          duration: j.duration,
          photos: j.photos,
          language: j.language,
          photoCount: j.photoCount,
          hasRecording: j.hasRecording,
          recordingUrl: j.recordingUrl,
          uploadedFiles: j.uploadedFiles,
        };
        return { version: 2, pages: [page] };
      }
      return j;
    }
  } catch {}
  return {
    version: 2,
    pages: [{
      id: `page_raw_${Date.now()}`,
      pageNumber: 1,
      title: "Page 1",
      createdAt: new Date().toISOString(),
      transcript: raw || "",
    }],
  };
}

function getTopicPages(payload: TopicPayload): TopicPage[] {
  if (Array.isArray(payload.pages) && payload.pages.length) {
    return [...payload.pages].sort((a, b) => (a.pageNumber || 0) - (b.pageNumber || 0));
  }
  return [];
}

function loadPageIntoState(page: TopicPage | null | undefined) {
  if (!page) {
    return {
      transcript: "",
      formattedNotes: "",
      segments: [] as TranscriptSegment[],
      duration: 0,
      photos: [] as string[],
      photoBlobIds: [] as string[],
      recordingUrl: undefined as string | undefined,
      recordingBlobId: undefined as string | undefined,
      language: "",
    };
  }
  // Prefer explicit recordingUrl; else first audio entry in uploadedFiles (older saves)
  let recordingUrl = page.recordingUrl || undefined;
  if (!recordingUrl && Array.isArray(page.uploadedFiles)) {
    const audioFile = page.uploadedFiles.find(
      (f) => f?.url && (f.type === "audio" || f.type === "video" || /\.(mp3|wav|webm|m4a|ogg|mp4)$/i.test(f.name || ""))
    );
    if (audioFile?.url) recordingUrl = audioFile.url;
  }
  return {
    transcript: page.transcript || "",
    formattedNotes: page.formattedNotes || "",
    enhancedNotes: page.enhancedNotes || "",
    summaryNotes: page.summaryNotes || "",
    segments: page.segments || [],
    duration: page.duration || 0,
    photos: page.photos || [],
    photoBlobIds: page.photoBlobIds || [],
    recordingUrl,
    recordingBlobId: page.recordingBlobId,
    language: page.language || "",
    recordingSource: page.recordingSource || "unknown",
  };
}
async function authFetch(url: string, init: RequestInit = {}) {
  const headers = await getAuthHeaders();
  return fetch(url, { ...init, headers: { ...headers, ...(init.headers || {}) } });
}

async function idbPut(record: { id: string; blobs: Blob[]; meta: any }) {
  const userId = record.meta?.userId;
  if (!userId) throw new Error("A signed-in user is required to store a recording.");
  const blob = new Blob(record.blobs, { type: record.blobs[0]?.type || "audio/webm" });
  await putOfflineBlob(userId, "live-recording-" + record.id, blob, { ...record.meta, mimeType: blob.type });
}
async function idbPutDraft(record: { id: string; userId: string; notebookId: string; topicId: string; pageIndex: number; content: string; savedAt: number }) {
  await putLocalRecord(record.userId, "liveSessionDrafts", record.id, record);
}
async function idbGetDraft(id: string): Promise<any | null> {
  const userId = id.split(":")[0];
  return getLocalRecord(userId, "liveSessionDrafts", id);
}
async function idbDeleteDraft(id: string) {
  const userId = id.split(":")[0];
  await deleteLocalRecord(userId, "liveSessionDrafts", id);
}

export default function LiveSession() {
  const { user, isLoading: authLoading } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();

  const [view, setView] = useState<View>("home");
  const [selectedNotebook, setSelectedNotebook] = useState<Notebook | null>(null);
  const [selectedTopic, setSelectedTopic] = useState<TopicFile | null>(null);
  const [topicTab, setTopicTab] = useState<"live" | "note">("live");
  const [topicPages, setTopicPages] = useState<TopicPage[]>([]);
  const [selectedPageIndex, setSelectedPageIndex] = useState(0);
  const [playingSegIndex, setPlayingSegIndex] = useState<number | null>(null);
  const [editingSegIndex, setEditingSegIndex] = useState<number | null>(null);
  const [editSegDraft, setEditSegDraft] = useState("");
  const [selectedSegIndex, setSelectedSegIndex] = useState<number | null>(null);
  const [showAddSeg, setShowAddSeg] = useState(false);
  const [addSegText, setAddSegText] = useState("");
  const [addSegStart, setAddSegStart] = useState("");
  const [addSegSpeaker, setAddSegSpeaker] = useState("");
  const [speakers, setSpeakers] = useState<string[]>([]);
  const [isGapTranscribing, setIsGapTranscribing] = useState(false);
  const [isSegPlaying, setIsSegPlaying] = useState(false);
  const segAudioRef = useRef<HTMLAudioElement | null>(null);

  const [showCreateNotebook, setShowCreateNotebook] = useState(false);
  const [nbName, setNbName] = useState(""); const [nbSession, setNbSession] = useState("");
  const [nbSemester, setNbSemester] = useState(""); const [nbLecturer, setNbLecturer] = useState("");
  const [nbTags, setNbTags] = useState("");

  const [showCreateTopic, setShowCreateTopic] = useState(false);
  const [topicName, setTopicName] = useState("");
  const [showShare, setShowShare] = useState(false);
  const [sharePublic, setSharePublic] = useState(false);
  const [shareMode, setShareMode] = useState<"folder" | "pages">("folder");
  const [sharePageIds, setSharePageIds] = useState<string[]>([]);
  const [sharePreviewId, setSharePreviewId] = useState<string | null>(null);

  const [shareLink, setShareLink] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [showSearch, setShowSearch] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const [audioBlobs, setAudioBlobs] = useState<Blob[]>([]);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [photos, setPhotos] = useState<string[]>([]);
  const [showOfflineNotice, setShowOfflineNotice] = useState(false);
  const [showStartRecCard, setShowStartRecCard] = useState(false);
  const [quietPeriod, setQuietPeriod] = useState(false);
  const [autoPauseOnSilence, setAutoPauseOnSilence] = useState(false);
  const [showSilenceSettings, setShowSilenceSettings] = useState(false);
  const [videoUrlInput, setVideoUrlInput] = useState("");
  const [showVideoUrl, setShowVideoUrl] = useState(false);
  const [showDigitize, setShowDigitize] = useState(false);
  const [noteEditing, setNoteEditing] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [showScanPhotos, setShowScanPhotos] = useState(false);

  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isFormatting, setIsFormatting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [formattedNotes, setFormattedNotes] = useState("");
  const [enhancedNotes, setEnhancedNotes] = useState("");
  const [summaryNotes, setSummaryNotes] = useState("");
  const [recordingSource, setRecordingSource] = useState<"lenory" | "upload" | "video" | "scan" | "unknown">("unknown");
  const [isSmartNoteRunning, setIsSmartNoteRunning] = useState(false);

  const [detectedLanguage, setDetectedLanguage] = useState("");
  const [isEditingTranscript, setIsEditingTranscript] = useState(false);
  const [editDraft, setEditDraft] = useState("");

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const silenceMsRef = useRef(0);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const sessionIdRef = useRef(`rec_${Date.now()}`);
  // Keep a live duration counter that is safe to read from MediaRecorder callbacks.
  // React state alone is a stale-closure trap inside startRecording/onstop.
  const durationRef = useRef(0);
  // Blob IDs captured during the current recording; persisted immediately, not only on Save.
  const photoBlobIdsRef = useRef<string[]>([]);
  const offlineGalleryOpenKeyRef = useRef<string | null>(null);
  const [isOnline, setIsOnline] = useState(typeof navigator !== "undefined" ? navigator.onLine : false);

  const firstName = user?.firstName || user?.email?.split("@")[0] || "there";

  const { data: folders = [], isLoading: foldersLoading } = useQuery<Notebook[]>({
    queryKey: ["/api/kb/folders"],
    queryFn: async () => {
      const local = user?.id ? await getLocalRecord<any[]>(user.id, "kbFolders", "all") : null;
      if (!navigator.onLine) return (Array.isArray(local) ? local : []).map((f:any) => ({ ...f, storageUsed: f.storage_used ?? f.storageUsed ?? 0, meta: parseMeta(f.description) }));
      try {
        const res = await authFetch("/api/kb/folders");
        if (!res.ok) throw new Error("Failed to load notebooks");
        const data = await res.json();
        const folders = (data || []).map((f: any) => ({ ...f, storageUsed: f.storage_used ?? f.storageUsed ?? 0, meta: parseMeta(f.description) }));
        if (user?.id) await putLocalRecord(user.id, "kbFolders", "all", folders);
        return folders;
      } catch (error) {
        if (Array.isArray(local)) return local.map((f:any) => ({ ...f, storageUsed: f.storage_used ?? f.storageUsed ?? 0, meta: parseMeta(f.description) }));
        throw error;
      }
    },
    enabled: !!user,
  });

  const { data: topicFiles = [], isLoading: topicsLoading, refetch: refetchTopics } = useQuery<TopicFile[]>({
    queryKey: ["/api/kb/folders", selectedNotebook?.id, "files"],
    queryFn: async () => {
      if (!selectedNotebook) return [];
      const local = user?.id ? await getLocalRecord<any[]>(user.id, "kbFiles", selectedNotebook.id) : null;
      if (!navigator.onLine || String(selectedNotebook.id).startsWith("local-")) return (Array.isArray(local) ? local : []).filter(isTopicFile);
      try {
        const res = await authFetch(`/api/kb/folders/${selectedNotebook.id}`);
        if (!res.ok) throw new Error("Failed to load topics");
        const data = await res.json();
        const files = (Array.isArray(data) ? data : (data.files || [])).filter(isTopicFile);
        const pending = (Array.isArray(local) ? local : []).filter((f:any)=>f?.isPendingSync);
        const merged = [...files, ...pending.filter((f:any)=>!files.some((remote:any)=>remote.id===f.id))];
        if (user?.id) await putLocalRecord(user.id, "kbFiles", selectedNotebook.id, merged);
        return merged;
      } catch (error) {
        if (Array.isArray(local)) return local.filter(isTopicFile);
        throw error;
      }
    },
    enabled: !!user && !!selectedNotebook,
  });

  const createNotebookMutation = useMutation({
    mutationFn: async () => {
      const meta: NotebookMeta = {
        academicSession: nbSession || undefined, semester: nbSemester || undefined,
        lecturer: nbLecturer || undefined,
        tags: nbTags ? nbTags.split(",").map((t) => t.trim()).filter(Boolean) : undefined,
      };
      const res = await authFetch("/api/kb/folders", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: nbName.trim(), description: JSON.stringify(meta) }),
      });
      if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.message || "Failed to create notebook"); }
      return res.json();
    },
    onSuccess: (folder) => {
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders"] });
      setShowCreateNotebook(false); setNbName(""); setNbSession(""); setNbSemester(""); setNbLecturer(""); setNbTags("");
      toast({ title: "Notebook created", description: "100 MB storage allocated." });
      const nb: Notebook = { ...folder, storageUsed: 0, meta: parseMeta(folder.description) };
      setSelectedNotebook(nb); setView("notebook");
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const createTopicMutation = useMutation({
    mutationFn: async (name: string) => {
      if (!selectedNotebook) throw new Error("No notebook selected");
      const used = selectedNotebook.storageUsed ?? selectedNotebook.storage_used ?? 0;
      if (used >= FOLDER_STORAGE_LIMIT) throw new Error("Notebook storage full (100 MB). Upgrade or delete topics.");
      const payload: TopicPayload = { transcript: "", formattedNotes: "", segments: [], duration: 0, photos: [] };
      const res = await authFetch(`/api/kb/folders/${selectedNotebook.id}/files/text`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), content: JSON.stringify(payload) }),
      });
      if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.message || "Failed to create topic"); }
      return res.json();
    },
    onSuccess: (file) => {
      refetchTopics(); setShowCreateTopic(false); setTopicName(""); setSelectedTopic(file);
      setShowStartRecCard(true); setView("topic");
      toast({ title: "Topic created", description: "Up to 50 MB per topic file." });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const deleteTopicMutation = useMutation({
    mutationFn: async (fileId: string) => {
      if (!selectedNotebook) throw new Error("No notebook");
      const res = await authFetch(`/api/kb/folders/${selectedNotebook.id}/files/${fileId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete");
    },
    onSuccess: () => {
      refetchTopics(); queryClient.invalidateQueries({ queryKey: ["/api/kb/folders"] });
      if (selectedTopic) { setSelectedTopic(null); setView("notebook"); }
      toast({ title: "Topic deleted permanently" });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  useEffect(() => {
    if (isRecording && !isPaused) {
      timerRef.current = setInterval(() => {
        durationRef.current += 1;
        setRecordingDuration(durationRef.current);
      }, 1000);
    } else if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [isRecording, isPaused]);

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1, sampleRate: 16000 },
      });
      streamRef.current = stream; chunksRef.current = [];
      setAudioBlobs([]); setAudioUrl(null); setTranscript(""); setSegments([]); setFormattedNotes(""); setEnhancedNotes(""); setSummaryNotes(""); setRecordingSource("lenory");
      setPhotos([]); photoBlobIdsRef.current = [];
      durationRef.current = 0;
      setRecordingDuration(0); sessionIdRef.current = `rec_${Date.now()}`;
      const recordingId = sessionIdRef.current;
      const recordingStartedAt = Date.now();
      const recordingMetadata = {
        userId: user?.id || "", notebookId: selectedNotebook?.id || "", topicId: selectedTopic?.id || "",
        pageId: recordingId, sessionId: recordingId, draftSessionId: recordingId,
        startedAt: recordingStartedAt, role: "lecture_recording", source: "live-session-recorder",
        name: "Lecture recording",
      };
      // Keep this queue scoped to this recording so a later recording cannot replace it.
      let persistQueue: Promise<void> = Promise.resolve();

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/ogg";
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32000 });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (!e.data || e.data.size === 0) return;
        chunksRef.current.push(e.data);
        const snapshot = [...chunksRef.current];
        persistQueue = persistQueue
          .catch(() => undefined)
          .then(() => idbPut({ id: recordingId, blobs: snapshot, meta: recordingMetadata }));
        void persistQueue.catch((error) => console.error("Could not save recording chunk locally:", error));
      };
      recorder.onstop = async () => {
        // MediaRecorder guarantees the final dataavailable has already been delivered
        // before onstop. Still drain the serialized persist queue so a slow intermediate
        // write cannot race the final commit.
        const finalDuration = durationRef.current;
        const finalBlob = new Blob(chunksRef.current, { type: mimeType });
        try {
          await persistQueue.catch((error) => console.warn("An intermediate audio chunk failed; committing the complete final recording:", error));
          if (!user?.id) throw new Error("Sign in is required to save this recording on this device.");
          const finalMeta = {
            ...recordingMetadata,
            mimeType: finalBlob.type || mimeType,
            size: finalBlob.size,
            duration: finalDuration,
            durationSec: finalDuration,
            savedAt: Date.now(),
            role: "lecture_recording",
            source: "live-session-recorder",
            recordingId,
            sessionId: recordingId,
            draftSessionId: recordingId,
            pageId: recordingId,
          };
          await putOfflineBlob(user.id, "live-recording-" + recordingId, finalBlob, finalMeta);
          // Verify the blob actually landed before declaring success.
          const verified = await getOfflineBlob(user.id, "live-recording-" + recordingId);
          if (!verified || !(verified.blob instanceof Blob) || verified.blob.size === 0) {
            throw new Error("Local storage verification failed after writing the recording.");
          }
          setAudioBlobs([finalBlob]); setAudioUrl(URL.createObjectURL(finalBlob));
          toast({
            title: "Recording saved on this device",
            description: `Audio is available offline (${Math.max(1, Math.round(finalBlob.size / 1024))} KB · ${finalDuration}s).`,
          });
        } catch (error) {
          console.error("Final recording save failed:", error);
          toast({ title: "Recording needs attention", description: "The final audio could not be confirmed in local storage. Keep this screen open and try again.", variant: "destructive" });
          setAudioBlobs([finalBlob]); setAudioUrl(URL.createObjectURL(finalBlob));
        } finally {
          stream.getTracks().forEach((t) => t.stop()); streamRef.current = null;
        }
      };
      recorder.start(2000);
      setIsRecording(true); setIsPaused(false); setShowStartRecCard(false);
      setShowOfflineNotice(true); setView("recording");
      setQuietPeriod(false); silenceMsRef.current = 0;

      // Voice activity / silence detection (does NOT discard audio)
      try {
        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        analyserRef.current = analyser;
        const data = new Uint8Array(analyser.frequencyBinCount);
        let lastTs = performance.now();
        const tick = (now: number) => {
          const dt = now - lastTs; lastTs = now;
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = sum / data.length;
          const speaking = avg > 12;
          if (!speaking) {
            silenceMsRef.current += dt;
            if (silenceMsRef.current > 15000) setQuietPeriod(true);
            if (autoPauseOnSilence && silenceMsRef.current > 45000) {
              const r = mediaRecorderRef.current;
              if (r && r.state === "recording") {
                r.pause();
                setIsPaused(true);
                toast({ title: "Auto-paused", description: "Long silence detected. Resume when the lecture continues." });
              }
              silenceMsRef.current = 0;
            }
          } else {
            silenceMsRef.current = 0;
            setQuietPeriod(false);
            if (autoPauseOnSilence) {
              const r = mediaRecorderRef.current;
              if (r && r.state === "paused") {
                r.resume();
                setIsPaused(false);
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } catch {}

      toast({ title: "Recording started", description: "Saved locally in chunks. Turn off mobile data to save bandwidth." });
    } catch (err: any) {
      toast({ title: "Microphone error", description: err?.message || "Could not access microphone", variant: "destructive" });
    }
  }, [toast, selectedTopic, selectedNotebook, autoPauseOnSilence, user?.id]);

  const pauseResumeRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current; if (!recorder) return;
    if (recorder.state === "recording") { recorder.pause(); setIsPaused(true); }
    else if (recorder.state === "paused") { recorder.resume(); setIsPaused(false); }
  }, []);

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    setIsRecording(false); setIsPaused(false); setShowOfflineNotice(false);
    setQuietPeriod(false);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    try { audioCtxRef.current?.close(); } catch {}
    audioCtxRef.current = null; analyserRef.current = null;
    toast({ title: "Recording stopped", description: "Turn on internet, then tap Generate My Notes." });
  }, [toast]);

  const handleVideoUrlSubmit = () => {
    const url = videoUrlInput.trim();
    if (!url) return;
    const lower = url.toLowerCase();
    const supported =
      lower.includes("youtube.com") ||
      lower.includes("youtu.be") ||
      lower.includes("vimeo.com");
    if (!supported) {
      toast({
        title: "Link not supported yet",
        description: "Upload the video file instead, or use a YouTube/Vimeo link when the integration is enabled.",
        variant: "destructive",
      });
      return;
    }
    // Policy-safe path: we do not download YouTube AV without authorization.
    // Offer metadata-only guidance and file upload.
    toast({
      title: "External video links",
      description: "For rights and policy reasons, paste links are limited. Download/export audio you're authorized to use, then Upload the file.",
    });
    setShowVideoUrl(false);
  };


  /** Upload image/audio permanently to notebook media storage. Returns public URL. */
  const uploadPermanentMedia = async (
    folderId: string,
    opts: { file?: File | Blob; dataUrl?: string; name: string; mimeType?: string; topicId?: string; role?: string }
  ): Promise<{ url: string; id?: string } | null> => {
    try {
      if (opts.file) {
        const form = new FormData();
        form.append("file", opts.file, opts.name);
        form.append("label", opts.name);
        if (opts.topicId) form.append("topicId", opts.topicId);
        if (opts.role) form.append("role", opts.role);
        const res = await authFetch(`/api/kb/folders/${folderId}/media`, { method: "POST", body: form });
        if (!res.ok) return null;
        const data = await res.json();
        return data.url ? { url: data.url, id: data.id } : null;
      }
      if (opts.dataUrl) {
        const res = await authFetch(`/api/kb/folders/${folderId}/media`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            dataUrl: opts.dataUrl,
            name: opts.name,
            mimeType: opts.mimeType,
            topicId: opts.topicId,
            role: opts.role,
            label: opts.name,
          }),
        });
        if (!res.ok) return null;
        const data = await res.json();
        return data.url ? { url: data.url, id: data.id } : null;
      }
    } catch (e) {
      console.warn("permanent media upload failed", e);
    }
    return null;
  };

  const handleCameraCapture = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    if (!user?.id) {
      toast({ title: "Sign in required", description: "LENORY needs your account to save this board photo on this device.", variant: "destructive" });
      return;
    }
    // Commit the original image Blob to IndexedDB at capture time. React state
    // and object URLs are only previews; neither survives closing the app.
    const blobId = `live-photo-${sessionIdRef.current}-${Date.now()}-${photoBlobIdsRef.current.length + 1}`;
    try {
      await putOfflineBlob(user.id, blobId, file, {
        userId: user.id,
        notebookId: selectedNotebook?.id || "",
        topicId: selectedTopic?.id || "",
        pageId: sessionIdRef.current,
        sessionId: sessionIdRef.current,
        draftSessionId: sessionIdRef.current,
        role: "board_photo",
        name: file.name || `board-photo-${photoBlobIdsRef.current.length + 1}.jpg`,
        mimeType: file.type || "image/jpeg",
        size: file.size,
        savedAt: Date.now(),
        source: "live-session-camera",
      });
      const verified = await getOfflineBlob(user.id, blobId);
      if (!verified || !(verified.blob instanceof Blob) || verified.blob.size === 0) {
        throw new Error("Local storage verification failed after writing the board photo.");
      }
      photoBlobIdsRef.current = [...photoBlobIdsRef.current, blobId];
      // Preview must come from the persisted Blob so the gallery and this screen share one source of truth.
      setPhotos((previous) => [...previous, URL.createObjectURL(verified.blob)]);
      toast({
        title: "Board photo saved offline",
        description: "The original image is safely stored on this device now.",
      });
    } catch (error) {
      console.error("Could not persist captured board photo:", error);
      toast({
        title: "Board photo was not saved",
        description: "Device storage failed. Please try capturing it again.",
        variant: "destructive",
      });
    }
  };

  const handleUploadRecording = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    const isAudio = file.type.startsWith("audio/") || /\.(webm|mp3|wav|m4a|ogg|aac|flac|mpeg)$/i.test(file.name);
    const isVideo = file.type.startsWith("video/") || /\.(mp4|webm|mov|mkv)$/i.test(file.name);
    if (!isAudio && !isVideo) {
      toast({ title: "Invalid file", description: "Upload audio or video (mp3, wav, webm, m4a, mp4…).", variant: "destructive" });
      e.target.value = ""; return;
    }
    if (file.size > TOPIC_STORAGE_LIMIT) {
      toast({ title: "File too large", description: `Topic limit is ${formatBytes(TOPIC_STORAGE_LIMIT)}.`, variant: "destructive" });
      e.target.value = ""; return;
    }
    const blob = file.slice(0, file.size, file.type || "audio/webm");
    const localUrl = URL.createObjectURL(blob);
    sessionIdRef.current = "rec_" + Date.now();
    if (user?.id) void putOfflineBlob(user.id, "live-recording-" + sessionIdRef.current, blob, { userId: user.id, notebookId: selectedNotebook?.id, topicId: selectedTopic?.id, name: file.name, mimeType: blob.type });
    setAudioBlobs([blob]);
    setAudioUrl(localUrl);
    setTranscript(""); setSegments([]); setFormattedNotes(""); setEnhancedNotes(""); setSummaryNotes(""); setRecordingSource(isVideo ? "video" : "upload");
    const audio = new Audio(); audio.preload = "metadata"; audio.src = localUrl;
    audio.onloadedmetadata = () => { if (Number.isFinite(audio.duration) && audio.duration > 0) setRecordingDuration(Math.round(audio.duration)); };
    setView("transcript");
    setTopicTab("live");
    toast({ title: isVideo ? "Video uploaded" : "Recording uploaded", description: "Storing on this topic…" });
    if (selectedNotebook?.id && navigator.onLine) {
      try {
        const ext = isVideo ? (file.name.split(".").pop() || "mp4") : ((file.type || "").includes("mpeg") || /\.mp3$/i.test(file.name) ? "mp3" : "webm");
        const uploaded = await uploadPermanentMedia(selectedNotebook.id, {
          file: blob,
          name: `lecture-${selectedTopic?.id || "topic"}-${Date.now()}.${ext}`,
          mimeType: file.type || (isVideo ? "video/mp4" : "audio/webm"),
          topicId: selectedTopic?.id,
          role: "lecture_recording",
        });
        if (uploaded?.url) {
          setAudioUrl(uploaded.url);
          toast({ title: "Audio saved permanently", description: "Generate My Notes, then tap transcript lines to play." });
        }
      } catch (err) {
        console.warn(err);
      }
    }
    e.target.value = "";
  }, [toast, selectedNotebook?.id, selectedTopic?.id]);

  // Keep chunks under Groq's ~25 MB limit after conversion; 12 MB is safer on mobile.
  const splitBlob = (blob: Blob, maxBytes = 12 * 1024 * 1024): Blob[] => {
    if (blob.size <= maxBytes) return [blob];
    const parts: Blob[] = []; let offset = 0;
    while (offset < blob.size) { parts.push(blob.slice(offset, offset + maxBytes, blob.type || "audio/webm")); offset += maxBytes; }
    return parts;
  };

  const transcribeAudio = useCallback(async () => {
    if (!audioBlobs.length) { toast({ title: "No audio", description: "Record or upload first.", variant: "destructive" }); return; }
    if (!navigator.onLine) { toast({ title: "You're offline", description: "Turn on internet to process.", variant: "destructive" }); return; }
    const fullBlob = audioBlobs[0];
    setIsTranscribing(true); setTranscript(""); setSegments([]); setView("transcript");
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token || "";
      const authHeaders: Record<string, string> = accessToken ? { Authorization: `Bearer ${accessToken}` } : {};

      const pollJob = async (jobId: string): Promise<any> => {
        const maxAttempts = 180; // up to ~6 min
        for (let i = 0; i < maxAttempts; i++) {
          await new Promise((r) => setTimeout(r, 2000));
          const res = await fetch(`/api/jobs/${jobId}`, { headers: authHeaders });
          if (!res.ok) continue;
          const job = await res.json();
          if (job.status === "done") return job.result;
          if (job.status === "failed") throw new Error(job.error || "Transcription job failed");
        }
        throw new Error("Transcription is taking too long. Please try again or use a shorter clip.");
      };

      const uploadOne = async (chunk: Blob, name: string): Promise<any> => {
        const form = new FormData();
        form.append("audio", chunk, name);
        form.append("language", "auto");
        let res: Response;
        try {
          res = await fetch("/api/groq/transcribe", {
            method: "POST",
            body: form,
            headers: authHeaders,
          });
        } catch (netErr: any) {
          // Retry once on network failure
          await new Promise((r) => setTimeout(r, 1500));
          try {
            res = await fetch("/api/groq/transcribe", {
              method: "POST",
              body: form,
              headers: authHeaders,
            });
          } catch {
            throw new Error("Network error — check your connection and try again. Long files need a stable signal.");
          }
        }
        if (res.status === 202) {
          const { jobId } = await res.json();
          if (!jobId) throw new Error("Server queued the job but returned no id");
          return pollJob(jobId);
        }
        if (!res.ok) {
          const err = await res.json().catch(() => ({ error: "Unknown error" }));
          throw new Error(err.message || err.error || err.detail || "Transcription failed");
        }
        return res.json();
      };

      // Prefer one upload for whole file — server converts, splits, and may run async
      const mime = fullBlob.type || "audio/webm";
      const ext = mime.includes("mp4") ? "mp4" : mime.includes("mp3") || mime.includes("mpeg") ? "mp3" : mime.includes("wav") ? "wav" : "webm";
      let data: any;
      try {
        data = await uploadOne(fullBlob, `recording.${ext}`);
      } catch (e: any) {
        // Fallback: try smaller byte chunks if full upload failed (network)
        if (fullBlob.size > 3 * 1024 * 1024) {
          const chunks = splitBlob(fullBlob, 3 * 1024 * 1024);
          const allTexts: string[] = [];
          const allSegments: TranscriptSegment[] = [];
          let timeOffset = 0;
          let lang = "";
          for (let i = 0; i < chunks.length; i++) {
            const part = await uploadOne(chunks[i], `part${i + 1}.${ext}`);
            if (part.text) allTexts.push(part.text.trim());
            if (part.language && !lang) lang = part.language;
            if (part.segments) {
              allSegments.push(...part.segments.map((s: TranscriptSegment) => ({
                ...s,
                start: (s.start || 0) + timeOffset,
                end: (s.end || 0) + timeOffset,
              })));
            }
            if (part.duration) timeOffset += part.duration;
          }
          data = { text: allTexts.join(" "), segments: allSegments, language: lang };
        } else {
          throw e;
        }
      }

      const fullText = (data.text || "").trim();
      const segs = (data.segments || []).map((s: any) => ({
        text: s.text || "",
        start: typeof s.start === "number" ? s.start : Number(s.start) || 0,
        end: typeof s.end === "number" ? s.end : Number(s.end) || 0,
        speaker: s.speaker,
      }));
      setTranscript(fullText);
      setSegments(segs);
      setDetectedLanguage(data.language || "");
      if (data.duration && Number(data.duration) > 0) {
        setRecordingDuration(Math.round(Number(data.duration)));
      }

      // Persist audio immediately so segment taps work (permanent Supabase URL)
      let permanentAudio = audioUrl && audioUrl.startsWith("http") ? audioUrl : "";
      if (fullText && selectedNotebook?.id && audioBlobs[0] && navigator.onLine && !permanentAudio) {
        try {
          const blob = audioBlobs[0];
          const mime = blob.type || "audio/webm";
          const ext = mime.includes("mp4") ? "mp4" : mime.includes("mpeg") || mime.includes("mp3") ? "mp3" : "webm";
          const uploaded = await uploadPermanentMedia(selectedNotebook.id, {
            file: blob,
            name: `lecture-${selectedTopic?.id || "page"}-${Date.now()}.${ext}`,
            mimeType: mime,
            topicId: selectedTopic?.id,
            role: "lecture_recording",
          });
          if (uploaded?.url) {
            permanentAudio = uploaded.url;
            setAudioUrl(uploaded.url);
          }
        } catch (e) {
          console.warn("post-transcribe audio upload failed", e);
        }
      }

      if (!fullText) {
        toast({ title: "No speech detected", variant: "destructive" });
      } else if (permanentAudio) {
        toast({
          title: "Transcription complete",
          description: "Audio saved permanently. Tap any line to play from that timestamp.",
        });
        // Auto-lock transcript + recordingUrl on the topic page so refresh still plays
        if (selectedNotebook?.id && selectedTopic?.id) {
          try {
            await persistTranscriptionPage({
              transcriptText: fullText,
              segs,
              recordingUrl: permanentAudio,
              durationSec: data.duration ? Math.round(Number(data.duration)) : recordingDuration,
              language: data.language || "",
            });
          } catch (e) {
            console.warn("auto-save after transcribe failed", e);
            toast({
              title: "Tap Save Transcription",
              description: "Audio is online but text still needs Save on this page.",
              variant: "destructive",
            });
          }
        }
      } else {
        toast({
          title: "Transcription complete",
          description: "Tap Save Transcription so audio is stored permanently and line playback works after refresh.",
        });
      }
    } catch (err: any) {
      const msg = err?.message || "Could not transcribe";
      toast({
        title: "Transcription failed",
        description: msg === "Failed to fetch"
          ? "Network error — the upload was interrupted. Try Wi‑Fi or a shorter file."
          : msg,
        variant: "destructive",
      });
    } finally {
      setIsTranscribing(false);
    }
  }, [audioBlobs, toast, selectedNotebook?.id, selectedTopic?.id]);

  const formatNotes = useCallback(async () => {
    if (!transcript) return;
    setIsFormatting(true);
    try {
      const res = await authFetch("/api/groq/format-notes", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: transcript.slice(0, 50000), subject: selectedNotebook?.name || "",
          lecturer: selectedNotebook?.meta?.lecturer || "", topic: selectedTopic?.name || "",
          date: new Date().toISOString().slice(0, 10), hasPhotos: photos.length > 0,
          photoCount: permanentPhotos.length + photoBlobIds.length, segments: segments.slice(0, 200),
        }),
      });
      if (!res.ok) { const err = await res.json().catch(() => ({})); throw new Error(err.error || err.message || "Format failed"); }
      const data = await res.json();
      setFormattedNotes(data.notes || transcript); setView("formatted");
      toast({ title: "Notes formatted" });
    } catch (err: any) {
      toast({ title: "Format failed", description: err?.message, variant: "destructive" });
    } finally { setIsFormatting(false); }
  }, [transcript, selectedNotebook, selectedTopic, photos, segments, toast]);


  const runSmartNote = useCallback(async (transcriptText: string) => {
    if (!transcriptText.trim()) return;
    if (recordingSource !== "lenory") {
      toast({
        title: "Smart Note is for LENORY recordings",
        description: "Record with the LENORY mic to build Enhanced + Summary notes. Uploads and video stay as transcript only.",
      });
      return;
    }
    setIsSmartNoteRunning(true);
    try {
      if (!navigator.onLine && user?.id && selectedNotebook && selectedTopic) {
        await enqueueOfflineOperation({
          userId: user.id,
          operationId: `smart-note-${selectedTopic.id}-${selectedPageIndex}-${Date.now()}`,
          entity: "live-session",
          action: "smart-note",
          recordId: selectedTopic.id,
          payload: {
            transcript: transcriptText.slice(0, 55000),
            subject: selectedNotebook?.name || "",
            lecturer: selectedNotebook?.meta?.lecturer || "",
            topic: selectedTopic?.name || "",
            date: new Date().toISOString().slice(0, 10),
            photoCount: photos.length,
            photoHints: photos.length ? `There are ${photos.length} board images.` : "",
            segments: segments.slice(0, 200),
            notebookId: selectedNotebook.id,
            topicId: selectedTopic.id,
            topicName: selectedTopic.name,
            pageIndex: selectedPageIndex,
          },
        });
        toast({ title: "Smart Note queued", description: "Will build Enhanced + Summary when you are back online." });
        return;
      }
      const res = await authFetch("/api/notes/smart-note", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcript: transcriptText.slice(0, 55000),
          subject: selectedNotebook?.name || "",
          lecturer: selectedNotebook?.meta?.lecturer || "",
          topic: selectedTopic?.name || "",
          date: new Date().toISOString().slice(0, 10),
          photoCount: photos.length,
          photoHints: photos.length ? `There are ${photos.length} board images captured during this recording.` : "",
          segments: segments.slice(0, 200),
          source: "lenory",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || "Smart Note failed");
      const enhanced = String(data.enhanced || data.notes || "").trim();
      const summary = String(data.summary || "").trim();
      setEnhancedNotes(enhanced);
      setSummaryNotes(summary);
      const combined = summary
        ? `${enhanced}\n\n---\n\n## Summary\n\n${summary}`
        : enhanced;
      setFormattedNotes(combined);
      setTopicTab("note");
      toast({ title: "Smart Note ready", description: summary ? "Enhanced edition + summary on Smart Note tab." : "Enhanced edition on Smart Note tab." });
    } catch (err: any) {
      toast({ title: "Smart Note failed", description: err?.message || "Try again online", variant: "destructive" });
    } finally {
      setIsSmartNoteRunning(false);
    }
  }, [recordingSource, selectedNotebook, selectedTopic, photos, segments, toast, user?.id, selectedPageIndex]);


  const applyTopicPage = useCallback((page: TopicPage | null) => {
    const s = loadPageIntoState(page);
    setTranscript(s.transcript);
    setFormattedNotes(s.formattedNotes);
    setEnhancedNotes((s as any).enhancedNotes || "");
    setSummaryNotes((s as any).summaryNotes || "");
    setRecordingSource((s as any).recordingSource || "unknown");
    setSegments(s.segments);
    setRecordingDuration(s.duration);
    setPhotos(s.photos);
    if (user?.id && s.photoBlobIds?.length) {
      void Promise.all(s.photoBlobIds.map(async (blobId: string): Promise<string | null> => {
        const saved = await getOfflineBlob(user.id, blobId);
        return saved ? URL.createObjectURL(saved.blob) : null;
      })).then((urls: Array<string | null>) => {
        const localUrls = urls.filter((url): url is string => !!url);
        if (localUrls.length) setPhotos([...s.photos, ...localUrls]);
      }).catch((error) => console.warn("Could not restore offline lecture photos:", error));
    }
    setDetectedLanguage(s.language || "");
    if (s.recordingUrl) {
      setAudioUrl(s.recordingUrl);
      setAudioBlobs([]);
    } else if (s.recordingBlobId && user?.id) {
      void getOfflineBlob(user.id, "live-recording-" + s.recordingBlobId).then((saved) => {
        if (saved) { setAudioBlobs([saved.blob]); setAudioUrl(URL.createObjectURL(saved.blob)); }
        else { setAudioUrl(null); setAudioBlobs([]); }
      }).catch(() => { setAudioUrl(null); setAudioBlobs([]); });
    } else {
      setAudioUrl(null);
      setAudioBlobs([]);
    }
    // stop any segment playback
    try { segAudioRef.current?.pause(); } catch {}
    setPlayingSegIndex(null);
    setIsSegPlaying(false);
  }, [user?.id]);


  const rebuildTranscriptFromSegments = (segs: TranscriptSegment[]) =>
    segs.map((s) => (s.speaker ? `${s.speaker}: ${s.text}` : s.text)).join(" ").replace(/\s+/g, " ").trim();

  /** Persist Live Class edits (segments + transcript + note) on the CURRENT page — not a new page. */
  const persistLiveClassPage = async (opts: {
    segs: TranscriptSegment[];
    text: string;
    noteText?: string;
  }) => {
    if (!selectedNotebook || !selectedTopic) return;
    try {
      const existingDoc = parseTopicPayload(selectedTopic.extracted_text || selectedTopic.extractedText);
      let pages = getTopicPages(existingDoc);
      if (topicPages.length >= pages.length) pages = [...topicPages];
      const idx = Math.min(Math.max(0, selectedPageIndex), Math.max(0, pages.length - 1));
      if (!pages.length) {
        // No page yet — use full save path
        return;
      }
      const rec =
        (audioUrl && audioUrl.startsWith("http") ? audioUrl : null) ||
        pages[idx]?.recordingUrl ||
        resolveRecordingSrc() ||
        undefined;
      const noteText = opts.noteText != null ? opts.noteText : opts.text;
      const updated: TopicPage = {
        ...pages[idx],
        transcript: opts.text.slice(0, 180_000),
        formattedNotes: noteText.slice(0, 180_000),
        enhancedNotes: (enhancedNotes || pages[idx].enhancedNotes || "").slice(0, 180_000),
        summaryNotes: (summaryNotes || pages[idx].summaryNotes || "").slice(0, 80_000),
        recordingSource: recordingSource !== "unknown" ? recordingSource : pages[idx].recordingSource,
        segments: opts.segs.slice(0, 800),
        duration: recordingDuration || pages[idx].duration,
        hasRecording: !!(rec || audioBlobs.length || pages[idx].hasRecording),
        recordingBlobId: audioBlobs.length ? (sessionIdRef.current || `offline-recording-${Date.now()}`) : pages[idx].recordingBlobId,
        recordingUrl: typeof rec === "string" && rec.startsWith("http") ? rec : pages[idx].recordingUrl,
        language: detectedLanguage || pages[idx].language,
        uploadedFiles: pages[idx].uploadedFiles?.length
          ? pages[idx].uploadedFiles
          : rec && String(rec).startsWith("http")
            ? [{ name: "Lecture recording", type: "audio", url: String(rec) }]
            : pages[idx].uploadedFiles,
      };
      pages = pages.map((pg, i) => (i === idx ? updated : pg));
      const doc: TopicPayload = { version: 2, pages };
      const content = JSON.stringify(doc);
      const offlineDraftId = user?.id ? `${user.id}:${selectedNotebook.id}:${selectedTopic.id}:${idx}` : null;
      if (!navigator.onLine) {
        if (!user?.id || !offlineDraftId) throw new Error("Sign in to save an offline note on this device.");
        if (audioBlobs.length && !updated.recordingUrl && updated.recordingBlobId) {
          const blobId = "live-recording-" + updated.recordingBlobId;
          await putOfflineBlob(user.id, blobId, audioBlobs[0], {
            userId: user.id, notebookId: selectedNotebook.id, topicId: selectedTopic.id,
            pageId: updated.id, mimeType: audioBlobs[0].type || "audio/webm", source: "write-my-note",
          });
          await enqueueOfflineOperation({
            userId: user.id, operationId: "live-media-" + blobId, entity: "live-session",
            action: "upload-media", recordId: blobId,
            payload: {
              folderId: selectedNotebook.id, topicId: selectedTopic.id, blobId,
              name: "lecture-recording.webm", mimeType: audioBlobs[0].type || "audio/webm",
              role: "lecture_recording",
            },
          });
        }
        await idbPutDraft({
          id: offlineDraftId, userId: user.id, notebookId: selectedNotebook.id,
          topicId: selectedTopic.id, pageIndex: idx, content: JSON.stringify(doc), savedAt: Date.now(),
        });
        const operationId = "live-topic-" + selectedNotebook.id + "-" + selectedTopic.id + "-" + idx + "-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
        await enqueueOfflineOperation({
          userId: user.id, operationId, entity: "live-session", action: "update-topic-page",
          recordId: selectedTopic.id,
          payload: { notebookId: selectedNotebook.id, topicId: selectedTopic.id, name: selectedTopic.name, content: JSON.stringify(doc), offlineDraftId },
        });
        setTopicPages(pages);
        setSelectedTopic({ ...selectedTopic, extracted_text: content, extractedText: content, size_bytes: content.length });
        toast({ title: "Saved on this device", description: "Your lecture notes and transcript are stored locally. Reconnect and use Save to sync them to LENORY." });
        return;
      }
      const res = await authFetch(
        `/api/kb/folders/${selectedNotebook.id}/files/${selectedTopic.id}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: selectedTopic.name, content }),
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || `Save failed (${res.status})`);
      }
      setTopicPages(pages);
      setSelectedTopic({
        ...selectedTopic,
        extracted_text: content,
        extractedText: content,
        size_bytes: content.length,
      });
      if (offlineDraftId) { try { await idbDeleteDraft(offlineDraftId); } catch {} }
    } catch (e: any) {
      console.warn("persistLiveClassPage", e);
      toast({
        title: "Could not save to cloud",
        description: e?.message || "Try Save Transcription again.",
        variant: "destructive",
      });
    }
  };

  const restoreOfflineTopicDraft = async (topic: TopicFile, pageIndex: number) => {
    if (!user?.id || !selectedNotebook) return;
    const id = `${user.id}:${selectedNotebook.id}:${topic.id}:${pageIndex}`;
    try {
      const draft = await idbGetDraft(id);
      if (!draft) return;
      const pages = getTopicPages(parseTopicPayload(draft.content));
      if (!pages.length) return;
      setTopicPages(pages);
      setSelectedTopic({ ...topic, extracted_text: draft.content, extractedText: draft.content, size_bytes: draft.content.length });
      applyTopicPage(pages[Math.min(pageIndex, pages.length - 1)]);
      toast({ title: "Offline draft restored", description: "Your latest locally saved lecture notes are available on this device." });
    } catch (error) {
      console.warn("Could not restore offline lecture draft:", error);
    }
  };

  if (!(globalThis as any).__lenoryLiveSaveTimer) (globalThis as any).__lenoryLiveSaveTimer = { id: null };

  const commitSegments = (segs: TranscriptSegment[], syncNote = true) => {
    const sorted = [...segs].sort((a, b) => (a.start || 0) - (b.start || 0));
    setSegments(sorted);
    const text = rebuildTranscriptFromSegments(sorted);
    setTranscript(text);
    // Always sync Note tab with Live Class when user edits segments
    if (syncNote) setFormattedNotes(text);
    // Debounced cloud save so refresh keeps edits
    const bucket = (globalThis as any).__lenoryLiveSaveTimer as { id?: any };
    if (bucket.id) clearTimeout(bucket.id);
    bucket.id = setTimeout(() => {
      void persistLiveClassPage({ segs: sorted, text, noteText: syncNote ? text : undefined });
    }, 600);
  };

  const stopSegmentAudio = useCallback(() => {
    try {
      const a = segAudioRef.current || audioElRef.current;
      if (a) { a.pause(); }
    } catch {}
    setIsSegPlaying(false);
    setPlayingSegIndex(null);
  }, []);

  const resolveRecordingSrc = useCallback((): string | null => {
    if (audioUrl && (audioUrl.startsWith("http") || audioUrl.startsWith("blob:") || audioUrl.startsWith("data:"))) {
      return audioUrl;
    }
    const page = topicPages[selectedPageIndex];
    if (page?.recordingUrl) return page.recordingUrl;
    if (page?.uploadedFiles) {
      const f = page.uploadedFiles.find(
        (x) => x?.url && (x.type === "audio" || x.type === "video" || /lecture|recording/i.test(x.name || ""))
      );
      if (f?.url) return f.url;
    }
    return null;
  }, [audioUrl, topicPages, selectedPageIndex]);

  const playSegmentAt = useCallback((index: number, start: number) => {
    const src = resolveRecordingSrc();
    if (!src) {
      toast({
        title: "No recording on this page",
        description: "Upload or record audio, then Save Transcription so playback is stored permanently.",
        variant: "destructive",
      });
      return;
    }
    if (src !== audioUrl) setAudioUrl(src);

    try {
      if (segAudioRef.current && segAudioRef.current !== audioElRef.current) {
        segAudioRef.current.pause();
      }
    } catch {}

    let audio = audioElRef.current;
    if (!audio) {
      audio = new Audio();
      audioElRef.current = audio;
    }
    segAudioRef.current = audio;

    const seekAndPlay = () => {
      try {
        const t0 = Math.max(0, Number(start) || 0);
        if (Number.isFinite(audio!.duration) && audio!.duration > 0) {
          audio!.currentTime = Math.min(t0, Math.max(0, audio!.duration - 0.05));
        } else {
          audio!.currentTime = t0;
        }
        const p = audio!.play();
        if (p && typeof p.then === "function") {
          p.then(() => {
            setPlayingSegIndex(index);
            setIsSegPlaying(true);
            setSelectedSegIndex(index);
          }).catch(() => {
            toast({ title: "Could not play audio", description: "Check network or re-save the recording.", variant: "destructive" });
          });
        } else {
          setPlayingSegIndex(index);
          setIsSegPlaying(true);
          setSelectedSegIndex(index);
        }
      } catch {
        toast({ title: "Could not play", variant: "destructive" });
      }
    };

    audio.onended = () => { setIsSegPlaying(false); setPlayingSegIndex(null); };
    audio.ontimeupdate = () => {
      const tcur = audio!.currentTime || 0;
      // Highlight whichever segment contains current playback time
      setSegments((segs) => {
        if (!segs.length) return segs;
        let best = 0;
        for (let i = 0; i < segs.length; i++) {
          const a = segs[i].start || 0;
          const b = segs[i].end != null ? segs[i].end : (segs[i + 1]?.start ?? a + 5);
          if (tcur >= a && tcur < b) {
            best = i;
            break;
          }
          if (tcur >= a) best = i;
        }
        setPlayingSegIndex(best);
        return segs;
      });
    };

    const abs = src;
    const needsLoad = !audio.src || (!audio.src.includes(abs) && audio.src !== abs);
    if (needsLoad) {
      audio.src = abs;
      audio.load();
      const onReady = () => {
        audio!.removeEventListener("loadedmetadata", onReady);
        seekAndPlay();
      };
      audio.addEventListener("loadedmetadata", onReady);
      if (audio.readyState >= 1) seekAndPlay();
    } else {
      seekAndPlay();
    }
  }, [resolveRecordingSrc, audioUrl, toast]);

  const toggleSegmentPlay = useCallback((index: number, start: number) => {
    if (playingSegIndex === index && isSegPlaying) {
      try { (segAudioRef.current || audioElRef.current)?.pause(); } catch {}
      setIsSegPlaying(false);
      return;
    }
    if (playingSegIndex === index && !isSegPlaying) {
      try {
        const a = segAudioRef.current || audioElRef.current;
        a?.play().catch(() => {});
        setIsSegPlaying(true);
      } catch {}
      return;
    }
    playSegmentAt(index, start);
  }, [playingSegIndex, isSegPlaying, playSegmentAt]);


  /** Write transcript + permanent recordingUrl onto a new topic page. */

  /** Start filling from playhead, selected line end, or last line — user never types seconds. */
  const resolveGapStartSec = () => {
    const a = audioElRef.current || segAudioRef.current;
    if (a && Number.isFinite(a.currentTime) && a.currentTime > 0.25) {
      return Math.max(0, a.currentTime);
    }
    if (selectedSegIndex != null && segments[selectedSegIndex]) {
      const s = segments[selectedSegIndex];
      return Math.max(0, (s.end != null ? s.end : s.start) || 0);
    }
    if (segments.length) {
      const last = segments[segments.length - 1];
      return Math.max(0, (last.end != null ? last.end : last.start) || 0);
    }
    return 0;
  };

  const transcribeGapFromLast = async () => {
    const src = resolveRecordingSrc();
    if (!src || !src.startsWith("http")) {
      toast({ title: "Need permanent audio", description: "Save the recording first.", variant: "destructive" });
      return;
    }
    const startSec = resolveGapStartSec();
    setIsGapTranscribing(true);
    try {
      const audioRes = await fetch(src);
      if (!audioRes.ok) throw new Error("Could not download recording");
      const blob = await audioRes.blob();
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token || "";
      const form = new FormData();
      form.append("audio", blob, "lecture.webm");
      form.append("startSec", String(startSec));
      if (detectedLanguage) form.append("language", detectedLanguage);
      const res = await fetch("/api/groq/transcribe-range", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Gap transcription failed");
      const newSegs: TranscriptSegment[] = (data.segments || []).map((s: any) => ({
        text: String(s.text || "").trim(),
        start: Number(s.start) || startSec,
        end: Number(s.end) || startSec,
        speaker: s.speaker,
      })).filter((s: TranscriptSegment) => s.text);
      if (!newSegs.length && data.text) {
        newSegs.push({ text: String(data.text).trim(), start: startSec, end: startSec });
      }
      if (!newSegs.length) {
        toast({ title: "No more speech found", description: `Nothing clear after ${formatDuration(startSec)}.` });
        return;
      }
      commitSegments([...segments, ...newSegs], true);
      toast({
        title: `Added ${newSegs.length} line${newSegs.length === 1 ? "" : "s"}`,
        description: `Filled from ${formatDuration(startSec)} onward using the audio.`,
      });
    } catch (e: any) {
      toast({ title: "Could not fill gap", description: e?.message || "Try again", variant: "destructive" });
    } finally {
      setIsGapTranscribing(false);
    }
  };

  const saveSegEdit = () => {
    if (editingSegIndex == null) return;
    const next = segments.map((s, i) =>
      i === editingSegIndex ? { ...s, text: editSegDraft } : s
    );
    commitSegments(next, true);
    setEditingSegIndex(null);
    setEditSegDraft("");
    toast({ title: "Line updated", description: "Saved to this page and Note tab." });
  };

  const addManualSegment = () => {
    const speaker = addSegSpeaker.trim() || undefined;
    if (speaker && !speakers.includes(speaker) && speakers.length < 20) {
      setSpeakers((sp) => [...sp, speaker]);
    }

    // Selected line + speaker name only → label that timestamp
    if (selectedSegIndex != null && speaker && !addSegText.trim()) {
      const next = segments.map((s, i) =>
        i === selectedSegIndex ? { ...s, speaker } : s
      );
      commitSegments(next, true);
      setShowAddSeg(false);
      setAddSegSpeaker("");
      toast({ title: "Speaker saved on this line" });
      return;
    }

    const text = addSegText.trim();
    if (!text) {
      toast({
        title: "Add words or a speaker",
        description: "Select a line and type a speaker name, or type missing words for a new line.",
        variant: "destructive",
      });
      return;
    }
    let start = parseFloat(addSegStart);
    if (!Number.isFinite(start)) {
      if (selectedSegIndex != null) {
        start = segments[selectedSegIndex]?.start ?? 0;
      } else {
        const last = segments[segments.length - 1];
        start = last ? (last.end ?? last.start ?? 0) + 1 : 0;
      }
    }
    commitSegments([
      ...segments,
      { text, start, end: start + 3, speaker },
    ], true);
    setAddSegText("");
    setAddSegSpeaker("");
    setShowAddSeg(false);
    toast({ title: "Line added" });
  };

  const persistTranscriptionPage = async (opts: {
    transcriptText: string;
    segs: TranscriptSegment[];
    recordingUrl?: string;
    durationSec?: number;
    language?: string;
  }) => {
    if (!selectedNotebook || !selectedTopic) throw new Error("Open a topic first");
    let recordingUrl = opts.recordingUrl || "";
    if (!recordingUrl && audioUrl && audioUrl.startsWith("http")) recordingUrl = audioUrl;
    if (!recordingUrl && audioBlobs[0] && navigator.onLine) {
      const blob = audioBlobs[0];
      const mime = blob.type || "audio/webm";
      const ext = mime.includes("mp4") ? "mp4" : mime.includes("mp3") || mime.includes("mpeg") ? "mp3" : "webm";
      const uploaded = await uploadPermanentMedia(selectedNotebook.id, {
        file: blob,
        name: `lecture-${selectedTopic.id}-${Date.now()}.${ext}`,
        mimeType: mime,
        topicId: selectedTopic.id,
        role: "lecture_recording",
      });
      if (uploaded?.url) {
        recordingUrl = uploaded.url;
        setAudioUrl(uploaded.url);
      }
    }
    if (!recordingUrl) throw new Error("Could not store audio permanently");

    const existingDoc = parseTopicPayload(selectedTopic.extracted_text || selectedTopic.extractedText);
    let pages = getTopicPages(existingDoc);
    if (topicPages.length > pages.length) pages = [...topicPages];

    const nextNum = pages.length + 1;
    const newPage: TopicPage = {
      id: `page_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      pageNumber: nextNum,
      title: `Page ${nextNum}`,
      createdAt: new Date().toISOString(),
      transcript: (opts.transcriptText || "").slice(0, 180_000),
      formattedNotes: (opts.transcriptText || "").slice(0, 180_000),
      segments: (opts.segs || []).slice(0, 500),
      duration: opts.durationSec || recordingDuration || 0,
      photos: [],
      photoCount: 0,
      hasRecording: true,
      recordingUrl,
      language: opts.language || detectedLanguage || undefined,
      uploadedFiles: [{ name: "Lecture recording", type: "audio", url: recordingUrl }],
    };
    pages = [...pages, newPage];
    const doc: TopicPayload = { version: 2, pages };
    const content = JSON.stringify(doc);
    const res = await authFetch(
      `/api/kb/folders/${selectedNotebook.id}/files/${selectedTopic.id}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: selectedTopic.name, content }),
      }
    );
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `Save failed (${res.status})`);
    }
    setSelectedTopic({
      ...selectedTopic,
      extracted_text: content,
      extractedText: content,
      size_bytes: content.length,
    });
    setTopicPages(pages);
    setSelectedPageIndex(pages.length - 1);
    setTranscript(opts.transcriptText);
    setSegments(opts.segs || []);
    setAudioUrl(recordingUrl);
    setFormattedNotes(opts.transcriptText);
    setTopicTab("live");
    refetchTopics();
    toast({
      title: `Saved Page ${nextNum}`,
      description: "Recording + transcript locked. Tap any line to proofread with audio.",
    });
  };

  const saveToTopic = useCallback(async () => {
    if (!selectedNotebook || !selectedTopic) {
      toast({ title: "Open a topic first", variant: "destructive" });
      return;
    }
    setIsSaving(true);
    let offlineRecovery: { content: string; size: number; pages: TopicPage[]; newPage: TopicPage; pageId: string; photoBlobIds: string[]; recordingBlobId?: string } | null = null;
    try {
      // Preserve media locally first when offline. Online uploads keep using the
      // existing Supabase Storage endpoint; local blobs remain available on this device.
      const permanentPhotos: string[] = [];
      const photoBlobIds: string[] = [];
      const pageId = `page_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      let mediaUploadFailed = false;
      // Every captured board image is committed to IndexedDB before any network
      // upload. A failed fetch/upload leaves the durable local copy queued.
      for (let i = 0; i < photos.length; i++) {
        const photo = photos[i];
        if (!photo) continue;
        if (photo.startsWith("http://") || photo.startsWith("https://")) {
          permanentPhotos.push(photo);
          continue;
        }
        // Reuse the Blob saved at camera-capture time. Update its metadata to
        // the permanent topic page ID instead of writing a second copy.
        const capturedBlobId = photoBlobIdsRef.current[i];
        if (capturedBlobId && user?.id) {
          const captured = await getOfflineBlob(user.id, capturedBlobId);
          if (!captured) throw new Error(`Board image ${i + 1} is missing from this device. Please capture it again.`);
          await putOfflineBlob(user.id, capturedBlobId, captured.blob, {
            ...captured.metadata,
            userId: user.id, notebookId: selectedNotebook.id, topicId: selectedTopic.id,
            pageId, draftSessionId: undefined, role: "board_photo",
            name: String(captured.metadata.name || `board-${i + 1}.jpg`),
            mimeType: captured.blob.type || String(captured.metadata.mimeType || "image/jpeg"),
          });
          photoBlobIds.push(capturedBlobId);
          if (navigator.onLine) {
            try {
              const uploaded = await uploadPermanentMedia(selectedNotebook.id, {
                file: captured.blob, name: `board-${selectedTopic.id}-${i + 1}.jpg`,
                mimeType: captured.blob.type || "image/jpeg", topicId: selectedTopic.id, role: "board_photo",
              });
              if (uploaded?.url) permanentPhotos.push(uploaded.url);
              else mediaUploadFailed = true;
            } catch (error) {
              console.warn("Board image saved locally; cloud upload will retry:", error);
              mediaUploadFailed = true;
            }
          }
          continue;
        }
        let blob: Blob | null = null;
        try {
          const response = await fetch(photo);
          if (!response.ok) throw new Error("Could not read captured image");
          blob = await response.blob();
          if (!user?.id) throw new Error("Sign in before saving board images locally.");
          const blobId = `live-photo-${pageId}-${i + 1}`;
          await putOfflineBlob(user.id, blobId, blob, {
            userId: user.id, notebookId: selectedNotebook.id, topicId: selectedTopic.id,
            pageId, role: "board_photo", name: `board-${i + 1}.jpg`, mimeType: blob.type,
          });
          photoBlobIds.push(blobId);
        } catch (error) {
          throw new Error(`Board image ${i + 1} could not be saved on this device: ${error instanceof Error ? error.message : "storage error"}`);
        }
        if (navigator.onLine && blob) {
          try {
            const uploaded = await uploadPermanentMedia(selectedNotebook.id, {
              file: blob, name: `board-${selectedTopic.id}-${i + 1}.jpg`,
              mimeType: blob.type || "image/jpeg", topicId: selectedTopic.id, role: "board_photo",
            });
            if (uploaded?.url) permanentPhotos.push(uploaded.url);
            else mediaUploadFailed = true;
          } catch (error) {
            console.warn("Board image saved locally; cloud upload will retry:", error);
            mediaUploadFailed = true;
          }
        }
      }
      setPhotos(navigator.onLine ? permanentPhotos : photos);

      // Keep the recording binary in the same durable local store even if the
      // cloud upload succeeds, so the saved page remains usable offline here.
      let recordingUrl: string | undefined;
      let recordingBlobId: string | undefined;
      if (audioUrl && (audioUrl.startsWith("http://") || audioUrl.startsWith("https://"))) {
        recordingUrl = audioUrl;
      }
      if (audioBlobs.length > 0 && user?.id) {
        recordingBlobId = sessionIdRef.current || pageId;
        await putOfflineBlob(user.id, "live-recording-" + recordingBlobId, audioBlobs[0], {
          userId: user.id, notebookId: selectedNotebook.id, topicId: selectedTopic.id,
          pageId, sessionId: recordingBlobId, role: "lecture_recording", name: "Lecture recording",
          mimeType: audioBlobs[0].type || "audio/webm", source: "live-session-recorder",
          size: audioBlobs[0].size, savedAt: Date.now(),
        });
        if (navigator.onLine && !recordingUrl) {
          const blob = audioBlobs[0];
          const ext = (blob.type || "").includes("mp4")
            ? "mp4"
            : (blob.type || "").includes("mpeg") || (blob.type || "").includes("mp3")
              ? "mp3"
              : "webm";
          try {
            const uploadedAudio = await uploadPermanentMedia(selectedNotebook.id, {
              file: blob, name: `recording-${selectedTopic.id}-p${topicPages.length + 1}.${ext}`,
              mimeType: blob.type || "audio/webm", topicId: selectedTopic.id, role: "lecture_recording",
            });
            if (uploadedAudio?.url) {
              recordingUrl = uploadedAudio.url;
              setAudioUrl(uploadedAudio.url);
            } else mediaUploadFailed = true;
          } catch (error) {
            console.warn("Recording saved locally; cloud upload will retry:", error);
            mediaUploadFailed = true;
          }
        }
      }
      // Build NEW page and APPEND (never wipe previous pages)
      const existingDoc = parseTopicPayload(selectedTopic.extracted_text || selectedTopic.extractedText);
      let pages = getTopicPages(existingDoc);
      // Merge in memory pages if newer
      if (topicPages.length > pages.length) pages = [...topicPages];

      const nextNum = pages.length + 1;
      const newPage: TopicPage = {
        id: pageId,
        pageNumber: nextNum,
        title: `Page ${nextNum}`,
        createdAt: new Date().toISOString(),
        transcript: (transcript || "").slice(0, 180_000),
        formattedNotes: (formattedNotes || transcript || "").slice(0, 180_000),
        segments: (segments || []).slice(0, 400),
        duration: recordingDuration,
        photos: permanentPhotos,
        photoBlobIds,
        photoCount: photos.length,
        hasRecording: !!(recordingUrl || audioUrl || audioBlobs.length),
        recordingUrl,
        recordingBlobId,
        language: detectedLanguage,
        uploadedFiles: [
          ...(recordingUrl
            ? [{ name: "Lecture recording", type: "audio", url: recordingUrl, size: audioBlobs[0]?.size }]
            : []),
          ...permanentPhotos.map((url, i) => ({ name: `Board photo ${i + 1}`, type: "image", url })),
        ],
      };

      pages = [...pages, newPage];
      const doc: TopicPayload = { version: 2, pages };
      const content = JSON.stringify(doc);
      const size = new Blob([content]).size;
      offlineRecovery = { content, size, pages, newPage, pageId, photoBlobIds, recordingBlobId };
      if (size > TOPIC_STORAGE_LIMIT) {
        throw new Error(
          `This topic would exceed 50 MB (${formatBytes(size)}). Delete older pages or upgrade your plan.`
        );
      }

      if (!navigator.onLine) {
        if (!user?.id) throw new Error("Sign in before saving an offline lecture note.");
        const offlineDraftId = `${user.id}:${selectedNotebook.id}:${selectedTopic.id}:${nextNum - 1}`;
        await idbPutDraft({
          id: offlineDraftId, userId: user.id, notebookId: selectedNotebook.id,
          topicId: selectedTopic.id, pageIndex: nextNum - 1, content, savedAt: Date.now(),
        });
        for (const blobId of [...photoBlobIds, ...(recordingBlobId ? ["live-recording-" + recordingBlobId] : [])]) {
          const media = await getOfflineBlob(user.id, blobId);
          if (!media) continue;
          const role = blobId.startsWith("live-recording-") ? "lecture_recording" : "board_photo";
          const mediaOperationId = "live-media-" + blobId;
          await enqueueOfflineOperation({
            userId: user.id, operationId: mediaOperationId, entity: "live-session",
            action: "upload-media", recordId: blobId,
            payload: {
              folderId: selectedNotebook.id, topicId: selectedTopic.id, blobId,
              name: String(media.metadata.name || (role === "lecture_recording" ? "lecture-recording.webm" : "board-photo.jpg")),
              mimeType: media.blob.type || "application/octet-stream", role,
            },
          });
        }
        const operationId = "live-topic-" + selectedNotebook.id + "-" + selectedTopic.id + "-" + nextNum;
        await enqueueOfflineOperation({
          userId: user.id, operationId, entity: "live-session", action: "update-topic-page",
          recordId: selectedTopic.id,
          payload: { notebookId: selectedNotebook.id, topicId: selectedTopic.id, name: selectedTopic.name, content, offlineDraftId },
        });
        const updatedTopic = { ...selectedTopic, extracted_text: content, extractedText: content, size_bytes: size };
        setSelectedTopic(updatedTopic);
        setTopicPages(pages);
        setSelectedPageIndex(pages.length - 1);
        applyTopicPage(newPage);
        queryClient.setQueryData(["/api/kb/folders", selectedNotebook.id, "files"], (current: any) =>
          Array.isArray(current) ? current.map((item: any) => item.id === selectedTopic.id ? updatedTopic : item) : current
        );
        toast({ title: `Saved Page ${nextNum} on this device`, description: "Your recording, board photos, transcript and notes are stored locally and queued for cloud sync." });
        setView("topic");
        setTopicTab("note");
        return;
      }

      const body = JSON.stringify({ name: selectedTopic.name, content });
      let res = await authFetch(
        `/api/kb/folders/${selectedNotebook.id}/files/${selectedTopic.id}`,
        { method: "PUT", headers: { "Content-Type": "application/json" }, body }
      );
      if (!res.ok) {
        res = await authFetch(`/api/kb/folders/${selectedNotebook.id}/files/text`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
        });
        if (res.ok) {
          try {
            await authFetch(
              `/api/kb/folders/${selectedNotebook.id}/files/${selectedTopic.id}`,
              { method: "DELETE" }
            );
          } catch {}
        }
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || err.error || `Save failed (${res.status})`);
      }
      const saved = await res.json();
      const updatedTopic = {
        ...selectedTopic,
        ...saved,
        extracted_text: saved.extracted_text || content,
        size_bytes: size,
      };
      setSelectedTopic(updatedTopic);
      setTopicPages(pages);
      setSelectedPageIndex(pages.length - 1);
      applyTopicPage(newPage);
      refetchTopics();
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders"] });
      toast({
        title: `Saved as Page ${nextNum}`,
        description: `${pages.length} page${pages.length === 1 ? "" : "s"} in this topic · ${formatBytes(size)} / 50 MB`,
      });
      setView("topic");
      setTopicTab("note");
    } catch (err: any) {
      // A phone can report online while the Render/API request still fails.
      // The media blobs and page payload have already been committed locally;
      // convert the failed cloud save into a durable outbox operation.
      if (user?.id && offlineRecovery) {
        try {
          const recovery = offlineRecovery;
          const offlineDraftId = `${user.id}:${selectedNotebook.id}:${selectedTopic.id}:${recovery.pages.length - 1}`;
          await idbPutDraft({ id: offlineDraftId, userId: user.id, notebookId: selectedNotebook.id, topicId: selectedTopic.id, pageIndex: recovery.pages.length - 1, content: recovery.content, savedAt: Date.now() });
          for (const blobId of [...recovery.photoBlobIds, ...(recovery.recordingBlobId ? [`live-recording-${recovery.recordingBlobId}`] : [])]) {
            const media = await getOfflineBlob(user.id, blobId);
            if (!media) continue;
            const role = blobId.startsWith("live-recording-") ? "lecture_recording" : "board_photo";
            await enqueueOfflineOperation({
              userId: user.id, operationId: "live-media-" + blobId, entity: "live-session",
              action: "upload-media", recordId: blobId,
              payload: { folderId: selectedNotebook.id, topicId: selectedTopic.id, blobId, name: String(media.metadata.name || (role === "lecture_recording" ? "lecture-recording.webm" : "board-photo.jpg")), mimeType: media.blob.type || "application/octet-stream", role },
            });
          }
          await enqueueOfflineOperation({
            userId: user.id, operationId: "live-topic-retry-" + selectedTopic.id + "-" + recovery.pageId,
            entity: "live-session", action: "update-topic-page", recordId: selectedTopic.id,
            payload: { notebookId: selectedNotebook.id, topicId: selectedTopic.id, name: selectedTopic.name, content: recovery.content, offlineDraftId },
          });
          const updatedTopic = { ...selectedTopic, extracted_text: recovery.content, extractedText: recovery.content, size_bytes: recovery.size };
          setSelectedTopic(updatedTopic); setTopicPages(recovery.pages); setSelectedPageIndex(recovery.pages.length - 1);
          applyTopicPage(recovery.newPage);
          queryClient.setQueryData(["/api/kb/folders", selectedNotebook.id, "files"], (current: any) => Array.isArray(current) ? current.map((item: any) => item.id === selectedTopic.id ? updatedTopic : item) : current);
          toast({ title: "Saved on this device", description: "Cloud could not be reached. Your lecture, board images and notes are saved locally and queued to sync." });
          setView("topic"); setTopicTab("note");
          return;
        } catch (localError: any) {
          toast({ title: "Local save needs attention", description: localError?.message || "Could not commit the lecture to device storage.", variant: "destructive" });
          return;
        }
      }
      const msg = err?.message || "Could not save";
      toast({ title: "Save failed", description: msg === "Failed to fetch" ? "Cloud is unreachable and a local recovery copy could not be confirmed." : msg, variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  }, [
    selectedNotebook, selectedTopic, transcript, formattedNotes, segments, user?.id,
    recordingDuration, photos, detectedLanguage, audioUrl, audioBlobs, topicPages,
    toast, refetchTopics, queryClient, applyTopicPage,
  ]);

  const removeSmartNotePhoto = (index: number) => {
    setPhotos((prev) => prev.filter((_, i) => i !== index));
    setEnhancedNotes((prev) =>
      prev
        .replace(new RegExp(`\\[PHOTO\\s*${index + 1}\\]`, "gi"), "")
        .replace(/\n{3,}/g, "\n\n")
    );
    toast({ title: "Photo removed", description: "Removed from this Smart Note page." });
  };

  const moveSmartNotePhoto = (index: number, dir: -1 | 1) => {
    setPhotos((prev) => {
      const next = [...prev];
      const j = index + dir;
      if (j < 0 || j >= next.length) return prev;
      const tmp = next[index]; next[index] = next[j]; next[j] = tmp;
      return next;
    });
  };

  const openShare = async (forcePublic?: boolean) => {
    if (!selectedNotebook) return;
    const isPublic = forcePublic !== undefined ? forcePublic : sharePublic;
    if (forcePublic !== undefined) setSharePublic(forcePublic);
    setShareMode("folder");
    setSharePageIds(topicPages.map((pg) => pg.id));
    setSharePreviewId(topicPages[selectedPageIndex]?.id || topicPages[0]?.id || null);
    try {
      const res = await authFetch(`/api/kb/folders/${selectedNotebook.id}/share`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          permission: isPublic ? "public" : "private",
          topicId: selectedTopic?.id,
          pageIds: shareMode === "pages" ? sharePageIds : undefined,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const token = data.shareToken || data.share_code;
        const base = `${window.location.origin}/shared/${token}`;
        const q = new URLSearchParams();
        if (selectedTopic?.id) q.set("topic", selectedTopic.id);
        setShareLink(base + (q.toString() ? `?${q}` : ""));
      } else setShareLink(`${window.location.origin}/live-session`);
    } catch { setShareLink(`${window.location.origin}/live-session`); }
    setShowShare(true);
  };

  const buildShareUrl = () => {
    if (!shareLink) return "";
    try {
      const u = new URL(shareLink);
      if (shareMode === "pages" && sharePageIds.length) {
        u.searchParams.set("pages", sharePageIds.join(","));
        if (selectedTopic?.id) u.searchParams.set("topic", selectedTopic.id);
      } else {
        u.searchParams.delete("pages");
      }
      return u.toString();
    } catch {
      return shareLink;
    }
  };

  const copyShare = async (target: "link" | "whatsapp" | "telegram" | "chat") => {
    const url = buildShareUrl();
    if (!url) return;
    if (target === "link" || target === "chat") { await navigator.clipboard.writeText(url); toast({ title: target === "chat" ? "Ready for Lenory Chat" : "Link copied", description: shareMode === "pages" ? `${sharePageIds.length} page(s) selected` : undefined }); }
    else if (target === "whatsapp") window.open(`https://wa.me/?text=${encodeURIComponent(url)}`, "_blank");
    else if (target === "telegram") window.open(`https://t.me/share/url?url=${encodeURIComponent(url)}`, "_blank");
  };

  const askLenory = () => {
    if (!selectedNotebook) return;
    const name = encodeURIComponent(selectedNotebook.name || "Notebook");
    // Chat expects newFolderSession + folderName to create a KB-scoped session
    setLocation(`/chat?newFolderSession=${selectedNotebook.id}&folderName=${name}`);
  };

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => { window.removeEventListener("online", handleOnline); window.removeEventListener("offline", handleOffline); };
  }, []);

  // Open a saved lecture directly from Offline Library and reuse Topic File's
  // existing transcription / note-generation flow with its local audio Blob.
  useEffect(() => {
    if (!user?.id || offlineGalleryOpenKeyRef.current) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("offlineGenerate") !== "1") return;
    const notebookId = params.get("notebookId") || "";
    const topicId = params.get("topicId") || "";
    const pageId = params.get("pageId") || "";
    if (!notebookId || !topicId) return;
    if (!selectedNotebook || selectedNotebook.id !== notebookId) {
      const notebook = folders.find((item) => item.id === notebookId);
      if (notebook) { setSelectedNotebook(notebook); setView("notebook"); }
      return;
    }
    if (topicsLoading) return;
    const topic = topicFiles.find((item) => item.id === topicId);
    if (!topic) return;
    const pages = getTopicPages(parseTopicPayload(topic.extracted_text || topic.extractedText));
    const pageIndex = Math.max(0, pages.findIndex((page) => page.id === pageId));
    const page = pages[pageIndex];
    if (!page) return;
    offlineGalleryOpenKeyRef.current = `${notebookId}:${topicId}:${page.id}`;
    setSelectedTopic(topic);
    setTopicPages(pages);
    setSelectedPageIndex(pageIndex);
    const pageState = loadPageIntoState(page);
    setTranscript(pageState.transcript);
    setFormattedNotes(pageState.formattedNotes);
    setSegments(pageState.segments);
    setRecordingDuration(pageState.duration);
    setDetectedLanguage(pageState.language);
    setPhotos(pageState.photos);
    setAudioUrl(pageState.recordingUrl || null);
    setAudioBlobs([]);
    setTopicTab("live");
    setView("recording");
    const recordingId = page.recordingBlobId ? "live-recording-" + page.recordingBlobId : "";
    if (recordingId) {
      void getOfflineBlob(user.id, recordingId).then((saved) => {
        if (!saved) {
          if (!pageState.recordingUrl) toast({ title: "Recording not found on this device", description: "The lecture metadata exists, but its audio file is missing.", variant: "destructive" });
          return;
        }
        const localUrl = URL.createObjectURL(saved.blob);
        setAudioBlobs([saved.blob]);
        setAudioUrl(localUrl);
        if (!pageState.duration) {
          const audio = new Audio(localUrl);
          audio.onloadedmetadata = () => { if (Number.isFinite(audio.duration) && audio.duration > 0) setRecordingDuration(Math.round(audio.duration)); };
        }
      }).catch((error) => toast({ title: "Could not open saved recording", description: error?.message || "Local audio could not be read.", variant: "destructive" }));
    }
    if (page.photoBlobIds?.length) {
      void Promise.all(page.photoBlobIds.map((id) => getOfflineBlob(user.id, id))).then((rows) => {
        const localPhotos = rows.filter(Boolean).map((row) => URL.createObjectURL(row!.blob));
        setPhotos([...(page.photos || []), ...localPhotos]);
      });
    }
  }, [user?.id, folders, selectedNotebook?.id, topicsLoading, topicFiles, toast]);

  if (authLoading) return <div className="min-h-screen flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;

  const handleDigitizeComplete = async (result: DigitizeResult) => {
    if (!selectedNotebook || !selectedTopic) {
      toast({ title: "Open a topic first", variant: "destructive" });
      return;
    }

    const noteText = (result.document || "").slice(0, 180_000);
    if (!noteText.trim()) {
      toast({ title: "Nothing to save", description: "No text was extracted.", variant: "destructive" });
      return;
    }

    const existingDoc = parseTopicPayload(selectedTopic.extracted_text || selectedTopic.extractedText);
    let pages = getTopicPages(existingDoc);
    if (topicPages.length > pages.length) pages = [...topicPages];

    const nextNum = pages.length + 1;
    const pageId = `page_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const localPhotos = (result.photoDataUrls || []).filter(Boolean);

    const newPage: TopicPage = {
      id: pageId,
      pageNumber: nextNum,
      title: `Scanned notes · Page ${nextNum}`,
      createdAt: new Date().toISOString(),
      transcript: "",
      formattedNotes: noteText,
      recordingSource: "scan",
      segments: [],
      duration: 0,
      photos: localPhotos,
      photoCount: localPhotos.length,
      hasRecording: false,
      language: undefined,
      uploadedFiles: localPhotos.map((url, i) => ({
        name: `Scanned page ${i + 1}`,
        type: "image",
        url,
      })),
    };

    const pagesOptimistic = [...pages, newPage];

    // INSTANT UI before network
    setTopicPages(pagesOptimistic);
    setSelectedPageIndex(pagesOptimistic.length - 1);
    setTranscript("");
    setSegments([]);
    setAudioUrl(null);
    setAudioBlobs([]);
    setRecordingDuration(0);
    setFormattedNotes(noteText);
    setPhotos(localPhotos);
    setTopicTab("note");
    setNoteEditing(false);
    setShowScanPhotos(localPhotos.length > 0);
    setShowDigitize(false);
    setView("topic");
    toast({
      title: `Page ${nextNum} ready`,
      description: "Showing on Note tab now. Syncing to your account…",
    });

    setIsSaving(true);
    try {
      // Upload images — never put data: URLs into topic JSON (broke multi-page saves)
      const permanentPhotos: string[] = [];
      for (let i = 0; i < localPhotos.length; i++) {
        const ph = localPhotos[i];
        if (ph.startsWith("http://") || ph.startsWith("https://")) {
          permanentPhotos.push(ph);
          continue;
        }
        try {
          let uploaded: { url: string } | null = null;
          if (ph.startsWith("data:")) {
            uploaded = await uploadPermanentMedia(selectedNotebook.id, {
              dataUrl: ph,
              name: `scan-p${nextNum}-${i + 1}.jpg`,
              mimeType: "image/jpeg",
              topicId: selectedTopic.id,
              role: "scanned_note",
            });
          } else if (ph.startsWith("blob:")) {
            const blob = await fetch(ph).then((r) => r.blob());
            uploaded = await uploadPermanentMedia(selectedNotebook.id, {
              file: blob,
              name: `scan-p${nextNum}-${i + 1}.jpg`,
              mimeType: blob.type || "image/jpeg",
              topicId: selectedTopic.id,
              role: "scanned_note",
            });
          }
          if (uploaded?.url) permanentPhotos.push(uploaded.url);
        } catch (upErr) {
          console.warn("scan photo upload failed", upErr);
        }
      }

      const photosForStore = permanentPhotos;
      const syncedPage: TopicPage = {
        ...newPage,
        photos: photosForStore,
        photoCount: photosForStore.length,
        uploadedFiles: photosForStore.map((url, i) => ({
          name: `Scanned page ${i + 1}`,
          type: "image",
          url,
        })),
      };
      const pagesFinal = [...pages, syncedPage];
      let doc: TopicPayload = { version: 2, pages: pagesFinal };
      let content = JSON.stringify(doc);
      let size = new Blob([content]).size;

      if (size > TOPIC_STORAGE_LIMIT) {
        const textOnly: TopicPage = { ...syncedPage, photos: [], photoCount: 0, uploadedFiles: [] };
        doc = { version: 2, pages: [...pages, textOnly] };
        content = JSON.stringify(doc);
        size = new Blob([content]).size;
      }

      const res = await authFetch(
        `/api/kb/folders/${selectedNotebook.id}/files/${selectedTopic.id}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: selectedTopic.name, content }),
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || err.error || `Save failed (${res.status})`);
      }

      setTopicPages(doc.pages || pagesFinal);
      setSelectedTopic({
        ...selectedTopic,
        extracted_text: content,
        extractedText: content,
        size_bytes: size,
        sizeBytes: size,
      });
      setPhotos(photosForStore.length ? photosForStore : localPhotos);
      setFormattedNotes(noteText);
      setSelectedPageIndex((doc.pages || pagesFinal).length - 1);
      setTopicTab("note");
      setShowScanPhotos(true);
      refetchTopics();
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders"] });
      toast({
        title: `Page ${nextNum} saved`,
        description: "Note tab has your text. Eye icon shows original images.",
      });
    } catch (e: any) {
      toast({
        title: "Note is on screen — cloud sync failed",
        description: e?.message || "Stay on this topic; text is already visible on Note tab.",
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const saveTranscriptEdits = async () => {
    if (!selectedNotebook || !selectedTopic) {
      setTranscript(editDraft);
      setIsEditingTranscript(false);
      toast({ title: "Transcript updated", description: "Save the page to keep it with this topic." });
      return;
    }
    const text = editDraft.slice(0, 180_000);
    try {
      const existingDoc = parseTopicPayload(selectedTopic.extracted_text || selectedTopic.extractedText);
      let pages = getTopicPages(existingDoc);
      if (topicPages.length >= pages.length) pages = [...topicPages];
      const idx = selectedPageIndex;
      if (idx < 0 || idx >= pages.length) {
        setTranscript(text);
        setIsEditingTranscript(false);
        toast({ title: "Transcript updated", description: "Save the page to store this edit." });
        return;
      }
      pages = pages.map((pg, i) => i === idx ? { ...pg, transcript: text, segments: [] } : pg);
      const content = JSON.stringify({ version: 2, pages } satisfies TopicPayload);
      const offlineDraftId = `${user?.id || "local"}:${selectedNotebook.id}:${selectedTopic.id}:${idx}`;
      if (user?.id) await idbPutDraft({ id: offlineDraftId, userId: user.id, notebookId: selectedNotebook.id, topicId: selectedTopic.id, pageIndex: idx, content, savedAt: Date.now() });
      setTranscript(text);
      setSegments([]);
      setTopicPages(pages);
      setSelectedTopic({ ...selectedTopic, extracted_text: content, extractedText: content });
      setIsEditingTranscript(false);
      if (!navigator.onLine) {
        if (!user?.id) throw new Error("Sign in to save transcript edits offline.");
        await enqueueOfflineOperation({ userId: user.id, operationId: `live-transcript-edit-${selectedTopic.id}-${idx}-${Date.now()}`, entity: "live-session", action: "update-topic-page", recordId: selectedTopic.id, payload: { notebookId: selectedNotebook.id, topicId: selectedTopic.id, name: selectedTopic.name, content, offlineDraftId } });
        toast({ title: "Transcript saved on this device", description: "It will sync when the connection returns." });
        return;
      }
      try {
        const response = await authFetch(`/api/kb/folders/${selectedNotebook.id}/files/${selectedTopic.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: selectedTopic.name, content }) });
        if (!response.ok) throw new Error("Cloud save failed");
        toast({ title: "Transcript saved" });
      } catch {
        if (!user?.id) throw new Error("Cloud save failed and no local account is available.");
        await enqueueOfflineOperation({ userId: user.id, operationId: `live-transcript-edit-${selectedTopic.id}-${idx}-${Date.now()}`, entity: "live-session", action: "update-topic-page", recordId: selectedTopic.id, payload: { notebookId: selectedNotebook.id, topicId: selectedTopic.id, name: selectedTopic.name, content, offlineDraftId } });
        toast({ title: "Transcript saved on this device", description: "Cloud is unreachable. Your edit is queued." });
      }
    } catch (error:any) {
      toast({ title: "Could not save transcript", description: error?.message || "Local storage is unavailable.", variant: "destructive" });
    }
  };

  const saveNoteEdits = async () => {
    if (!selectedNotebook || !selectedTopic) return;
    const text = noteDraft.slice(0, 180_000);
    const idx = selectedPageIndex;
    try {
      setIsSaving(true);
      const existingDoc = parseTopicPayload(selectedTopic.extracted_text || selectedTopic.extractedText);
      let pages = getTopicPages(existingDoc);
      if (topicPages.length >= pages.length) pages = [...topicPages];
      if (idx < 0 || idx >= pages.length) throw new Error("This note page could not be found. Reopen the topic and try again.");
      pages = pages.map((pg, i) => i === idx ? { ...pg, formattedNotes: text, enhancedNotes: text } : pg);
      const content = JSON.stringify({ version: 2, pages } satisfies TopicPayload);
      const offlineDraftId = user?.id ? `${user.id}:${selectedNotebook.id}:${selectedTopic.id}:${idx}` : null;
      if (!user?.id || !offlineDraftId) throw new Error("Sign in to save note edits on this device.");
      await idbPutDraft({ id: offlineDraftId, userId: user.id, notebookId: selectedNotebook.id, topicId: selectedTopic.id, pageIndex: idx, content, savedAt: Date.now() });
      const updatedTopic = { ...selectedTopic, extracted_text: content, extractedText: content, size_bytes: new Blob([content]).size };
      setTopicPages(pages);
      setSelectedTopic(updatedTopic);
      setFormattedNotes(text);
      const queueCloudSave = async () => enqueueOfflineOperation({
        userId: user.id!,
        operationId: `live-note-edit-${selectedTopic.id}-${idx}-${Date.now()}`,
        entity: "live-session",
        action: "update-topic-page",
        recordId: selectedTopic.id,
        payload: { notebookId: selectedNotebook.id, topicId: selectedTopic.id, name: selectedTopic.name, content, offlineDraftId },
      });
      if (!navigator.onLine) {
        await queueCloudSave();
        setNoteEditing(false);
        toast({ title: "Note saved on this device", description: "Your edit is safely stored and will sync when internet returns." });
        return;
      }
      try {
        const res = await authFetch(`/api/kb/folders/${selectedNotebook.id}/files/${selectedTopic.id}`, {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: selectedTopic.name, content }),
        });
        if (!res.ok) {
          const error = await res.json().catch(() => ({}));
          throw new Error(error.message || error.error || `Cloud save failed (${res.status})`);
        }
        await idbDeleteDraft(offlineDraftId);
        setNoteEditing(false);
        toast({ title: "Note saved", description: "Your edited note is saved to LENORY and this device." });
      } catch {
        await queueCloudSave();
        setNoteEditing(false);
        toast({ title: "Note saved on this device", description: "Cloud is unreachable. Your edit is queued and will sync automatically." });
      }
    } catch (e: any) {
      toast({ title: "Note not saved", description: e?.message || "Could not save this note. Your editor remains open so you can retry.", variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  };


  const deleteTopicPage = async (pageIndex: number) => {
    if (!selectedNotebook || !selectedTopic) return;
    if (!confirm("Delete this page? Note text and scanned images on this page will be removed.")) return;
    try {
      setIsSaving(true);
      const existingDoc = parseTopicPayload(selectedTopic.extracted_text || selectedTopic.extractedText);
      let pages = getTopicPages(existingDoc);
      if (topicPages.length >= pages.length) pages = [...topicPages];
      if (pageIndex < 0 || pageIndex >= pages.length) return;
      pages = pages.filter((_, i) => i !== pageIndex).map((pg, i) => ({
        ...pg,
        pageNumber: i + 1,
        title: pg.title?.replace(/Page \d+/, `Page ${i + 1}`) || `Page ${i + 1}`,
      }));
      const doc: TopicPayload = { version: 2, pages };
      const content = JSON.stringify(doc);
      const body = JSON.stringify({ name: selectedTopic.name, content });
      const res = await authFetch(
        `/api/kb/folders/${selectedNotebook.id}/files/${selectedTopic.id}`,
        { method: "PUT", headers: { "Content-Type": "application/json" }, body }
      );
      if (!res.ok) throw new Error("Delete failed");
      setSelectedTopic({ ...selectedTopic, extracted_text: content, extractedText: content });
      setTopicPages(pages);
      const nextIdx = Math.max(0, Math.min(pageIndex, pages.length - 1));
      setSelectedPageIndex(nextIdx);
      if (pages[nextIdx]) {
        applyTopicPage(pages[nextIdx]);
      } else {
        setFormattedNotes("");
        setPhotos([]);
        setTranscript("");
        setSegments([]);
        setAudioUrl(null);
      }
      setShowScanPhotos(false);
      setNoteEditing(false);
      toast({ title: "Page deleted" });
    } catch (e: any) {
      toast({ title: "Could not delete page", description: e?.message, variant: "destructive" });
    } finally {
      setIsSaving(false);
    }
  };

  if (!user) return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6">
      <p className="text-muted-foreground">Sign in to use Write My Note</p>
      <Button asChild><Link href="/login">Sign in</Link></Button>
    </div>
  );

  const notebookUsed = selectedNotebook ? selectedNotebook.storageUsed ?? selectedNotebook.storage_used ?? 0 : 0;
  const notebookPct = Math.min(100, Math.round((notebookUsed / FOLDER_STORAGE_LIMIT) * 100));

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {view === "home" && (
        <>
          <header className="sticky top-0 z-40 bg-background/90 backdrop-blur border-b px-4 py-3">
            <div className="max-w-lg mx-auto flex items-start justify-between gap-3">
              <div>
                <h1 className="text-xl font-bold tracking-tight">Hello, {firstName} <span aria-hidden>👋</span></h1>
                <p className="text-sm text-muted-foreground">Let's make your notes smarter.</p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <ThemeToggle />
                <Button variant="outline" size="sm" asChild className="px-2 sm:px-3">
                  <Link href="/offline-library" className="flex items-center gap-1">
                    <HardDrive className="w-4 h-4" />
                    <span className="hidden xs:inline sm:inline text-xs sm:text-sm">Offline</span>
                  </Link>
                </Button>
                <Button variant="ghost" size="icon" asChild className="shrink-0" aria-label="Back to dashboard">
                  <Link href="/dashboard"><ArrowLeft className="w-5 h-5" /></Link>
                </Button>
              </div>
            </div>
          </header>
          <main className="flex-1 max-w-lg mx-auto w-full px-4 py-5 space-y-6">
            <div className="rounded-2xl bg-[#5B5CF0] text-white p-5 shadow-lg shadow-indigo-500/20">
              <div className="flex items-start gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0"><BookOpen className="w-5 h-5" /></div>
                <div>
                  <h2 className="font-semibold text-base leading-tight">Your Notes, Powered by Lenory</h2>
                  <p className="text-sm text-white/85 mt-1 leading-snug">Record, upload, or sort notes. We'll turn everything into organized, format notes.</p>
                </div>
              </div>
              <button type="button" onClick={() => setShowCreateNotebook(true)} className="w-full rounded-xl bg-white text-[#5B5CF0] font-semibold py-3 px-4 flex items-center justify-center gap-2 hover:bg-white/95 transition" data-testid="button-create-notebook">
                <Plus className="w-5 h-5" /> Create New Notebook
              </button>
            </div>
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold text-base">My Notebooks</h3>
                <span className="text-sm text-[#5B5CF0] font-medium">{folders.length > 0 ? `${folders.length}` : ""}</span>
              </div>
              {foldersLoading ? (
                <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
              ) : folders.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border p-8 text-center text-muted-foreground text-sm">No notebooks yet. Create one to start recording lectures.</div>
              ) : (
                <div className="space-y-2.5">
                  {folders.map((nb) => {
                    const used = nb.storageUsed ?? nb.storage_used ?? 0;
                    return (
                      <button key={nb.id} type="button" onClick={() => { setSelectedNotebook(nb); setView("notebook"); }}
                        className="w-full flex items-center gap-3 rounded-xl border border-border bg-card px-3.5 py-3.5 text-left hover:bg-muted/40 transition" data-testid={`notebook-${nb.id}`}>
                        <div className={`w-10 h-10 rounded-lg ${colorForId(nb.id)} flex items-center justify-center shrink-0`}><Folder className="w-5 h-5 text-white" /></div>
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-sm truncate">{nb.name}</p>
                          <p className="text-xs text-muted-foreground mt-0.5">{formatBytes(used)} / 100 MB{nb.updated_at || nb.created_at ? ` · Last updated ${relativeTime(nb.updated_at || nb.created_at)}` : ""}</p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </main>
        </>
      )}

      {view === "notebook" && selectedNotebook && (
        <>
          <header className="sticky top-0 z-40 bg-background/90 backdrop-blur border-b px-4 py-3">
            <div className="max-w-lg mx-auto">
              <div className="flex items-center gap-2 mb-2">
                <Button variant="ghost" size="icon" onClick={() => { setSelectedNotebook(null); setView("home"); }}><ArrowLeft className="w-5 h-5" /></Button>
                <div className="flex-1 min-w-0">
                  <h1 className="font-bold text-lg truncate">{selectedNotebook.name}</h1>
                  <p className="text-xs text-muted-foreground">
                    {selectedNotebook.meta?.academicSession || selectedNotebook.meta?.semester
                      ? [selectedNotebook.meta?.academicSession, selectedNotebook.meta?.semester].filter(Boolean).join(" · ")
                      : "Notebook"}
                    {selectedNotebook.meta?.lecturer ? ` · ${selectedNotebook.meta.lecturer}` : ""}
                  </p>
                </div>
                <Button variant="ghost" size="icon" onClick={() => setShowSearch((s) => !s)}><Search className="w-5 h-5" /></Button>
              </div>
              <div className="px-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground mb-1">
                  <span className="flex items-center gap-1"><HardDrive className="w-3.5 h-3.5" />{formatBytes(notebookUsed)} / 100 MB</span>
                  <span>{notebookPct}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                  <div className={`h-full rounded-full transition-all ${notebookPct >= 90 ? "bg-red-500" : notebookPct >= 70 ? "bg-amber-500" : "bg-primary"}`} style={{ width: `${notebookPct}%` }} />
                </div>
                {notebookPct >= 90 && <p className="text-xs text-red-500 mt-1">Storage almost full — upgrade plan or delete topics.</p>}
              </div>
            </div>
          </header>
          <main className="flex-1 max-w-lg mx-auto w-full px-4 py-4 space-y-4">
            {showSearch && (
              <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search topics…" className="w-full px-3 py-2 text-sm rounded-lg bg-muted/40 border border-border focus:outline-none focus:ring-1 focus:ring-primary" autoFocus />
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" className="gap-1.5" onClick={() => setShowCreateTopic(true)} data-testid="button-add-topic"><Plus className="w-4 h-4" />Add New Topic</Button>
              <Button size="sm" variant="outline" className="gap-1.5" onClick={askLenory}><MessageSquare className="w-4 h-4" />Ask Lenory</Button>
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => openShare()}><Share2 className="w-4 h-4" />Share</Button>
            </div>
            {topicsLoading ? (
              <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
            ) : topicFiles.length === 0 ? (
              <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">No topics yet. Add a topic, then record or upload a lecture.</div>
            ) : (
              <div className="space-y-2">
                {topicFiles.filter((t) => !searchQuery || t.name.toLowerCase().includes(searchQuery.toLowerCase()) || (t.extracted_text || t.extractedText || "").toLowerCase().includes(searchQuery.toLowerCase())).map((t) => {
                  const size = t.size_bytes ?? t.sizeBytes ?? 0;
                  const pageCount = getTopicPages(parseTopicPayload(t.extracted_text || t.extractedText)).length;
                  return (
                    <div key={t.id} className="flex items-center gap-2 rounded-xl border bg-card px-3 py-3">
                      <button type="button" className="flex-1 flex items-center gap-3 text-left min-w-0" onClick={() => {
                        setSelectedTopic(t);
                        const payload = parseTopicPayload(t.extracted_text || t.extractedText);
                        const pages = getTopicPages(payload);
                        setTopicPages(pages);
                        const idx = Math.max(0, pages.length - 1);
                        setSelectedPageIndex(idx);
                        const page = pages[idx] || null;
                        applyTopicPage(page);
                        void restoreOfflineTopicDraft(t, idx);
                        setTopicTab(page?.formattedNotes ? "note" : "live");
                        setView("topic");
                      }}>
                        <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0"><FileText className="w-4 h-4 text-primary" /></div>
                        <div className="min-w-0">
                          <p className="font-medium text-sm truncate">{t.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {pageCount > 0 ? `${pageCount} page${pageCount === 1 ? "" : "s"} · ` : ""}
                            {formatBytes(size)} / 50 MB · {relativeTime(t.created_at || t.createdAt)}
                          </p>
                        </div>
                      </button>
                      <Button variant="ghost" size="icon" className="shrink-0" onClick={() => { if (confirm(`Delete "${t.name}" permanently?`)) deleteTopicMutation.mutate(t.id); }}><Trash2 className="w-4 h-4 text-destructive" /></Button>
                      <Button variant="ghost" size="icon" className="shrink-0" onClick={() => { setSelectedTopic(t); openShare(); }}><Share2 className="w-4 h-4" /></Button>
                    </div>
                  );
                })}
              </div>
            )}
          </main>
        </>
      )}
      {view === "topic" && selectedTopic && selectedNotebook && (
        <>
          <header className="sticky top-0 z-40 bg-background/90 backdrop-blur border-b px-4 py-3">
            <div className="max-w-lg mx-auto flex items-center gap-2">
              <Button variant="ghost" size="icon" onClick={() => { stopSegmentAudio(); setSelectedTopic(null); setView("notebook"); }}><ArrowLeft className="w-5 h-5" /></Button>
              <div className="flex-1 min-w-0">
                <h1 className="font-bold text-base truncate">{selectedTopic.name}</h1>
                <p className="text-xs text-muted-foreground">
                  {selectedNotebook.name}
                  {topicPages.length > 0 ? ` · ${topicPages.length} page${topicPages.length === 1 ? "" : "s"} · ${formatBytes(selectedTopic.size_bytes ?? selectedTopic.sizeBytes ?? 0)} / 50 MB` : ""}
                </p>
              </div>
            </div>
          </header>
          <main className="flex-1 max-w-lg mx-auto w-full px-4 py-4 space-y-4">
            {/* Page selector — each save/upload is a numbered page */}
            {topicPages.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Pages in this topic</p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {topicPages.map((pg, idx) => (
                  <div key={pg.id || idx} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        stopSegmentAudio();
                        setSelectedPageIndex(idx);
                        applyTopicPage(pg);
                        setTopicTab(pg.formattedNotes ? "note" : "live");
                      }}
                      className={`min-w-[5.5rem] rounded-xl border px-3 py-2 text-left transition ${
                        selectedPageIndex === idx ? "border-primary bg-primary/15 ring-1 ring-primary" : "bg-muted/30"
                      }`}
                    >
                      <p className="text-sm font-semibold">Page {pg.pageNumber}</p>
                      <p className="text-[10px] text-muted-foreground truncate">
                        {pg.title || relativeTime(pg.createdAt)}
                        {pg.hasRecording || pg.recordingUrl ? " · 🎧" : ""}
                        {(pg.photos?.length || 0) > 0 ? " · 📷" : ""}
                      </p>
                    </button>
                    <button
                      type="button"
                      title="Delete this page"
                      className="absolute -top-1.5 -right-1.5 h-6 w-6 rounded-full bg-destructive text-white flex items-center justify-center shadow z-10"
                      onClick={(e) => { e.stopPropagation(); deleteTopicPage(idx); }}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <Button size="sm" className="gap-1.5" onClick={() => { stopSegmentAudio(); setShowStartRecCard(true); }}><Mic className="w-4 h-4" />Record</Button>
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => fileInputRef.current?.click()}><Upload className="w-4 h-4" />Upload</Button>
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => videoInputRef.current?.click()}><FileText className="w-4 h-4" />Video</Button>
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => toast({ title: "Upcoming feature", description: "Link import is coming soon." })}><Link2 className="w-4 h-4" />Link · Soon</Button>
                          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setShowDigitize(true)} data-testid="button-scan-notes"><ImageIcon className="w-4 h-4" />Scan notes</Button>
            </div>
            <input ref={fileInputRef} type="file" accept="audio/*,.mp3,.wav,.webm,.m4a,.ogg,.aac,.flac" className="hidden" onChange={handleUploadRecording} />
            <input ref={videoInputRef} type="file" accept="video/*,.mp4,.webm,.mov" className="hidden" onChange={handleUploadRecording} />

            {(transcript || formattedNotes || audioUrl || photos.length > 0 || topicPages.length > 0) ? (
              <>
                <div className="flex rounded-lg border p-0.5 bg-muted/30">
                  <button type="button" className={`flex-1 text-sm py-2 rounded-md font-medium transition ${topicTab === "live" ? "bg-background shadow-sm" : "text-muted-foreground"}`} onClick={() => setTopicTab("live")}>Live Class</button>
                  <button type="button" className={`flex-1 text-sm py-2 rounded-md font-medium transition ${topicTab === "note" ? "bg-background shadow-sm" : "text-muted-foreground"}`} onClick={() => setTopicTab("note")}>Smart Note</button>
                </div>

                {topicTab === "live" && (
                  <div className="space-y-4">
                    <div className="rounded-xl border bg-card p-4 space-y-2">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                        Recording · Page {topicPages[selectedPageIndex]?.pageNumber || 1}
                      </p>
                      {audioUrl ? (
                        <>
                          <audio
                            ref={audioElRef}
                            controls
                            src={audioUrl}
                            className="w-full h-10"
                            onPlay={() => setIsSegPlaying(true)}
                            onPause={() => setIsSegPlaying(false)}
                            onEnded={() => { setIsSegPlaying(false); setPlayingSegIndex(null); }}
                          />
                          <p className="text-xs text-muted-foreground">
                            Duration {formatDuration(recordingDuration)}
                            {audioUrl.startsWith("http") ? " · Saved permanently" : ""}
                          </p>
                        </>
                      ) : (
                        <p className="text-sm text-muted-foreground">
                          No recording on this page yet. Record or upload, generate notes, then Save Transcription — audio is stored so taps on transcript lines can play.
                        </p>
                      )}
                    </div>

                                        <div className="rounded-xl border bg-card p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Transcript</p>
                        <div className="flex items-center gap-1">
                          {selectedSegIndex != null && (
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8"
                              title="Edit highlighted line"
                              onClick={() => {
                                const s = segments[selectedSegIndex!];
                                if (!s) return;
                                setEditingSegIndex(selectedSegIndex);
                                setEditSegDraft(s.text || "");
                              }}
                            >
                              <Pencil className="w-4 h-4" />
                            </Button>
                          )}
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8"
                            title="Add segment or missing text"
                            onClick={() => {
                              if (selectedSegIndex != null && segments[selectedSegIndex]) {
                                setAddSegStart(String(Math.floor(segments[selectedSegIndex].start || 0)));
                                setAddSegSpeaker(segments[selectedSegIndex].speaker || "");
                                setAddSegText("");
                              } else {
                                const last = segments[segments.length - 1];
                                const a = audioElRef.current || segAudioRef.current;
                                const t0 = a && Number.isFinite(a.currentTime) ? a.currentTime : (last ? (last.end ?? last.start ?? 0) + 1 : 0);
                                setAddSegStart(String(Math.floor(t0)));
                                setAddSegSpeaker("");
                                setAddSegText("");
                              }
                              setShowAddSeg(true);
                            }}
                          >
                            <Plus className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                      <p className="text-[10px] text-muted-foreground">
                        Play audio — the active line highlights. Select a line, then use the pen to edit or + to add a speaker / missing words.
                      </p>
                      {showAddSeg && (
                        <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
                          <p className="text-xs font-medium">
                            {selectedSegIndex != null
                              ? `Selected line · ${formatDuration(segments[selectedSegIndex]?.start || 0)}`
                              : "Add speaker or missing words"}
                          </p>
                          <p className="text-[10px] text-muted-foreground leading-relaxed">
                            Play the audio to the place that is missing, then tap <strong>Fill missing from audio</strong> —
                            new timestamps and text are created automatically. You do not need to type seconds.
                          </p>
                          <input
                            className="w-full rounded-md border bg-background px-2 py-1.5 text-xs"
                            placeholder="Speaker name (optional) — select a line first, then type a name"
                            value={addSegSpeaker}
                            onChange={(e) => setAddSegSpeaker(e.target.value)}
                            list="live-speakers"
                          />
                          <datalist id="live-speakers">
                            {speakers.map((sp) => <option key={sp} value={sp} />)}
                          </datalist>
                          <textarea
                            className="w-full rounded-md border bg-background px-2 py-1.5 text-sm min-h-[56px]"
                            placeholder="Optional: type words yourself if you already know them"
                            value={addSegText}
                            onChange={(e) => setAddSegText(e.target.value)}
                          />
                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              className="gap-1"
                              disabled={isGapTranscribing || !resolveRecordingSrc()?.startsWith("http")}
                              onClick={transcribeGapFromLast}
                            >
                              {isGapTranscribing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                              Fill missing from audio
                            </Button>
                            <Button size="sm" variant="secondary" onClick={addManualSegment}>
                              Save speaker / typed line
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setShowAddSeg(false)}>Cancel</Button>
                          </div>
                        </div>
                      )}
                      {transcript ? (
                        segments.length > 0 ? (
                          <div className="space-y-1 max-h-96 overflow-y-auto">
                            {segments.map((s, i) => {
                              const active = playingSegIndex === i;
                              const selected = selectedSegIndex === i;
                              const editing = editingSegIndex === i;
                              return (
                                <div
                                  key={i}
                                  className={`flex items-start gap-2 rounded-lg px-2 py-1.5 text-sm transition ${
                                    active ? "bg-primary/15 ring-1 ring-primary" : selected ? "bg-muted ring-1 ring-border" : "hover:bg-muted/50"
                                  }`}
                                  onClick={() => setSelectedSegIndex(i)}
                                >
                                  <button
                                    type="button"
                                    className="mt-0.5 shrink-0 w-7 h-7 rounded-full border flex items-center justify-center bg-background"
                                    title={active && isSegPlaying ? "Pause" : "Play from here"}
                                    onClick={(e) => { e.stopPropagation(); toggleSegmentPlay(i, s.start || 0); }}
                                  >
                                    {active && isSegPlaying ? (
                                      <Pause className="w-3.5 h-3.5" />
                                    ) : (
                                      <Play className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 mb-0.5">
                                      <span className="text-xs font-mono text-primary">{formatDuration(s.start || 0)}</span>
                                      {s.speaker && <span className="text-[10px] font-semibold text-muted-foreground">{s.speaker}</span>}
                                    </div>
                                    {editing ? (
                                      <div className="space-y-1" onClick={(e) => e.stopPropagation()}>
                                        <textarea
                                          className="w-full rounded-md border bg-background px-2 py-1 text-sm min-h-[56px]"
                                          value={editSegDraft}
                                          onChange={(e) => setEditSegDraft(e.target.value)}
                                          autoFocus
                                        />
                                        <div className="flex gap-2">
                                          <Button size="sm" onClick={saveSegEdit}>Apply</Button>
                                          <Button size="sm" variant="ghost" onClick={() => setEditingSegIndex(null)}>Cancel</Button>
                                        </div>
                                      </div>
                                    ) : (
                                      <p className="text-left leading-snug">{s.text}</p>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <pre className="whitespace-pre-wrap text-sm font-sans max-h-64 overflow-y-auto">{transcript}</pre>
                        )
                      ) : (
                        <p className="text-sm text-muted-foreground">No transcript on this page yet.</p>
                      )}
                    </div>

                    <div className="rounded-xl border bg-card p-4 space-y-3">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Uploaded Files</p>
                      {photos.length === 0 && !audioUrl ? (
                        <p className="text-sm text-muted-foreground">No files on this page yet.</p>
                      ) : (
                        <div className="space-y-2">
                          {audioUrl && (
                            <div className="flex items-center gap-2 text-sm rounded-lg border px-3 py-2">
                              <Mic className="w-4 h-4 text-primary shrink-0" />
                              <span className="truncate">Lecture recording</span>
                              <span className="text-xs text-muted-foreground ml-auto">{formatDuration(recordingDuration)}</span>
                            </div>
                          )}
                          {photos.map((src, i) => (
                            <div key={i} className="flex items-center gap-3 rounded-lg border px-3 py-2">
                              <img src={src} alt="" className="w-12 h-12 object-cover rounded bg-muted" />
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium truncate">Board photo {i + 1}</p>
                                <p className="text-xs text-muted-foreground">
                                  {src.startsWith("http") ? "Saved permanently" : "Local (will upload on save)"}
                                </p>
                              </div>
                              {src.startsWith("http") && (
                                <a href={src} target="_blank" rel="noreferrer" className="text-xs text-primary shrink-0">Open</a>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {topicTab === "note" && (
                  <div className="rounded-xl border bg-card p-4 space-y-3">
                    <div className="flex items-center gap-2 not-prose">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide flex-1">
                        Note · Page {topicPages[selectedPageIndex]?.pageNumber || selectedPageIndex + 1 || 1}
                      </p>
                      <Button
                        type="button"
                        size="icon"
                        variant={noteEditing ? "default" : "outline"}
                        className="h-8 w-8"
                        title="Edit note"
                        onClick={() => {
                          if (!noteEditing) {
                            setNoteDraft(enhancedNotes || formattedNotes || "");
                            setNoteEditing(true);
                          } else {
                            setNoteEditing(false);
                          }
                        }}
                        data-testid="button-edit-note"
                      >
                        <Pencil className="w-4 h-4" />
                      </Button>
                      {(photos.length > 0 || (topicPages[selectedPageIndex]?.photos?.length ?? 0) > 0) && (
                        <Button
                          type="button"
                          size="icon"
                          variant={showScanPhotos ? "default" : "outline"}
                          className="h-8 w-8"
                          title="View original scanned images"
                          onClick={() => setShowScanPhotos((v) => !v)}
                          data-testid="button-view-scan-photos"
                        >
                          <Eye className="w-4 h-4" />
                        </Button>
                      )}
                    </div>

                    {showScanPhotos && (photos.length > 0 || (topicPages[selectedPageIndex]?.photos?.length ?? 0) > 0) && (
                      <div className="not-prose space-y-2">
                        <p className="text-[10px] text-muted-foreground uppercase font-semibold">Original scanned images</p>
                        <div className="flex gap-2 overflow-x-auto pb-1">
                          {(photos.length ? photos : (topicPages[selectedPageIndex]?.photos || [])).map((src, i) => (
                            <a key={i} href={src} target="_blank" rel="noreferrer" className="shrink-0">
                              <img src={src} alt={`Scan ${i + 1}`} className="h-28 w-28 object-cover rounded-lg border" />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}

                    {noteEditing ? (
                      <div className="not-prose space-y-2">
                        <textarea
                          className="w-full min-h-[40vh] max-h-[65vh] overflow-y-auto overscroll-contain rounded-lg border bg-background p-3 text-sm font-sans leading-relaxed resize-y touch-pan-y"
                          value={noteDraft}
                          onChange={(e) => setNoteDraft(e.target.value)}
                          placeholder="Edit your digital notes…"
                          rows={16}
                          onTouchMove={(e) => e.stopPropagation()}
                        />
                        <div className="flex gap-2 sticky bottom-0 bg-card/95 py-1">
                          <Button size="sm" variant="outline" onClick={() => setNoteEditing(false)}>Cancel</Button>
                          <Button size="sm" className="gap-1.5" onClick={() => saveNoteEdits()} disabled={isSaving}>
                            {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                            Save changes
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-6">
                        <div className="rounded-xl border border-primary/20 bg-card p-4 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold uppercase tracking-wide text-primary">Enhanced edition</p>
                            {photos.length > 0 && (
                              <span className="text-[10px] text-muted-foreground flex items-center gap-1"><Eye className="w-3 h-3" /> {photos.length} board photo{photos.length === 1 ? "" : "s"}</span>
                            )}
                          </div>
                          <div className="prose prose-sm dark:prose-invert max-w-none">
                            <ReactMarkdown remarkPlugins={[remarkGfm]}>
                              {enhancedNotes || formattedNotes || "No enhanced note yet. Save a LENORY recording transcription to build Smart Note."}
                            </ReactMarkdown>
                          </div>
                        </div>
                        {(summaryNotes || (formattedNotes && enhancedNotes && formattedNotes !== enhancedNotes)) && (
                          <div className="rounded-xl border bg-muted/20 p-4 space-y-2">
                            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Summarized version</p>
                            <div className="prose prose-sm dark:prose-invert max-w-none opacity-95">
                              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                {summaryNotes || "Summary will appear here after Smart Note finishes."}
                              </ReactMarkdown>
                            </div>
                            <p className="text-[10px] text-muted-foreground">Summary is read-only. Edit the enhanced edition above.</p>
                          </div>
                        )}
                        {photos.length > 0 && (
                          <div className="grid grid-cols-2 gap-2">
                            {photos.map((url, i) => (
                              <div key={i} className="rounded-lg border overflow-hidden bg-card">
                                <button type="button" className="w-full" onClick={() => window.open(url, "_blank")}>
                                  <img src={url} alt={`Board ${i + 1}`} className="w-full h-28 object-cover" />
                                </button>
                                <div className="flex items-center justify-between gap-1 px-1.5 py-1">
                                  <p className="text-[10px] text-muted-foreground">PHOTO {i + 1}</p>
                                  <div className="flex gap-0.5">
                                    <button type="button" className="text-[10px] px-1 rounded hover:bg-muted" onClick={() => moveSmartNotePhoto(i, -1)} disabled={i === 0}>↑</button>
                                    <button type="button" className="text-[10px] px-1 rounded hover:bg-muted" onClick={() => moveSmartNotePhoto(i, 1)} disabled={i === photos.length - 1}>↓</button>
                                    <button type="button" className="text-[10px] px-1 rounded text-destructive hover:bg-destructive/10" onClick={() => removeSmartNotePhoto(i)}>Del</button>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground space-y-3">
                <p>Record a lecture or upload audio/video. Each save creates a new <strong>page</strong> in this topic (counts toward 50 MB).</p>
                <div className="flex justify-center gap-2">
                  <Button onClick={() => setShowStartRecCard(true)} className="gap-2">
                    <Mic className="w-4 h-4" />Start Recording
                  </Button>
                </div>
              </div>
            )}
          </main>
        </>
      )}

      {view === "recording" && (
        <>
          <header className="sticky top-0 z-40 bg-background/90 backdrop-blur border-b px-4 py-3">
            <div className="max-w-lg mx-auto flex items-center gap-2">
              <Button variant="ghost" size="icon" onClick={() => { if (isRecording && !confirm("Stop recording and leave?")) return; if (isRecording) stopRecording(); setView(selectedTopic ? "topic" : "notebook"); }}><ArrowLeft className="w-5 h-5" /></Button>
              <div className="flex-1">
                <h1 className="font-bold text-base">Recording</h1>
                <p className="text-xs text-muted-foreground">{selectedTopic?.name || "Lecture"} · mono · local chunks</p>
              </div>
              <Button variant="outline" size="icon" onClick={() => cameraInputRef.current?.click()} disabled={!isRecording} title="Snap board photo"><Camera className="w-5 h-5" /></Button>
              {photos.length > 0 && <Badge variant="secondary" className="gap-1"><ImageIcon className="w-3 h-3" />{photos.length}</Badge>}
              <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleCameraCapture} />
            </div>
          </header>
          <main className="flex-1 max-w-lg mx-auto w-full px-4 py-8 flex flex-col items-center gap-6">
            {showOfflineNotice && (
              <div className="w-full rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm flex gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
                <div>
                  <p className="font-medium text-amber-700 dark:text-amber-300">Tip: turn off mobile data while recording</p>
                  <p className="text-muted-foreground text-xs mt-0.5">Capture runs fully offline. Process notes after class when online.</p>
                </div>
                <button type="button" onClick={() => setShowOfflineNotice(false)} className="shrink-0"><X className="w-4 h-4" /></button>
              </div>
            )}
            <div className={`relative w-36 h-36 rounded-full flex items-center justify-center transition-all ${isRecording && !isPaused ? "bg-red-500/20 ring-4 ring-red-500/30 shadow-[0_0_50px_rgba(239,68,68,0.3)]" : isPaused ? "bg-amber-500/20 ring-4 ring-amber-500/30" : "bg-muted/40 ring-4 ring-border"}`}>
              {isRecording && !isPaused && <div className="absolute inset-0 rounded-full animate-ping bg-red-500/10" />}
              <div className="flex flex-col items-center gap-1">
                <Mic className={`w-12 h-12 ${isRecording && !isPaused ? "text-red-500" : isPaused ? "text-amber-500" : "text-muted-foreground"}`} />
                <span className="font-mono font-bold tabular-nums text-lg">{formatDuration(recordingDuration)}</span>
              </div>
            </div>
            <p className="text-sm text-muted-foreground text-center">
              {isRecording && !isPaused && "Recording in progress…"}
              {isPaused && "Paused — tap Resume to continue"}
              {!isRecording && audioUrl && "Recording complete"}
              {!isRecording && !audioUrl && "Ready"}
            </p>
            {quietPeriod && isRecording && (
              <p className="text-xs text-amber-600 dark:text-amber-400">Quiet period detected — still recording (audio is never discarded)</p>
            )}
            <button type="button" className="text-xs text-primary underline" onClick={() => setShowSilenceSettings(true)}>
              Silence detection settings
            </button>
            <div className="flex flex-wrap items-center justify-center gap-3">
              {isRecording && (
                <>
                  <Button variant="outline" size="lg" className="gap-2" onClick={pauseResumeRecording}>{isPaused ? <Play className="w-5 h-5" /> : <Pause className="w-5 h-5" />}{isPaused ? "Resume" : "Pause"}</Button>
                  <Button variant="destructive" size="lg" className="gap-2 px-8" onClick={stopRecording}><Square className="w-4 h-4" />Stop</Button>
                </>
              )}
              {!isRecording && audioUrl && (
                <>
                  <Button size="lg" className="gap-2 px-8" onClick={transcribeAudio} disabled={!isOnline || isTranscribing || !audioBlobs.length} title={!isOnline ? "Reconnect to generate your note" : "Generate your Smart Note"}>
                    {isTranscribing ? <Loader2 className="w-5 h-5 animate-spin" /> : <BookOpen className="w-5 h-5" />}Generate My Note
                  </Button>
                  {!isOnline && selectedTopic && <Button size="lg" variant="outline" className="w-full max-w-sm gap-2" onClick={() => void saveToTopic()} disabled={isSaving || !audioBlobs.length}>
                    {isSaving ? <Loader2 className="w-4 h-4 animate-spin"/> : <Save className="w-4 h-4"/>}Save Recording Offline
                  </Button>}
                  <Button variant="outline" size="lg" onClick={() => setShowStartRecCard(true)}>Record Another</Button>
                  {!isOnline && <p className="text-xs text-muted-foreground text-center">Save this recording to the topic before starting another. Generate My Note becomes available when you reconnect.</p>}
                </>
              )}
            </div>
            {audioUrl && !isRecording && (
              <div className="w-full max-w-sm space-y-1">
                <p className="text-xs text-muted-foreground text-center">Duration {formatDuration(recordingDuration)} · ~{formatBytes(audioBlobs[0]?.size || 0)}</p>
                <audio ref={audioElRef} controls src={audioUrl} className="w-full h-10" />
              </div>
            )}
            {photos.length > 0 && (
              <div className="w-full">
                <p className="text-xs font-medium text-muted-foreground mb-2">Board photos</p>
                <div className="flex gap-2 overflow-x-auto pb-1">{photos.map((src, i) => <img key={i} src={src} alt="" className="h-20 w-20 object-cover rounded-lg border" />)}</div>
              </div>
            )}
          </main>
        </>
      )}

      {view === "transcript" && (
        <>
          <header className="sticky top-0 z-40 bg-background/90 backdrop-blur border-b px-4 py-3">
            <div className="max-w-lg mx-auto flex items-center gap-2 flex-wrap">
              <Button variant="ghost" size="icon" onClick={() => setView(audioUrl ? "recording" : "topic")}><ArrowLeft className="w-5 h-5" /></Button>
              <h1 className="font-bold text-base flex-1">Transcription</h1>
              {detectedLanguage && <Badge variant="secondary" className="text-xs uppercase">{detectedLanguage}</Badge>}
            </div>
            <div className="max-w-lg mx-auto flex flex-wrap gap-2 mt-2">
              <Button size="sm" variant="outline" className="gap-1" disabled={!audioUrl} onClick={() => { const el = audioElRef.current; if (el) { if (el.paused) el.play().catch(() => {}); else el.pause(); } }} title="Play / pause recording">
                <Play className="w-3.5 h-3.5" /> Play
              </Button>
              <Button size="sm" variant="outline" className="gap-1" disabled={!transcript} onClick={() => { setEditDraft(transcript); setIsEditingTranscript(true); }}>
                <Pencil className="w-3.5 h-3.5" /> Edit
              </Button>
              <Button
                size="sm"
                className="gap-1"
                disabled={!transcript || isSaving || isSmartNoteRunning}
                onClick={async () => {
                  await saveToTopic();
                  if (recordingSource === "lenory" && transcript) {
                    await runSmartNote(transcript);
                  }
                }}
              >
                {(isSaving || isSmartNoteRunning) ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                {isSmartNoteRunning ? "Building Smart Note…" : "Save Transcription"}
              </Button>
              {audioUrl && <Button size="sm" variant="outline" className="gap-1" onClick={() => audioElRef.current?.play()}><Play className="w-3.5 h-3.5" />Play</Button>}
              <Button size="sm" variant="outline" className="gap-1" onClick={() => { setIsEditingTranscript(true); setEditDraft(transcript); }}><Pencil className="w-3.5 h-3.5" />Edit</Button>
            </div>
          </header>
          <main className="flex-1 max-w-lg mx-auto w-full px-4 py-4 space-y-4">
            {isTranscribing && (
              <div className="flex items-center gap-3 p-4 rounded-xl bg-primary/10 border border-primary/20">
                <Loader2 className="w-5 h-5 animate-spin text-primary" />
                <div><p className="text-sm font-medium">Transcribing With Lenory</p><p className="text-xs text-muted-foreground">Long audio is processed in chunks</p></div>
              </div>
            )}
            {audioUrl && <audio ref={audioElRef} controls src={audioUrl} className="w-full h-10" />}
            {!transcript && !isTranscribing && audioUrl && (
              <div className="text-center space-y-3 py-8">
                <p className="text-sm text-muted-foreground">Audio ready. Generate a transcript.</p>
                <Button onClick={transcribeAudio} className="gap-2" disabled={!isOnline || !audioBlobs.length}><BookOpen className="w-4 h-4" />Generate My Note</Button>
              </div>
            )}
            {isEditingTranscript ? (
              <div className="space-y-2">
                <textarea value={editDraft} onChange={(e) => setEditDraft(e.target.value)} className="w-full min-h-[240px] p-3 text-sm rounded-xl border bg-card focus:outline-none focus:ring-1 focus:ring-primary" />
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => { void saveTranscriptEdits(); }}>Save edits</Button>
                  <Button size="sm" variant="ghost" onClick={() => setIsEditingTranscript(false)}>Cancel</Button>
                </div>
              </div>
            ) : transcript ? (
              <div className="rounded-xl border bg-card p-4 space-y-3">
                {segments.length > 0 ? segments.map((s, i) => (
                  <button
                    key={i}
                    type="button"
                    className="text-sm text-left w-full rounded-lg px-2 py-1.5 hover:bg-muted/50 transition"
                    onClick={() => {
                      const el = audioElRef.current;
                      if (el && Number.isFinite(s.start)) {
                        el.currentTime = Math.max(0, s.start);
                        el.play().catch(() => {});
                      }
                    }}
                    title="Tap to replay this part of the recording"
                  >
                    <span className="text-xs font-mono text-primary mr-2">{formatDuration(s.start || 0)}</span>
                    <span>{s.text}</span>
                  </button>
                )) : <p className="text-sm whitespace-pre-wrap leading-relaxed">{transcript}</p>}
              </div>
            ) : null}
          </main>
        </>
      )}

      {view === "formatted" && (
        <>
          <header className="sticky top-0 z-40 bg-background/90 backdrop-blur border-b px-4 py-3">
            <div className="max-w-lg mx-auto flex items-center gap-2">
              <Button variant="ghost" size="icon" onClick={() => setView("transcript")}><ArrowLeft className="w-5 h-5" /></Button>
              <h1 className="font-bold text-base flex-1">Formatted Note</h1>
              <Button size="sm" className="gap-1" onClick={saveToTopic} disabled={isSaving}>{isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}Save To Topic File</Button>
            </div>
          </header>
          <main className="flex-1 max-w-lg mx-auto w-full px-4 py-4">
            <article className="prose prose-sm dark:prose-invert max-w-none rounded-xl border bg-card p-5">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{formattedNotes}</ReactMarkdown>
            </article>
            {photos.length > 0 && (
              <div className="mt-4 space-y-2">
                <p className="text-sm font-medium">Lecture photographs</p>
                <div className="grid grid-cols-2 gap-2">{photos.map((src, i) => <img key={i} src={src} alt="" className="rounded-lg border object-cover w-full aspect-video" />)}</div>
              </div>
            )}
          </main>
        </>
      )}
      {showCreateNotebook && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-background border shadow-xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-lg">Create New Notebook</h2>
              <Button variant="ghost" size="icon" onClick={() => setShowCreateNotebook(false)}><X className="w-5 h-5" /></Button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-muted-foreground">Subject / Course Name *</label>
                <input value={nbName} onChange={(e) => setNbName(e.target.value)} placeholder="e.g. Biology, CSC 201" className="mt-1 w-full px-3 py-2 text-sm rounded-lg border bg-muted/30 focus:outline-none focus:ring-1 focus:ring-primary" />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Academic session</label>
                <input value={nbSession} onChange={(e) => setNbSession(e.target.value)} placeholder="e.g. 2025/2026" className="mt-1 w-full px-3 py-2 text-sm rounded-lg border bg-muted/30 focus:outline-none focus:ring-1 focus:ring-primary" />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Semester or term</label>
                <input value={nbSemester} onChange={(e) => setNbSemester(e.target.value)} placeholder="e.g. First Semester" className="mt-1 w-full px-3 py-2 text-sm rounded-lg border bg-muted/30 focus:outline-none focus:ring-1 focus:ring-primary" />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Optional lecturer or teacher name</label>
                <input value={nbLecturer} onChange={(e) => setNbLecturer(e.target.value)} placeholder="e.g. Dr. Okonkwo" className="mt-1 w-full px-3 py-2 text-sm rounded-lg border bg-muted/30 focus:outline-none focus:ring-1 focus:ring-primary" />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Optional tags</label>
                <input value={nbTags} onChange={(e) => setNbTags(e.target.value)} placeholder="comma-separated, e.g. exam, practical" className="mt-1 w-full px-3 py-2 text-sm rounded-lg border bg-muted/30 focus:outline-none focus:ring-1 focus:ring-primary" />
              </div>
              <p className="text-xs text-muted-foreground">Each notebook gets <strong>100 MB</strong> storage. Topics inside are capped at <strong>50 MB</strong> each.</p>
            </div>
            <Button className="w-full" disabled={!nbName.trim() || createNotebookMutation.isPending} onClick={() => createNotebookMutation.mutate()}>
              {createNotebookMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Create Notebook"}
            </Button>
          </div>
        </div>
      )}

      {showCreateTopic && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-background border shadow-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-lg">Add New Topic</h2>
              <Button variant="ghost" size="icon" onClick={() => setShowCreateTopic(false)}><X className="w-5 h-5" /></Button>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground">Topic title</label>
              <input value={topicName} onChange={(e) => setTopicName(e.target.value)} placeholder="e.g. Cell Division — Week 3" className="mt-1 w-full px-3 py-2 text-sm rounded-lg border bg-muted/30 focus:outline-none focus:ring-1 focus:ring-primary" />
            </div>
            <div className="flex items-center justify-center gap-6 py-4 border rounded-xl bg-muted/20">
              <button type="button" className="flex flex-col items-center gap-1 text-sm" onClick={() => {
                if (!topicName.trim()) { toast({ title: "Enter a topic title first", variant: "destructive" }); return; }
                createTopicMutation.mutate(topicName.trim(), { onSuccess: () => setShowStartRecCard(true) });
              }}>
                <div className="w-14 h-14 rounded-full bg-red-500/15 flex items-center justify-center"><Mic className="w-7 h-7 text-red-500" /></div>
                Record
              </button>
              <button type="button" className="flex flex-col items-center gap-1 text-sm" onClick={() => {
                if (!topicName.trim()) { toast({ title: "Enter a topic title first", variant: "destructive" }); return; }
                createTopicMutation.mutate(topicName.trim(), { onSuccess: () => fileInputRef.current?.click() });
              }}>
                <div className="w-14 h-14 rounded-full bg-primary/15 flex items-center justify-center"><Plus className="w-7 h-7 text-primary" /></div>
                Upload
              </button>
            </div>
            <Button className="w-full" disabled={!topicName.trim() || createTopicMutation.isPending} onClick={() => createTopicMutation.mutate(topicName.trim())}>
              {createTopicMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Create Topic"}
            </Button>
          </div>
        </div>
      )}

      {showStartRecCard && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-background border shadow-xl p-6 space-y-4 text-center">
            <div className="w-16 h-16 rounded-full bg-red-500/15 flex items-center justify-center mx-auto"><Mic className="w-8 h-8 text-red-500" /></div>
            <h2 className="font-bold text-lg">Start Recording</h2>
            <p className="text-sm text-muted-foreground">LENORY records locally on your device (mono). Pause, resume, and snap board photos without stopping.</p>
            <Button className="w-full gap-2" size="lg" onClick={startRecording}><Mic className="w-5 h-5" />Start Recording</Button>
            <Button variant="ghost" className="w-full" onClick={() => setShowStartRecCard(false)}>Cancel</Button>
          </div>
        </div>
      )}

      
      {showDigitize && (
        <HandwrittenDigitize
          open={showDigitize}
          onClose={() => setShowDigitize(false)}
          onComplete={handleDigitizeComplete}
        />
      )}

      {showShare && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-background border shadow-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-lg">Share</h2>
              <Button variant="ghost" size="icon" onClick={() => setShowShare(false)}><X className="w-5 h-5" /></Button>
            </div>
            <div className="flex items-center justify-between rounded-lg border p-3">
              <div className="flex items-center gap-2 text-sm">{sharePublic ? <Globe className="w-4 h-4" /> : <Lock className="w-4 h-4" />}{sharePublic ? "Public preview" : "Private (login required)"}</div>
              <button type="button" role="switch" aria-checked={sharePublic} onClick={() => {
                  const next = !sharePublic;
                  setSharePublic(next);
                  void openShare(next);
                }} className={`w-11 h-6 rounded-full transition ${sharePublic ? "bg-primary" : "bg-muted"} relative`}>
                <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition ${sharePublic ? "left-5" : "left-0.5"}`} />
              </button>
            </div>

            <div className="flex rounded-lg border p-0.5 bg-muted/30">
              <button type="button" className={`flex-1 text-xs py-2 rounded-md font-medium ${shareMode === "folder" ? "bg-background shadow-sm" : "text-muted-foreground"}`} onClick={() => setShareMode("folder")}>Whole notebook</button>
              <button type="button" className={`flex-1 text-xs py-2 rounded-md font-medium ${shareMode === "pages" ? "bg-background shadow-sm" : "text-muted-foreground"}`} onClick={() => setShareMode("pages")}>Share Page</button>
            </div>

            {shareMode === "pages" && (
              <div className="space-y-2 max-h-48 overflow-y-auto rounded-lg border p-2">
                <p className="text-[11px] text-muted-foreground px-1">Select pages to share. Preview content, then choose how to share.</p>
                {topicPages.length === 0 && <p className="text-xs text-muted-foreground p-2">No pages in this topic yet.</p>}
                {topicPages.map((pg) => {
                  const checked = sharePageIds.includes(pg.id);
                  return (
                    <div key={pg.id} className="flex items-start gap-2 rounded-md hover:bg-muted/40 p-1.5">
                      <input
                        type="checkbox"
                        className="mt-1 accent-primary"
                        checked={checked}
                        onChange={() => setSharePageIds((prev) => checked ? prev.filter((id) => id !== pg.id) : [...prev, pg.id])}
                      />
                      <button type="button" className="flex-1 text-left min-w-0" onClick={() => setSharePreviewId(pg.id)}>
                        <p className="text-xs font-medium truncate">Page {pg.pageNumber}{pg.title ? ` · ${pg.title}` : ""}</p>
                        <p className="text-[10px] text-muted-foreground truncate">{(pg.enhancedNotes || pg.formattedNotes || pg.transcript || "Empty").slice(0, 80)}</p>
                      </button>
                    </div>
                  );
                })}
                {sharePreviewId && (
                  <div className="rounded-md bg-muted/30 p-2 text-[11px] max-h-24 overflow-y-auto whitespace-pre-wrap">
                    {(topicPages.find((x) => x.id === sharePreviewId)?.enhancedNotes
                      || topicPages.find((x) => x.id === sharePreviewId)?.formattedNotes
                      || topicPages.find((x) => x.id === sharePreviewId)?.transcript
                      || "No preview").slice(0, 500)}
                  </div>
                )}
              </div>
            )}

            <p className="text-xs text-muted-foreground">Private links require sign-in. Public previews hide original recordings unless explicitly shared.</p>
            <p className="text-xs font-medium">Choose how to share</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" className="gap-2" onClick={() => void copyShare("chat")}><MessageSquare className="w-4 h-4" />Lenory Chat</Button>
              <Button variant="outline" className="gap-2" onClick={() => void copyShare("whatsapp")}>WhatsApp</Button>
              <Button variant="outline" className="gap-2" onClick={() => void copyShare("telegram")}>Telegram</Button>
              <Button variant="outline" className="gap-2" onClick={() => void copyShare("link")}><Link2 className="w-4 h-4" />Copy link</Button>
            </div>
            {(shareLink || buildShareUrl()) && <p className="text-xs break-all text-muted-foreground bg-muted/40 p-2 rounded-lg">{buildShareUrl()}</p>}
          </div>
        </div>
      )}

      {showSilenceSettings && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-background border shadow-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-lg">Silence detection</h2>
              <Button variant="ghost" size="icon" onClick={() => setShowSilenceSettings(false)}><X className="w-5 h-5" /></Button>
            </div>
            <p className="text-sm text-muted-foreground">
              After 15s without speech, a quiet-period indicator appears. Audio is never deleted because of silence.
            </p>
            <div className="flex items-center justify-between rounded-lg border p-3">
              <div className="text-sm pr-2">
                <p className="font-medium">Auto-pause on long silence</p>
                <p className="text-xs text-muted-foreground">After ~45s quiet, pause; resume when speech returns (experimental)</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoPauseOnSilence}
                onClick={() => setAutoPauseOnSilence((v) => !v)}
                className={`w-11 h-6 rounded-full transition shrink-0 ${autoPauseOnSilence ? "bg-primary" : "bg-muted"} relative`}
              >
                <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition ${autoPauseOnSilence ? "left-5" : "left-0.5"}`} />
              </button>
            </div>
            <Button className="w-full" onClick={() => setShowSilenceSettings(false)}>Done</Button>
          </div>
        </div>
      )}

      {showVideoUrl && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-background border shadow-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-lg">Paste video link</h2>
              <Button variant="ghost" size="icon" onClick={() => setShowVideoUrl(false)}><X className="w-5 h-5" /></Button>
            </div>
            <input
              value={videoUrlInput}
              onChange={(e) => setVideoUrlInput(e.target.value)}
              placeholder="https://youtube.com/… or Vimeo"
              className="w-full px-3 py-2 text-sm rounded-lg border bg-muted/30 focus:outline-none focus:ring-1 focus:ring-primary"
            />
            <p className="text-xs text-muted-foreground">
              Unsupported platforms show a notice. YouTube/Vimeo full download is restricted by policy — prefer uploading a file you are authorized to use.
            </p>
            <Button className="w-full" onClick={handleVideoUrlSubmit}>Continue</Button>
          </div>
        </div>
      )}
    </div>
  );
}
