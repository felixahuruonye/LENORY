// client/src/pages/KnowledgeBaseHome.tsx
import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation, Link } from "wouter";
import { apiRequest } from "@/lib/queryClient";
import { enqueueOfflineOperation, putLocalRecord, putOfflineBlob, getOfflineBlob, getLocalRecord, deleteOfflineBlob } from "@/lib/offlineDatabase";
import { supabase } from "@/lib/supabase";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogClose } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { GoogleDriveBrowser } from "@/components/integrations/GoogleDriveBrowser";
import { GoogleDocsBrowser } from "@/components/integrations/GoogleDocsBrowser";
import { GitHubRepoBrowser } from "@/components/integrations/GitHubRepoBrowser";
import {
  BookOpen, Upload, Trash2, Loader2, FileText, Brain,
  MessageCircle, Layers, ChevronLeft, ChevronRight, RotateCw, CheckCircle2, XCircle,
  FolderOpen, Plus, MoreVertical, Share2, Link2, QrCode, Copy, Eye,
  Database, Zap, Sparkles, GraduationCap, Clock, Users, Globe,
  Lock, Unlock, ChevronDown, File, Image, FileCode, FileJson,
  Music, Video, Archive, Download, ExternalLink, Settings, Coins,
  Cloud, GitBranch,
} from "lucide-react";
import { formatDistanceToNow, format } from "date-fns";

// ─── KB COMPONENT IMPORTS ────────────────────────────────────────────────────
import {
  FolderCard,
  FileItem,
  AIActions,
  FolderCreditsDialog,
  ShareDialog,
  GuideDialog,
} from "@/components/kb";

// ─── TYPES ─────────────────────────────────────────────────────────────────────

interface Folder {
  id: string;
  name: string;
  description: string | null;
  storage_used: number;
  storage_limit: number;
  credits_allocated: number;
  credits_used: number;
  is_archived: boolean;
  share_code: string | null;
  share_password: string | null;
  share_permission: string | null;
  share_expires_at: string | null;
  share_max_uses: number | null;
  share_current_uses: number | null;
  created_at: string;
  updated_at: string;
}

interface KBFile {
  id: string;
  folder_id: string;
  name: string;
  file_type: string;
  source_type: string;
  external_id: string | null;
  file_size: number;
  extracted_text: string | null;
  full_text_url: string | null;
  mime_type: string | null;
  processed: boolean;
  created_at: string;
  updated_at: string;
}

interface FolderCredits {
  balance: number;
  allocated: number;
  used: number;
}

// ─── GUIDE STEPS ─────────────────────────────────────────────────────────────

const GUIDE_STEPS = [
  {
    title: "📚 Welcome to Your Knowledge Base!",
    description: "This is your personal study hub. Upload notes, create folders, and practice with AI.",
  },
  {
    title: "📁 Create Folders",
    description: "Organize your materials by subject, course, or exam. Each folder gets 10 free credits to start.",
  },
  {
    title: "📤 Upload Files",
    description: "Upload from your computer, Google Drive, Google Docs, or paste a URL. We support PDFs, images, documents, and more!",
  },
  {
    title: "🤖 AI Practice",
    description: "Click 'Chat Practice' to talk with AI about your files. Generate quizzes and flashcards to test yourself!",
  },
  {
    title: "🔗 Share with Friends",
    description: "Share folders with classmates via link, QR code, or WhatsApp. Great for study groups!",
  },
  {
    title: "💰 Credits & Storage",
    description: "Each folder has its own credits and storage. Top up when needed. Pro and Premium users get more!",
  },
  {
    title: "🎉 You're Ready!",
    description: "Start organizing your study materials today.",
  },
];

// ─── MAIN COMPONENT ──────────────────────────────────────────────────────────

export default function KnowledgeBaseHome() {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFolder, setSelectedFolder] = useState<Folder | null>(null);
  const [viewingFile, setViewingFile] = useState<KBFile | null>(null);
  const [showCreateFolder, setShowCreateFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderDesc, setNewFolderDesc] = useState("");
  const [showShareDialog, setShowShareDialog] = useState(false);
  const [shareLink, setShareLink] = useState("");
  const [shareCode, setShareCode] = useState("");
  const [sharePermission, setSharePermission] = useState("view");
  const [showGuide, setShowGuide] = useState(false);
  const [guideStep, setGuideStep] = useState(0);
  const [showFileUpload, setShowFileUpload] = useState(false);
  const [uploadSource, setUploadSource] = useState<"computer" | "url" | "text">("computer");
  const [urlInput, setUrlInput] = useState("");
  const [textName, setTextName] = useState("");
  const [textContent, setTextContent] = useState("");
  const [editingFile, setEditingFile] = useState(false);
  const [editFileName, setEditFileName] = useState("");
  const [editFileContent, setEditFileContent] = useState("");
  const [uploadingFile, setUploadingFile] = useState<File | null>(null);
  const [showFolderCredits, setShowFolderCredits] = useState(false);
  const [selectedFolderForCredits, setSelectedFolderForCredits] = useState<Folder | null>(null);
  const [folderCredits, setFolderCredits] = useState<FolderCredits | null>(null);
  const [creditTransactions, setCreditTransactions] = useState<any[]>([]);
  const [topupAmount, setTopupAmount] = useState(10);
  const [isTopupLoading, setIsTopupLoading] = useState(false);
  const { user } = useAuth();
  const isAdmin = (user as any)?.email === "felixahuruonye@gmail.com";
  const userTier = (user as any)?.subscriptionTier || 'free';
  const isPremium = isAdmin || userTier === 'pro' || userTier === 'premium';
  const UPLOAD_BATCH_LIMITS: Record<string, number> = { free: 1, pro: 5, premium: 15 };
  const uploadBatchLimit = isAdmin ? 15 : (UPLOAD_BATCH_LIMITS[userTier] ?? 1);
  const [activeIntegration, setActiveIntegration] = useState<"google-drive" | "google-docs" | "github" | null>(null);

  // ─── QUERIES ────────────────────────────────────────────────────────────────

  // Get all folders
  const { data: folders = [], isLoading: foldersLoading, refetch: refetchFolders } = useQuery<Folder[]>({
    queryKey: ["/api/kb/folders"],
    queryFn: async () => {
      const local = user?.id ? await getLocalRecord<Folder[]>(user.id, "kbFolders", "all") : null;
      if (!navigator.onLine) return Array.isArray(local) ? local : [];
      try {
        const res = await apiRequest("GET", "/api/kb/folders");
        const remote = await res.json();
        const merged = Array.isArray(remote) ? remote : [];
        await queryClient.setQueryData(["/api/kb/folders"], merged);
        if (user?.id) await putLocalRecord(user.id, "kbFolders", "all", merged);
        return merged;
      } catch (error) {
        if (Array.isArray(local)) return local;
        throw error;
      }
    },
  });

  // Get files for selected folder
  const { data: files = [], isLoading: filesLoading, refetch: refetchFiles } = useQuery<KBFile[]>({
    queryKey: ["/api/kb/folders", selectedFolder?.id, "files"],
    queryFn: async () => {
      if (!selectedFolder) return [];
      const local = user?.id ? await getLocalRecord<KBFile[]>(user.id, "kbFiles", selectedFolder.id) : null;
      if (!navigator.onLine || String(selectedFolder.id).startsWith("local-")) return Array.isArray(local) ? local : [];
      try {
        const res = await apiRequest("GET", `/api/kb/folders/${selectedFolder.id}`);
        const data = await res.json();
        const remote = Array.isArray(data) ? data : (data.files || []);
        const pending = (Array.isArray(local) ? local : []).filter((file:any) => file?.isPendingSync);
        const merged = [...remote, ...pending.filter((file:any) => !remote.some((item:any) => item.id === file.id))];
        if (user?.id) await putLocalRecord(user.id, "kbFiles", selectedFolder.id, merged);
        return merged;
      } catch (error) {
        if (Array.isArray(local)) return local;
        throw error;
      }
    },
    enabled: !!selectedFolder,
  });

  // Get guide progress
  const { data: guideProgress } = useQuery({
    queryKey: ["/api/kb/guide/knowledge_base"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/kb/guide/knowledge_base");
      return res.json();
    },
  });

  // ─── MUTATIONS ─────────────────────────────────────────────────────────────

  // Create folder
  const createFolderMutation = useMutation({
    mutationFn: async ({ name, description }: { name: string; description?: string }) => {
      if (!navigator.onLine && user?.id) {
        const operationId = "kb-folder-" + (globalThis.crypto?.randomUUID?.() || Date.now().toString());
        const folder: any = { id: "local-" + operationId, name, description: description || null, created_at: new Date().toISOString(), isPendingSync: true };
        await enqueueOfflineOperation({ userId: user.id, operationId, entity: "knowledge-base", action: "create-folder", recordId: folder.id, payload: { name, description, clientMutationId: operationId } });
        const current = queryClient.getQueryData<Folder[]>(["/api/kb/folders"]) || [];
        queryClient.setQueryData(["/api/kb/folders"], [...current, folder]);
        await putLocalRecord(user.id, "kbFolders", "all", [...current, folder]);
        return { offline: true, folder };
      }
      try {
        const res = await apiRequest("POST", "/api/kb/folders", { name, description });
        return res.json();
      } catch (error) {
        if (!user?.id) throw error;
        const operationId = "kb-folder-" + (globalThis.crypto?.randomUUID?.() || Date.now().toString());
        const folder: any = { id: "local-" + operationId, name, description: description || null, created_at: new Date().toISOString(), isPendingSync: true };
        await enqueueOfflineOperation({ userId: user.id, operationId, entity: "knowledge-base", action: "create-folder", recordId: folder.id, payload: { name, description, clientMutationId: operationId } });
        const current = queryClient.getQueryData<Folder[]>(["/api/kb/folders"]) || [];
        const next = [...current, folder];
        queryClient.setQueryData(["/api/kb/folders"], next);
        await putLocalRecord(user.id, "kbFolders", "all", next);
        return { offline: true, folder };
      }
    },
    onSuccess: (result: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders"] });
      setShowCreateFolder(false);
      setNewFolderName("");
      setNewFolderDesc("");
      toast({ title: result?.offline ? "Folder saved on this device" : "Folder created!", description: result?.offline ? "It will sync when you reconnect." : "Your new folder is ready." });
    },
    onError: (err: any) => {
      toast({ title: "Failed to create folder", description: err.message, variant: "destructive" });
    },
  });

  // Delete folder
  const deleteFolderMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!navigator.onLine && user?.id) {
        const operationId = "kb-delete-folder-" + (globalThis.crypto?.randomUUID?.() || Date.now().toString());
        await enqueueOfflineOperation({ userId: user.id, operationId, entity: "knowledge-base", action: "delete-folder", recordId: id, payload: { folderId: id } });
        const current = queryClient.getQueryData<Folder[]>(["/api/kb/folders"]) || [];
        const next = current.filter((folder) => folder.id !== id);
        queryClient.setQueryData(["/api/kb/folders"], next);
        await putLocalRecord(user.id, "kbFolders", "all", next);
        return { offline: true };
      }
      try {
        await apiRequest("DELETE", `/api/kb/folders/${id}`);
        return { offline: false };
      } catch (error) {
        if (!user?.id) throw error;
        const operationId = "kb-delete-folder-" + id + "-" + Date.now();
        await enqueueOfflineOperation({ userId: user.id, operationId, entity: "knowledge-base", action: "delete-folder", recordId: id, payload: { folderId: id } });
        const current = queryClient.getQueryData<Folder[]>(["/api/kb/folders"]) || [];
        const next = current.filter((folder) => folder.id !== id);
        queryClient.setQueryData(["/api/kb/folders"], next);
        await putLocalRecord(user.id, "kbFolders", "all", next);
        return { offline: true };
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders"] });
      if (selectedFolder?.id) setSelectedFolder(null);
      toast({ title: "Folder deleted", description: "Folder and all files removed." });
    },
    onError: (err: any) => {
      toast({ title: "Failed to delete folder", description: err.message, variant: "destructive" });
    },
  });

  // Generate share link
  const shareMutation = useMutation({
    mutationFn: async ({ folderId, permission }: { folderId: string; permission: string }) => {
      const res = await apiRequest("POST", `/api/kb/folders/${folderId}/share`, { permission });
      return res.json();
    },
    onSuccess: (data) => {
      const code = data.shareToken || data.shareCode;
      setShareLink(`${window.location.origin}/shared/${code}`);
      setShareCode(code);
      toast({ title: "Share link generated!", description: "Copy the link to share with others." });
    },
    onError: (err: any) => {
      toast({ title: "Failed to generate share link", description: err.message, variant: "destructive" });
    },
  });

  // Remove share link
  const removeShareMutation = useMutation({
    mutationFn: async (folderId: string) => {
      await apiRequest("DELETE", `/api/kb/folders/${folderId}/share`);
    },
    onSuccess: () => {
      setShareLink("");
      setShareCode("");
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders"] });
      toast({ title: "Share link removed" });
    },
    onError: (err: any) => {
      toast({ title: "Failed to remove share link", description: err.message, variant: "destructive" });
    },
  });

  // Upload file to folder
  const uploadFileMutation = useMutation({
    mutationFn: async ({ folderId, file, description, silent }: { folderId: string; file: File; description?: string; silent?: boolean }) => {
      const operationId = "kb-upload-" + (globalThis.crypto?.randomUUID?.() || Date.now().toString());
      const blobId = "kb-upload-" + operationId;
      if (user?.id) await putOfflineBlob(user.id, blobId, file, { name: file.name, mimeType: file.type, size: file.size, folderId, source: "knowledge-base" });
      const savePendingLocally = async () => {
        if (!user?.id) throw new Error("Sign in to save this upload for later sync.");
        await enqueueOfflineOperation({ userId: user.id, operationId, entity: "knowledge-base", action: "upload-file", recordId: operationId, payload: { folderId, blobId, name: file.name, mimeType: file.type, description } });
        const localFile: any = { id: "local-" + operationId, folder_id: folderId, name: file.name, file_type: "upload", source_type: "upload", file_size: file.size, mime_type: file.type, created_at: new Date().toISOString(), isPendingSync: true };
        const key = ["/api/kb/folders", folderId, "files"];
        const current = queryClient.getQueryData<KBFile[]>(key) || [];
        const next = [...current.filter((item:any)=>item.id!==localFile.id), localFile];
        queryClient.setQueryData(key, next);
        await putLocalRecord(user.id, "kbFiles", folderId, next);
        return { data: localFile, silent, offline: true };
      };
      if (!navigator.onLine) return savePendingLocally();
      try {
        const formData = new FormData();
        formData.append("file", file);
        if (description) formData.append("description", description);
        const res = await apiRequest("POST", `/api/kb/folders/${folderId}/files`, formData);
        const remote = await res.json();
        if (user?.id && remote?.id) {
          await putOfflineBlob(user.id, "kb-file-" + remote.id, file, { name: file.name, mimeType: file.type, size: file.size, folderId, source: "knowledge-base" });
          await deleteOfflineBlob(user.id, blobId);
        }
        return { data: remote, silent, offline: false };
      } catch (error) {
        const message = String((error as any)?.message || error);
        if (!(error instanceof TypeError) && !/failed to fetch|network|timeout/i.test(message)) throw error;
        return savePendingLocally();
      }
    },
    onSuccess: ({ silent, offline }: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders", selectedFolder?.id, "files"] });
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders"] });
      setShowFileUpload(false);
      setUploadingFile(null);
      if (!silent) toast({ title: offline ? "File saved on this device" : "File uploaded!", description: offline ? "The original file will upload when you reconnect." : "Your file has been added to the folder." });
    },
    onError: (err: any) => {
      toast({ title: "Failed to upload file", description: err.message, variant: "destructive" });
    },
  });

  // Import a file from Google Drive
  const importDriveFileMutation = useMutation({
    mutationFn: async (file: { id: string; name: string; mimeType: string }) => {
      const res = await apiRequest("POST", "/api/integrations/google-drive/import", {
        fileId: file.id,
        fileName: file.name,
        mimeType: file.mimeType,
        kbFolderId: selectedFolder?.id,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders", selectedFolder?.id, "files"] });
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders"] });
      toast({ title: "Imported from Google Drive!", description: "The file has been added to your folder." });
    },
    onError: (err: any) => {
      toast({ title: "Import failed", description: err.message, variant: "destructive" });
    },
  });

  // Import a Google Doc (extracts text + saves as a KB file)
  const importGoogleDocMutation = useMutation({
    mutationFn: async (file: { id: string }) => {
      const res = await apiRequest("POST", "/api/integrations/google-docs/extract", {
        fileId: file.id,
        kbFolderId: selectedFolder?.id,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders", selectedFolder?.id, "files"] });
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders"] });
      toast({ title: "Imported from Google Docs!", description: "The document has been added to your folder." });
    },
    onError: (err: any) => {
      toast({ title: "Import failed", description: err.message, variant: "destructive" });
    },
  });

  // Import a file from a GitHub repo
  const importGitHubFileMutation = useMutation({
    mutationFn: async ({ repoName, branch, path }: { repoName: string; branch: string; path: string }) => {
      const res = await apiRequest("POST", "/api/integrations/github/import", {
        repoName, branch, path,
        kbFolderId: selectedFolder?.id,
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders", selectedFolder?.id, "files"] });
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders"] });
      toast({ title: "Imported from GitHub!", description: "The file has been added to your folder." });
    },
    onError: (err: any) => {
      toast({ title: "Import failed", description: err.message, variant: "destructive" });
    },
  });

  // Add URL to folder
  const addUrlMutation = useMutation({
    mutationFn: async ({ folderId, url, name }: { folderId: string; url: string; name?: string }) => {
      const res = await apiRequest("POST", `/api/kb/folders/${folderId}/files/url`, { url, name });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders", selectedFolder?.id, "files"] });
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders"] });
      setShowFileUpload(false);
      setUrlInput("");
      toast({ title: "URL added!", description: "The content has been saved to your folder." });
    },
    onError: (err: any) => {
      toast({ title: "Failed to add URL", description: err.message, variant: "destructive" });
    },
  });

  // Create text file
  const createTextMutation = useMutation({
    mutationFn: async ({ folderId, name, content }: { folderId: string; name: string; content: string }) => {
      if (!navigator.onLine && user?.id) {
        const operationId = "kb-text-" + (globalThis.crypto?.randomUUID?.() || Date.now().toString());
        await enqueueOfflineOperation({ userId: user.id, operationId, entity: "knowledge-base", action: "create-text", recordId: operationId, payload: { folderId, name, content, clientMutationId: operationId } });
        const localFile: any = { id: "local-" + operationId, folder_id: folderId, name, file_type: "text", source_type: "text", file_size: content.length, extracted_text: content, created_at: new Date().toISOString(), isPendingSync: true };
        const key = ["/api/kb/folders", folderId, "files"];
        const current = queryClient.getQueryData<KBFile[]>(key) || [];
        queryClient.setQueryData(key, [...current, localFile]);
        await putLocalRecord(user.id, "kbFiles", folderId, [...current, localFile]);
        return { offline: true, file: localFile };
      }
      try {
        const res = await apiRequest("POST", `/api/kb/folders/${folderId}/files/text`, { name, content });
        return res.json();
      } catch (error) {
        if (!user?.id) throw error;
        const operationId = "kb-text-" + (globalThis.crypto?.randomUUID?.() || Date.now().toString());
        await enqueueOfflineOperation({ userId: user.id, operationId, entity: "knowledge-base", action: "create-text", recordId: operationId, payload: { folderId, name, content, clientMutationId: operationId } });
        const localFile: any = { id: "local-" + operationId, folder_id: folderId, name, file_type: "text", source_type: "text", file_size: content.length, extracted_text: content, created_at: new Date().toISOString(), isPendingSync: true };
        const key = ["/api/kb/folders", folderId, "files"];
        const current = queryClient.getQueryData<KBFile[]>(key) || [];
        const next = [...current, localFile];
        queryClient.setQueryData(key, next);
        await putLocalRecord(user.id, "kbFiles", folderId, next);
        return { offline: true, file: localFile };
      }
    },
    onSuccess: (result: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders", selectedFolder?.id, "files"] });
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders"] });
      setShowFileUpload(false);
      setTextName("");
      setTextContent("");
      toast({ title: result?.offline ? "Note saved on this device" : "Note created!", description: result?.offline ? "It will sync when you reconnect." : "Your text has been saved to the folder." });
    },
    onError: (err: any) => {
      toast({ title: "Failed to create note", description: err.message, variant: "destructive" });
    },
  });

  // Delete file
  const deleteFileMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!selectedFolder) throw new Error("No folder selected");
      if (!navigator.onLine && user?.id) {
        const operationId = "kb-delete-file-" + (globalThis.crypto?.randomUUID?.() || Date.now().toString());
        await enqueueOfflineOperation({ userId: user.id, operationId, entity: "knowledge-base", action: "delete-file", recordId: id, payload: { folderId: selectedFolder.id, fileId: id } });
        const key = ["/api/kb/folders", selectedFolder.id, "files"];
        const current = queryClient.getQueryData<KBFile[]>(key) || [];
        const next = current.filter((file) => file.id !== id);
        queryClient.setQueryData(key, next);
        await putLocalRecord(user.id, "kbFiles", selectedFolder.id, next);
        return { offline: true };
      }
      try {
        await apiRequest("DELETE", `/api/kb/folders/${selectedFolder.id}/files/${id}`);
        return { offline: false };
      } catch (error) {
        if (!user?.id) throw error;
        const operationId = "kb-delete-file-" + id + "-" + Date.now();
        await enqueueOfflineOperation({ userId: user.id, operationId, entity: "knowledge-base", action: "delete-file", recordId: id, payload: { folderId: selectedFolder.id, fileId: id } });
        const key = ["/api/kb/folders", selectedFolder.id, "files"];
        const current = queryClient.getQueryData<KBFile[]>(key) || [];
        const next = current.filter((file) => file.id !== id);
        queryClient.setQueryData(key, next);
        await putLocalRecord(user.id, "kbFiles", selectedFolder.id, next);
        return { offline: true };
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders", selectedFolder?.id, "files"] });
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders"] });
      toast({ title: "File deleted" });
    },
    onError: (err: any) => {
      toast({ title: "Failed to delete file", description: err.message, variant: "destructive" });
    },
  });

  const openFolderChat = () => {
    if (!selectedFolder) return;
    setLocation(`/chat?newFolderSession=${selectedFolder.id}&folderName=${encodeURIComponent(selectedFolder.name)}`);
  };

  const updateTextFileMutation = useMutation({
    mutationFn: async ({ file, name, content }: { file: KBFile; name: string; content: string }) => {
      if (!selectedFolder) throw new Error("No folder selected");
      if (!navigator.onLine && user?.id) {
        const operationId = "kb-update-" + file.id;
        await enqueueOfflineOperation({ userId: user.id, operationId, entity: "knowledge-base", action: "update-file", recordId: file.id, payload: { folderId: selectedFolder.id, fileId: file.id, name, content } });
        const updated = { ...file, name, extracted_text: content, file_size: content.length, updated_at: new Date().toISOString() } as any;
        const key = ["/api/kb/folders", selectedFolder.id, "files"];
        const current = queryClient.getQueryData<KBFile[]>(key) || [];
        const next = current.map((item) => item.id === file.id ? updated : item);
        queryClient.setQueryData(key, next);
        await putLocalRecord(user.id, "kbFiles", selectedFolder.id, next);
        return { file: updated, offline: true };
      }
      try {
        const response = await apiRequest("PUT", `/api/kb/folders/${selectedFolder.id}/files/${file.id}`, { name, content });
        const saved = await response.json();
        const key = ["/api/kb/folders", selectedFolder.id, "files"];
        const current = queryClient.getQueryData<KBFile[]>(key) || [];
        const next = current.map((item) => item.id === file.id ? saved : item);
        queryClient.setQueryData(key, next);
        if (user?.id) await putLocalRecord(user.id, "kbFiles", selectedFolder.id, next);
        return { file: saved, offline: false };
      } catch (error) {
        if (!user?.id) throw error;
        const operationId = "kb-update-" + file.id + "-" + Date.now();
        await enqueueOfflineOperation({ userId: user.id, operationId, entity: "knowledge-base", action: "update-file", recordId: file.id, payload: { folderId: selectedFolder.id, fileId: file.id, name, content } });
        const updated = { ...file, name, extracted_text: content, file_size: content.length, updated_at: new Date().toISOString(), isPendingSync: true } as any;
        const key = ["/api/kb/folders", selectedFolder.id, "files"];
        const current = queryClient.getQueryData<KBFile[]>(key) || [];
        const next = current.map((item) => item.id === file.id ? updated : item);
        queryClient.setQueryData(key, next);
        await putLocalRecord(user.id, "kbFiles", selectedFolder.id, next);
        return { file: updated, offline: true };
      }
    },
    onSuccess: (result: any) => {
      setViewingFile(result.file); setEditingFile(false);
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders", selectedFolder?.id, "files"] });
      toast({ title: result.offline ? "Changes saved on this device" : "File updated", description: result.offline ? "Your edits will sync when you reconnect." : "Your changes have been saved." });
    },
    onError: (error: any) => toast({ title: "Could not save file", description: error.message, variant: "destructive" }),
  });

  // Generate quiz
  const generateQuizMutation = useMutation({
    mutationFn: async ({ folderId, questionCount }: { folderId: string; questionCount: number }) => {
      const res = await apiRequest("POST", `/api/kb/folders/${folderId}/quiz`, { questionCount });
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders", selectedFolder?.id, "files"] });
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders"] });
      toast({ title: "Quiz generated!", description: `Created ${data.questions?.length || 0} questions.` });
      if (data.file) setViewingFile({ ...data.file, extracted_text: JSON.stringify(data.questions) });
    },
    onError: (err: any) => {
      toast({ title: "Failed to generate quiz", description: err.message, variant: "destructive" });
    },
  });

  // Generate flashcards
  const generateFlashcardsMutation = useMutation({
    mutationFn: async ({ folderId, count }: { folderId: string; count: number }) => {
      const res = await apiRequest("POST", `/api/kb/folders/${folderId}/flashcards`, { count });
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders", selectedFolder?.id, "files"] });
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders"] });
      toast({ title: "Flashcards generated!", description: `Created ${data.flashcards?.length || 0} cards.` });
      if (data.file) setViewingFile({ ...data.file, extracted_text: JSON.stringify(data.flashcards) });
    },
    onError: (err: any) => {
      toast({ title: "Failed to generate flashcards", description: err.message, variant: "destructive" });
    },
  });

  // Generate summary
  const generateSummaryMutation = useMutation({
    mutationFn: async (folderId: string) => {
      const res = await apiRequest("POST", `/api/kb/folders/${folderId}/summary`);
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders", selectedFolder?.id, "files"] });
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders"] });
      toast({ title: "Summary generated!", description: "Opening it now." });
      if (data.file) setViewingFile({ ...data.file, extracted_text: data.summary });
    },
    onError: (err: any) => {
      toast({ title: "Failed to generate summary", description: err.message, variant: "destructive" });
    },
  });

  // Get folder credits
  const getFolderCredits = async (folderId: string) => {
    try {
      const res = await apiRequest("GET", `/api/kb/folders/${folderId}/credits`);
      const data = await res.json();
      setFolderCredits(data.credits);
      setCreditTransactions(data.transactions || []);
      setSelectedFolderForCredits(folders.find((f: Folder) => f.id === folderId) || null);
      setShowFolderCredits(true);
    } catch (err: any) {
      toast({ title: "Failed to fetch credits", description: err.message, variant: "destructive" });
    }
  };

  // Top up folder credits
  const topUpCreditsMutation = useMutation({
    mutationFn: async ({ folderId, amount }: { folderId: string; amount: number }) => {
      const res = await apiRequest("POST", `/api/kb/folders/${folderId}/credits/topup`, { amount });
      return res.json();
    },
    onSuccess: (data) => {
      setFolderCredits((prev) => ({ ...prev, balance: data.balance }));
      toast({ title: "Credits added!", description: `Added ${topupAmount} credits to this folder.` });
      setIsTopupLoading(false);
      queryClient.invalidateQueries({ queryKey: ["/api/kb/folders"] });
    },
    onError: (err: any) => {
      toast({ title: "Failed to add credits", description: err.message, variant: "destructive" });
      setIsTopupLoading(false);
    },
  });

  // Update guide progress
  const updateGuideMutation = useMutation({
    mutationFn: async ({ step, completed }: { step: number; completed: boolean }) => {
      const res = await apiRequest("POST", "/api/kb/guide/knowledge_base", { currentStep: step, completed });
      return res.json();
    },
  });

  // ─── EFFECTS ────────────────────────────────────────────────────────────────

  // Show guide on first visit
  useEffect(() => {
    if (guideProgress && !guideProgress.completed) {
      setShowGuide(true);
    }
  }, [guideProgress]);

  // ─── HANDLERS ──────────────────────────────────────────────────────────────

  const handleCreateFolder = () => {
    if (!newFolderName.trim()) {
      toast({ title: "Name required", description: "Please enter a folder name.", variant: "destructive" });
      return;
    }
    createFolderMutation.mutate({ name: newFolderName.trim(), description: newFolderDesc.trim() || undefined });
  };

  const handleShareFolder = (folder: Folder) => {
    setSelectedFolder(folder);
    if (folder.share_code) {
      setShareLink(`${window.location.origin}/share/${folder.share_code}`);
      setShareCode(folder.share_code);
    } else {
      shareMutation.mutate({ folderId: folder.id, permission: sharePermission });
    }
    setShowShareDialog(true);
  };

  const handleRemoveShare = () => {
    if (selectedFolder) {
      removeShareMutation.mutate(selectedFolder.id);
      setShareLink("");
      setShareCode("");
    }
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(shareLink);
    toast({ title: "Copied!", description: "Share link copied to clipboard." });
  };

  const handleDownloadOriginal = async (file: KBFile) => {
    if (!user?.id) return;
    try {
      const saved = await getOfflineBlob(user.id, "kb-file-" + file.id);
      const url = saved ? URL.createObjectURL(saved.blob) : file.full_text_url;
      if (!url) { toast({ title: "Original file is not available offline", description: "Reconnect to download this file first." }); return; }
      const a = document.createElement("a"); a.href = url; a.download = file.name || "lenory-file"; a.click();
      if (saved) setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (error) { toast({ title: "Download failed", description: "The saved file could not be opened.", variant: "destructive" }); }
  };

  const handleShareWhatsApp = () => {
    const text = `📚 Check out my study folder on LENORY!\n\n${shareLink}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank");
  };

  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [batchUploading, setBatchUploading] = useState(false);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (selected.length === 0) return;

    if (selected.length > uploadBatchLimit) {
      toast({
        title: "Upload limit reached",
        description: `Your plan allows ${uploadBatchLimit} file${uploadBatchLimit === 1 ? "" : "s"} at a time. Selected ${selected.length}. Upgrade to upload more at once.`,
        variant: "destructive",
      });
      return;
    }

    if (selected.length === 1) {
      setUploadingFile(selected[0]);
      setShowFileUpload(true);
      setUploadSource("computer");
      return;
    }

    // Multiple files: upload each directly, no need for the single-file preview dialog
    setPendingFiles(selected);
    uploadBatch(selected);
  };

  const uploadBatch = async (uploadFiles: File[]) => {
    if (!selectedFolder) return;
    setBatchUploading(true);
    let succeeded = 0;
    for (const file of uploadFiles) {
      try {
        await uploadFileMutation.mutateAsync({ folderId: selectedFolder.id, file, silent: true });
        succeeded++;
      } catch (e) {
        // individual failure toast already handled by mutation's onError
      }
    }
    setBatchUploading(false);
    setPendingFiles([]);
    if (succeeded > 0) {
      toast({ title: `${succeeded} file${succeeded === 1 ? "" : "s"} uploaded!`, description: "Your files have been added to the folder." });
    }
  };

  const handleUploadSubmit = () => {
    if (!selectedFolder) {
      toast({ title: "No folder selected", description: "Please select a folder first.", variant: "destructive" });
      return;
    }

    if (uploadSource === "computer" && uploadingFile) {
      uploadFileMutation.mutate({ folderId: selectedFolder.id, file: uploadingFile });
    } else if (uploadSource === "url" && urlInput.trim()) {
      addUrlMutation.mutate({ folderId: selectedFolder.id, url: urlInput.trim(), name: urlInput.trim().substring(0, 50) });
    } else if (uploadSource === "text" && textName.trim() && textContent.trim()) {
      createTextMutation.mutate({ folderId: selectedFolder.id, name: textName.trim(), content: textContent.trim() });
    } else {
      toast({ title: "Missing information", description: "Please fill in all required fields.", variant: "destructive" });
    }
  };

  const handleGuideNext = () => {
    if (guideStep < GUIDE_STEPS.length - 1) {
      setGuideStep(guideStep + 1);
    } else {
      setShowGuide(false);
      updateGuideMutation.mutate({ step: guideStep, completed: true });
    }
  };

  const handleGuideSkip = () => {
    setShowGuide(false);
    updateGuideMutation.mutate({ step: 0, completed: true });
  };

  const formatStorage = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  };

  const getFileIcon = (fileType: string) => {
    if (fileType.includes("image")) return <Image className="h-4 w-4" />;
    if (fileType.includes("pdf")) return <FileText className="h-4 w-4" />;
    if (fileType.includes("text") || fileType.includes("plain")) return <FileText className="h-4 w-4" />;
    if (fileType.includes("json")) return <FileJson className="h-4 w-4" />;
    if (fileType.includes("html") || fileType.includes("css") || fileType.includes("javascript")) return <FileCode className="h-4 w-4" />;
    if (fileType.includes("audio")) return <Music className="h-4 w-4" />;
    if (fileType.includes("video")) return <Video className="h-4 w-4" />;
    if (fileType.includes("zip") || fileType.includes("rar")) return <Archive className="h-4 w-4" />;
    if (fileType === "url") return <Link2 className="h-4 w-4" />;
    if (fileType === "text") return <FileText className="h-4 w-4" />;
    return <File className="h-4 w-4" />;
  };

  const getSourceLabel = (sourceType: string) => {
    const labels: Record<string, string> = {
      upload: "Uploaded",
      url: "From URL",
      google_drive: "Google Drive",
      google_docs: "Google Docs",
      github: "GitHub",
      text: "Created",
    };
    return labels[sourceType] || sourceType;
  };

  // ─── RENDER ──────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-border/50 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="max-w-7xl mx-auto px-4 pt-2 flex justify-end"><Button variant="outline" size="sm" asChild><Link href="/offline-library"><FolderOpen className="w-4 h-4 mr-2"/> Offline files</Link></Button></div>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setLocation("/dashboard")}
                className="hover-elevate"
              >
                <ChevronLeft className="h-5 w-5" />
              </Button>
              <div className="flex items-center gap-2">
                <BookOpen className="h-6 w-6 text-primary" />
                <h1 className="text-xl font-bold">Knowledge Base</h1>
                <Badge variant="outline" className="text-xs">v2</Badge>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (folders.length > 0) {
                    setSelectedFolder(folders[0]);
                  } else {
                    setShowCreateFolder(true);
                  }
                }}
                className="gap-2 hover-elevate"
              >
                <FolderOpen className="h-4 w-4" />
                Open Folder
              </Button>
              <Button
                size="sm"
                onClick={() => setShowCreateFolder(true)}
                className="gap-2 hover-elevate hidden sm:inline-flex"
                data-testid="button-create-folder"
              >
                <Plus className="h-4 w-4" />
                New Folder
              </Button>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {/* Storage Summary */}
        <div className="mb-6">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-4">
              <div>
                <p className="text-sm text-muted-foreground">Total Storage Used</p>
                <p className="text-xl font-semibold">
                  {formatStorage(folders.reduce((acc: number, f: Folder) => acc + (f.storage_used || 0), 0))}
                </p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Total Folders</p>
                <p className="text-xl font-semibold">{folders.length}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowGuide(true)}
                className="gap-2 hover-elevate"
              >
                <GraduationCap className="h-4 w-4" />
                Guide
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => refetchFolders()}
                className="hover-elevate"
              >
                <RotateCw className="h-4 w-4" />
              </Button>
              <Button
                size="sm"
                onClick={() => setShowCreateFolder(true)}
                className="gap-2 hover-elevate inline-flex sm:hidden"
                data-testid="button-create-folder-mobile"
              >
                <Plus className="h-4 w-4" />
                New Folder
              </Button>
            </div>
          </div>
        </div>

        {/* Folder Grid */}
        {foldersLoading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : folders.length === 0 ? (
          <div className="text-center py-20">
            <FolderOpen className="h-16 w-16 mx-auto text-muted-foreground/50 mb-4" />
            <h3 className="text-xl font-semibold mb-2">No folders yet</h3>
            <p className="text-muted-foreground mb-6">Create your first folder to start organizing your study materials.</p>
            <Button onClick={() => setShowCreateFolder(true)} className="gap-2 hover-elevate">
              <Plus className="h-4 w-4" />
              Create Folder
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {folders.map((folder: Folder) => {
              const storagePercent = Math.min(100, ((folder.storage_used || 0) / (folder.storage_limit || 1)) * 100);
              const creditBalance = (folder.credits_allocated || 0) - (folder.credits_used || 0);
              const isLowCredits = creditBalance < 3 && creditBalance > 0;
              const isOutOfCredits = creditBalance <= 0;

              return (
                <Card
                  key={folder.id}
                  className={`hover-elevate cursor-pointer transition-all border-2 ${
                    selectedFolder?.id === folder.id ? "border-primary/50 shadow-primary/20" : "border-border/50"
                  }`}
                  onClick={() => setSelectedFolder(folder)}
                  data-testid={`folder-${folder.id}`}
                >
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <FolderOpen className="h-5 w-5 text-primary flex-shrink-0" />
                          <CardTitle className="text-base truncate">{folder.name}</CardTitle>
                        </div>
                        {folder.description && (
                          <p className="text-sm text-muted-foreground truncate mt-1">{folder.description}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        {folder.share_code && (
                          <Badge variant="secondary" className="text-[10px] gap-1">
                            <Globe className="h-3 w-3" /> Shared
                          </Badge>
                        )}
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8"
                          onClick={(e) => {
                            e.stopPropagation();
                            getFolderCredits(folder.id);
                          }}
                          data-testid={`folder-credits-${folder.id}`}
                        >
                          <Coins className={`h-4 w-4 ${isOutOfCredits ? "text-red-500" : isLowCredits ? "text-yellow-500" : "text-green-500"}`} />
                        </Button>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-sm">
                        <span className="text-muted-foreground">
                          {formatStorage(folder.storage_used || 0)} / {formatStorage(folder.storage_limit || 0)}
                        </span>
                        <span className="text-muted-foreground">
                          {creditBalance} credits left
                        </span>
                      </div>
                      <Progress value={storagePercent} className="h-1.5" />
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>Created {formatDistanceToNow(new Date(folder.created_at), { addSuffix: true })}</span>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs gap-1"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleShareFolder(folder);
                            }}
                            data-testid={`folder-share-${folder.id}`}
                          >
                            <Share2 className="h-3 w-3" />
                            Share
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (confirm(`Delete "${folder.name}" and all its files?`)) {
                                deleteFolderMutation.mutate(folder.id);
                              }
                            }}
                            data-testid={`folder-delete-${folder.id}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        {/* Selected Folder - Files View */}
        {selectedFolder && (
          <div className="mt-8">
            <div className="relative mb-4">
              <div className="sticky top-0 z-10 flex items-center gap-3 mb-3 bg-background/95 backdrop-blur-sm py-1">
                <h2 className="text-xl font-semibold">{selectedFolder.name}</h2>
                <Badge variant="secondary">{files.length} files</Badge>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={handleFileUpload}
                  accept="image/*,.pdf,.txt,.doc,.docx,.csv,.json,.html,.css,.js,.ts,.py,.java,.c,.cpp"
                  data-testid="file-upload-input"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  className="gap-2 hover-elevate snap-start flex-shrink-0"
                  data-testid="button-upload-file"
                  disabled={batchUploading}
                >
                  {batchUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                  Upload {!isPremium && <span className="text-xs text-muted-foreground">(max {uploadBatchLimit})</span>}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setShowFileUpload(true);
                    setUploadSource("url");
                  }}
                  className="gap-2 hover-elevate snap-start flex-shrink-0"
                >
                  <Link2 className="h-4 w-4" />
                  Add URL
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setShowFileUpload(true);
                    setUploadSource("text");
                  }}
                  className="gap-2 hover-elevate snap-start flex-shrink-0"
                >
                  <FileText className="h-4 w-4" />
                  Create Note
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setActiveIntegration("google-drive")}
                  className="gap-2 hover-elevate snap-start flex-shrink-0"
                  data-testid="button-import-google-drive"
                >
                  <Cloud className="h-4 w-4" />
                  Google Drive
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setActiveIntegration("google-docs")}
                  className="gap-2 hover-elevate snap-start flex-shrink-0"
                  data-testid="button-import-google-docs"
                >
                  <FileText className="h-4 w-4" />
                  Google Docs
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (!isPremium) {
                      toast({ title: "Premium feature", description: "GitHub import is available on Pro/Premium plans." });
                      return;
                    }
                    setActiveIntegration("github");
                  }}
                  className="gap-2 hover-elevate snap-start flex-shrink-0"
                  data-testid="button-import-github"
                >
                  <GitBranch className="h-4 w-4" />
                  GitHub {!isPremium && <Badge variant="secondary" className="ml-1 text-[10px]">Premium</Badge>}
                </Button>
              </div>
            </div>

            {filesLoading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
              </div>
            ) : files.length === 0 ? (
              <Card className="p-8 text-center text-muted-foreground">
                <FileText className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>No files in this folder yet.</p>
                <p className="text-sm mt-1">Upload files, add URLs, or create notes to get started.</p>
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {files.map((file: KBFile) => (
                  <Card
                    key={file.id}
                    className="hover-elevate cursor-pointer"
                    onClick={() => setViewingFile(file)}
                    data-testid={`file-card-${file.id}`}
                  >
                    <CardContent className="p-4">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="p-2 bg-primary/10 rounded-lg flex-shrink-0">
                            {getFileIcon(file.file_type)}
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium text-sm truncate">{file.name}</p>
                            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                              <span>{getSourceLabel(file.source_type)}</span>
                              <span>•</span>
                              <span>{formatDistanceToNow(new Date(file.created_at), { addSuffix: true })}</span>
                              {file.file_size > 0 && (
                                <>
                                  <span>•</span>
                                  <span>{formatStorage(file.file_size)}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={(e) => { e.stopPropagation(); void handleDownloadOriginal(file); }} title="Download original file">
                          <Download className="h-4 w-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-destructive hover:text-destructive"
                          onClick={(e) => { e.stopPropagation(); deleteFileMutation.mutate(file.id); }}
                          data-testid={`file-delete-${file.id}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                      {file.extracted_text && (
                        <p className="text-xs text-muted-foreground mt-2 line-clamp-2">
                          {file.extracted_text.substring(0, 150)}...
                        </p>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}

            {/* AI Actions */}
            <div className="mt-6">
              <h3 className="text-sm font-medium text-muted-foreground mb-3">AI Actions</h3>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={openFolderChat}
                  className="gap-2 hover-elevate"
                  data-testid="button-chat-practice"
                >
                  <MessageCircle className="h-4 w-4" />
                  Ask Lenory
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const count = prompt("How many quiz questions? (5-15)", "5");
                    if (count) generateQuizMutation.mutate({ folderId: selectedFolder.id, questionCount: parseInt(count) || 5 });
                  }}
                  disabled={generateQuizMutation.isPending}
                  className="gap-2 hover-elevate"
                >
                  <Brain className="h-4 w-4" />
                  Generate Quiz
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const count = prompt("How many flashcards? (5-30)", "10");
                    if (count) generateFlashcardsMutation.mutate({ folderId: selectedFolder.id, count: parseInt(count) || 10 });
                  }}
                  disabled={generateFlashcardsMutation.isPending}
                  className="gap-2 hover-elevate"
                >
                  <Layers className="h-4 w-4" />
                  Flashcards
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => generateSummaryMutation.mutate(selectedFolder.id)}
                  disabled={generateSummaryMutation.isPending}
                  className="gap-2 hover-elevate"
                >
                  <Zap className="h-4 w-4" />
                  Generate Summary
                </Button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* ─── CREATE FOLDER DIALOG ────────────────────────────────────────────── */}
      <Dialog open={showCreateFolder} onOpenChange={setShowCreateFolder}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FolderOpen className="h-5 w-5 text-primary" />
              Create New Folder
            </DialogTitle>
            <DialogDescription>
              Organize your study materials by subject, course, or exam.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium">Folder Name *</label>
              <Input
                placeholder="e.g., Mathematics 101"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                className="mt-1"
                data-testid="input-folder-name"
              />
            </div>
            <div>
              <label className="text-sm font-medium">Description (optional)</label>
              <Textarea
                placeholder="What's this folder for?"
                value={newFolderDesc}
                onChange={(e) => setNewFolderDesc(e.target.value)}
                className="mt-1 resize-none"
                rows={2}
              />
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Badge variant="secondary">10 free credits</Badge>
              <span>included with each new folder</span>
            </div>
            <div className="flex gap-2">
              <Button
                onClick={handleCreateFolder}
                disabled={createFolderMutation.isPending || !newFolderName.trim()}
                className="flex-1 hover-elevate"
                data-testid="button-create-folder-submit"
              >
                {createFolderMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Creating...
                  </>
                ) : (
                  "Create Folder"
                )}
              </Button>
              <Button variant="outline" onClick={() => setShowCreateFolder(false)}>
                Cancel
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ─── SHARE DIALOG ────────────────────────────────────────────────────── */}
      <Dialog open={showShareDialog} onOpenChange={(open) => {
        if (!open) setShowShareDialog(false);
      }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Share2 className="h-5 w-5 text-primary" />
              Share Folder
            </DialogTitle>
            <DialogDescription>
              Share this folder with classmates and study groups.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {!shareCode ? (
              <>
                <div>
                  <label className="text-sm font-medium">Permission Level</label>
                  <select
                    className="w-full mt-1 p-2 rounded-md border border-input bg-background"
                    value={sharePermission}
                    onChange={(e) => setSharePermission(e.target.value)}
                  >
                    <option value="view">View Only</option>
                    <option value="comment">View & Comment</option>
                    <option value="ai">View & AI Access</option>
                  </select>
                </div>
                <Button
                  onClick={() => shareMutation.mutate({ folderId: selectedFolder?.id || "", permission: sharePermission })}
                  disabled={shareMutation.isPending}
                  className="w-full gap-2 hover-elevate"
                >
                  {shareMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Link2 className="h-4 w-4" />
                  )}
                  Generate Share Link
                </Button>
              </>
            ) : (
              <>
                <div className="p-3 bg-muted/50 rounded-lg">
                  <p className="text-xs text-muted-foreground mb-1">Share Link</p>
                  <div className="flex items-center gap-2">
                    <Input value={shareLink} readOnly className="text-xs" />
                    <Button size="icon" variant="outline" onClick={handleCopyLink} data-testid="button-copy-share-link">
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={handleShareWhatsApp} className="gap-2">
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
                    </svg>
                    WhatsApp
                  </Button>
                  <Button variant="outline" size="sm" onClick={handleCopyLink} className="gap-2">
                    <Copy className="h-4 w-4" />
                    Copy Link
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={handleRemoveShare}
                    disabled={removeShareMutation.isPending}
                    className="gap-2"
                  >
                    <Trash2 className="h-4 w-4" />
                    Remove Link
                  </Button>
                </div>
                {selectedFolder?.share_expires_at && (
                  <p className="text-xs text-muted-foreground">
                    Expires: {format(new Date(selectedFolder.share_expires_at), "PPP")}
                  </p>
                )}
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* ─── FILE UPLOAD DIALOG ────────────────────────────────────────────── */}
      <Dialog open={showFileUpload} onOpenChange={setShowFileUpload}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Upload className="h-5 w-5 text-primary" />
              Add Files to {selectedFolder?.name}
            </DialogTitle>
            <DialogDescription>
              Upload from your computer, add a URL, or create a text note.
            </DialogDescription>
          </DialogHeader>
          <Tabs value={uploadSource} onValueChange={(v) => setUploadSource(v as any)}>
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="computer">Upload</TabsTrigger>
              <TabsTrigger value="url">URL</TabsTrigger>
              <TabsTrigger value="text">Text</TabsTrigger>
            </TabsList>

            <TabsContent value="computer" className="space-y-4">
              {uploadingFile ? (
                <div className="p-4 border rounded-lg">
                  <p className="font-medium">{uploadingFile.name}</p>
                  <p className="text-sm text-muted-foreground">{formatStorage(uploadingFile.size)}</p>
                </div>
              ) : (
                <div
                  className="border-2 border-dashed rounded-lg p-8 text-center cursor-pointer hover:bg-muted/30 transition"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                  <p className="text-sm text-muted-foreground">Click to select a file</p>
                  <p className="text-xs text-muted-foreground">Supports images, PDFs, documents, and more</p>
                </div>
              )}
              {uploadingFile && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => { setUploadingFile(null); if (fileInputRef.current) fileInputRef.current.value = ""; }}
                >
                  Change File
                </Button>
              )}
            </TabsContent>

            <TabsContent value="url" className="space-y-4">
              <div>
                <label className="text-sm font-medium">URL *</label>
                <Input
                  placeholder="https://example.com/article"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  className="mt-1"
                />
              </div>
              <p className="text-xs text-muted-foreground">
                LENORY will extract and save the content from this URL.
              </p>
            </TabsContent>

            <TabsContent value="text" className="space-y-4">
              <div>
                <label className="text-sm font-medium">Note Name *</label>
                <Input
                  placeholder="My Study Notes"
                  value={textName}
                  onChange={(e) => setTextName(e.target.value)}
                  className="mt-1"
                />
              </div>
              <div>
                <label className="text-sm font-medium">Content *</label>
                <Textarea
                  placeholder="Write your notes here..."
                  value={textContent}
                  onChange={(e) => setTextContent(e.target.value)}
                  className="mt-1 resize-none"
                  rows={5}
                />
              </div>
            </TabsContent>
          </Tabs>

          <div className="flex gap-2">
            <Button
              onClick={handleUploadSubmit}
              disabled={
                (uploadSource === "computer" && !uploadingFile) ||
                (uploadSource === "url" && !urlInput.trim()) ||
                (uploadSource === "text" && (!textName.trim() || !textContent.trim())) ||
                uploadFileMutation.isPending ||
                addUrlMutation.isPending ||
                createTextMutation.isPending
              }
              className="flex-1 hover-elevate"
              data-testid="button-upload-submit"
            >
              {uploadFileMutation.isPending || addUrlMutation.isPending || createTextMutation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Adding...
                </>
              ) : (
                "Add to Folder"
              )}
            </Button>
            <Button variant="outline" onClick={() => {
              setShowFileUpload(false);
              setUploadingFile(null);
              setUrlInput("");
              setTextName("");
              setTextContent("");
            }}>
              Cancel
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ─── FOLDER CREDITS DIALOG ───────────────────────────────────────────── */}
      <Dialog open={showFolderCredits} onOpenChange={setShowFolderCredits}>
        <DialogContent className="max-w-lg max-h-[80vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Coins className="h-5 w-5 text-primary" />
              Folder Credits: {selectedFolderForCredits?.name}
            </DialogTitle>
          </DialogHeader>
          <ScrollArea className="flex-1 pr-4">
            {folderCredits && (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-3">
                  <Card>
                    <CardContent className="p-3 text-center">
                      <p className="text-2xl font-bold text-green-500">{folderCredits.balance}</p>
                      <p className="text-xs text-muted-foreground">Available</p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="p-3 text-center">
                      <p className="text-2xl font-bold text-blue-500">{folderCredits.allocated}</p>
                      <p className="text-xs text-muted-foreground">Allocated</p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="p-3 text-center">
                      <p className="text-2xl font-bold text-yellow-500">{folderCredits.used}</p>
                      <p className="text-xs text-muted-foreground">Used</p>
                    </CardContent>
                  </Card>
                </div>

                <div className="space-y-2">
                  <p className="text-sm font-medium">Top Up Credits</p>
                  <div className="flex items-center gap-2">
                    {[5, 10, 20, 50].map((amount) => (
                      <Button
                        key={amount}
                        variant={topupAmount === amount ? "default" : "outline"}
                        size="sm"
                        onClick={() => setTopupAmount(amount)}
                        className="flex-1"
                      >
                        +{amount}
                      </Button>
                    ))}
                  </div>
                  <Button
                    onClick={() => {
                      setIsTopupLoading(true);
                      topUpCreditsMutation.mutate({ folderId: selectedFolderForCredits?.id || "", amount: topupAmount });
                    }}
                    disabled={isTopupLoading || topUpCreditsMutation.isPending}
                    className="w-full hover-elevate"
                  >
                    {isTopupLoading || topUpCreditsMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      `Top Up ${topupAmount} Credits`
                    )}
                  </Button>
                </div>

                <div>
                  <p className="text-sm font-medium mb-2">Transaction History</p>
                  <div className="space-y-2 max-h-[200px] overflow-y-auto">
                    {creditTransactions.length === 0 ? (
                      <p className="text-sm text-muted-foreground text-center">No transactions yet</p>
                    ) : (
                      creditTransactions.slice(0, 20).map((tx: any) => (
                        <div key={tx.id} className="flex items-center justify-between p-2 bg-muted/30 rounded-lg">
                          <div>
                            <p className="text-sm font-medium">
                              {tx.type === 'allocated' && '✨ Allocated'}
                              {tx.type === 'used' && '📤 Used'}
                              {tx.type === 'topup' && '💰 Top Up'}
                              {tx.type === 'refund' && '↩️ Refund'}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {formatDistanceToNow(new Date(tx.created_at), { addSuffix: true })}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className={`font-bold ${tx.amount > 0 ? 'text-green-500' : 'text-red-500'}`}>
                              {tx.amount > 0 ? '+' : ''}{tx.amount}
                            </p>
                            <p className="text-xs text-muted-foreground">Balance: {tx.balance_after}</p>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </ScrollArea>
        </DialogContent>
      </Dialog>

      {/* ─── GUIDE DIALOG ───────────────────────────────────────────────────── */}
      <Dialog open={showGuide} onOpenChange={setShowGuide}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-center text-2xl font-bold">
              {GUIDE_STEPS[guideStep].title}
            </DialogTitle>
          </DialogHeader>
          <div className="py-6 text-center">
            <div className="text-6xl mb-4">
              {guideStep === 0 && "📚"}
              {guideStep === 1 && "📁"}
              {guideStep === 2 && "📤"}
              {guideStep === 3 && "🤖"}
              {guideStep === 4 && "🔗"}
              {guideStep === 5 && "💰"}
              {guideStep === 6 && "🎉"}
            </div>
            <p className="text-muted-foreground">{GUIDE_STEPS[guideStep].description}</p>
            <div className="flex justify-center gap-1 mt-4">
              {GUIDE_STEPS.map((_, i) => (
                <div
                  key={i}
                  className={`h-2 w-2 rounded-full transition ${i === guideStep ? "bg-primary" : "bg-muted"}`}
                />
              ))}
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={handleGuideSkip} className="flex-1">
              Skip
            </Button>
            <Button onClick={handleGuideNext} className="flex-1 hover-elevate">
              {guideStep === GUIDE_STEPS.length - 1 ? "Get Started" : "Next"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* File Content Viewer */}
      <Dialog open={!!viewingFile} onOpenChange={(open) => !open && setViewingFile(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <div className="flex items-center justify-between gap-2">
              <DialogTitle className="pr-8">{viewingFile?.name}</DialogTitle>
              {viewingFile?.file_type === "text" && !editingFile && <Button size="sm" variant="outline" onClick={() => { setEditFileName(viewingFile.name); setEditFileContent(viewingFile.extracted_text || ""); setEditingFile(true); }}>Edit</Button>}
            </div>
            <DialogDescription>
              {viewingFile && getSourceLabel(viewingFile.source_type)} • {viewingFile && formatDistanceToNow(new Date(viewingFile.created_at), { addSuffix: true })}
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto">
            {editingFile && viewingFile ? (
              <div className="space-y-3">
                <Input value={editFileName} onChange={(e) => setEditFileName(e.target.value)} placeholder="File name" />
                <Textarea value={editFileContent} onChange={(e) => setEditFileContent(e.target.value)} rows={14} />
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => setEditingFile(false)}>Cancel</Button>
                  <Button onClick={() => updateTextFileMutation.mutate({ file: viewingFile, name: editFileName, content: editFileContent })} disabled={updateTextFileMutation.isPending || !editFileName.trim()}>Save changes</Button>
                </div>
              </div>
            ) : viewingFile?.file_type === "quiz" ? (
              <div className="space-y-4">
                {(() => {
                  try {
                    const questions = JSON.parse(viewingFile.extracted_text || "[]");
                    return questions.map((q: any, i: number) => (
                      <Card key={i}>
                        <CardContent className="p-4 space-y-2">
                          <p className="font-medium text-sm">{i + 1}. {q.question}</p>
                          <div className="space-y-1">
                            {q.options?.map((opt: string, j: number) => (
                              <div key={j} className={`text-sm px-3 py-1.5 rounded-md ${opt === q.correctAnswer ? "bg-green-500/10 text-green-600 dark:text-green-400 font-medium" : "bg-muted/50"}`}>
                                {opt}
                              </div>
                            ))}
                          </div>
                          {q.explanation && <p className="text-xs text-muted-foreground pt-1">{q.explanation}</p>}
                        </CardContent>
                      </Card>
                    ));
                  } catch {
                    return <p className="text-sm text-muted-foreground">Couldn't parse this quiz.</p>;
                  }
                })()}
              </div>
            ) : viewingFile?.file_type === "flashcards" ? (
              <div className="grid grid-cols-1 gap-3">
                {(() => {
                  try {
                    const cards = JSON.parse(viewingFile.extracted_text || "[]");
                    return cards.map((c: any, i: number) => (
                      <Card key={i}>
                        <CardContent className="p-4 space-y-2">
                          <p className="font-medium text-sm">{c.front}</p>
                          <p className="text-sm text-muted-foreground border-t pt-2">{c.back}</p>
                        </CardContent>
                      </Card>
                    ));
                  } catch {
                    return <p className="text-sm text-muted-foreground">Couldn't parse these flashcards.</p>;
                  }
                })()}
              </div>
            ) : (
              <p className="text-sm whitespace-pre-wrap">{viewingFile?.extracted_text || "No preview available for this file type."}</p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Google Drive Browser */}
      {activeIntegration === "google-drive" && selectedFolder && (
        <div className="fixed inset-0 z-50 bg-background/95 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-hidden">
            <GoogleDriveBrowser
              folderId="root"
              onSelect={(file) => {
                if (!file.isFolder) importDriveFileMutation.mutate(file);
              }}
              onClose={() => setActiveIntegration(null)}
            />
          </div>
        </div>
      )}

      {/* Google Docs Browser */}
      {activeIntegration === "google-docs" && selectedFolder && (
        <div className="fixed inset-0 z-50 bg-background/95 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-hidden">
            <GoogleDocsBrowser
              folderId="root"
              onSelect={(file) => importGoogleDocMutation.mutate(file)}
              onClose={() => setActiveIntegration(null)}
            />
          </div>
        </div>
      )}

      {/* GitHub Browser (Premium only) */}
      {activeIntegration === "github" && selectedFolder && isPremium && (
        <div className="fixed inset-0 z-50 bg-background/95 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-hidden">
            <GitHubRepoBrowser
              kbFolderId={selectedFolder.id}
              onSelect={(repo, branch, path) => {
                if (path) importGitHubFileMutation.mutate({ repoName: repo.name, branch, path });
              }}
              onClose={() => setActiveIntegration(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
