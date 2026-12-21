import { useState, useRef, useEffect, useCallback, type UIEvent } from "react";
import { useAuth } from "@/hooks/useAuth";
import BrowserWorkspace from "@/components/BrowserWorkspace";
import { saveScreenshotFromBase64 } from "@/lib/actionsScreenshotStore";
import { resolveOutgoingMessage } from "@/lib/chatSend";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Send,
  MessageSquare,
  Plus,
  Trash2,
  Menu,
  ChevronLeft,
  Loader2,
  User as UserIcon,
  Volume2,
  VolumeX,
  Settings,
  ChevronDown,
  Search,
  ExternalLink,
  Sparkles,
  BookOpen,
  Brain,
  Image,
  Code,
  Mic,
  MicOff,
  Camera,
  FileText,
  Film,
  Lock,
  X,
  Copy,
  Check,
  CheckSquare,
  Square,
  AlertTriangle,
  Zap,
  Phone,
  PhoneOff,
  Radio,
  Globe,
  ArrowLeft,
  Gauge,
  Lightbulb,
  PenLine,
  MoreVertical,
  Pin,
  PinOff,
  Pencil,
  Maximize2,
  Download,  FolderOpen, Code2, FileStack } from "lucide-react";
import { FolderOpen, CheckCircle2, Layers, ChevronRight } from "lucide-react";
import { Link, useLocation, useSearch } from "wouter";
import { navigate as navigateInApp } from "wouter/use-browser-location";
import { useToast } from "@/hooks/use-toast";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useAiStatus, fmtCountdown } from "@/hooks/useAiStatus";
import { apiRequest, queryClient, getAuthHeaders } from "@/lib/queryClient";
import ToolsMiniPage from "@/components/ToolsMiniPage";
import { ResponseRenderer } from "@/components/chat/ResponseRenderer";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useVoice, getVapiVoiceForCall } from "@/lib/useVoice";
import { useVoiceCall } from "@/contexts/VoiceCallContext";
import type { ChatMessage, ChatSession, ChatMessageWithAttachments } from "@shared/schema";

// ─── Models ──────────────────────────────────────────────────────────────────
const AI_MODELS = [
  { id: "lenory-ultra", label: "LENORY Ultra", description: "Most capable" },
  { id: "lenory-fast", label: "LENORY Fast", description: "Quick responses" },
  { id: "lenory-vision", label: "LENORY Vision", description: "Images & files" },
];

// ─── Typing animation ──────────────────────────────────────────────────────────
const ACTION_LABELS: Record<string, { label: string; icon: any }> = {
  understanding: { label: "Understanding your request...", icon: Brain },
  thinking: { label: "LENORY is thinking...", icon: Brain },
  planning: { label: "Planning the task...", icon: Brain },
  searching: { label: "Searching the web", icon: Search },
  reading_files: { label: "Reading your notes...", icon: Brain },
  reading_file: { label: "Reading your file...", icon: Brain },
  using_feature: { label: "Using a LENORY feature...", icon: Brain },
  generating_file: { label: "Creating file", icon: PenLine },
  reading_sources: { label: "Reading source", icon: Search },
  running_code: { label: "Running code", icon: Brain },
  cancelled: { label: "Stopped", icon: Brain },
  validating: { label: "Validating the result...", icon: Brain },
  saving: { label: "Saving to your account", icon: Brain },
  saving_memory: { label: "Saving to memory", icon: Brain },
  remembering: { label: "Remembering", icon: Brain },
  searching_memory: { label: "Searching memory", icon: Search },
  searching_documents: { label: "Searching documents", icon: Search },
  editing_file: { label: "Editing file", icon: PenLine },
  generating_image: { label: "Generating image", icon: Sparkles },
  generating_video: { label: "Generating video", icon: Sparkles },
  preparing_files: { label: "Preparing your files...", icon: Brain },
  reading_upload: { label: "Reading your upload...", icon: Brain },
  writing: { label: "Writing response...", icon: PenLine },
  verifying: { label: "Double-checking the answer...", icon: Brain },
  completed: { label: "Done", icon: Brain },
  failed: { label: "Something went wrong...", icon: Brain },
};


function DeleteConfirmCard({ c }: { c: { token: string; kind: string; name: string; warning: string } }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [msg, setMsg] = useState("");
  const act = async (confirm: boolean) => {
    setState("busy");
    try {
      const r = await apiRequest("POST", "/api/assistant/confirm-delete", { token: c.token, confirm });
      const d = await r.json().catch(() => ({}));
      setMsg(d.message || (r.ok ? "Done" : "Failed")); setState(r.ok ? "done" : "error");
    } catch { setMsg("Could not reach the server."); setState("error"); }
  };
  return (
    <div className="mt-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 max-w-sm" data-testid="delete-confirm-card">
      <div className="text-sm font-semibold">Delete {c.name}?</div>
      <div className="text-xs text-muted-foreground mt-1">{c.warning}</div>
      {state === "done" || state === "error" ? (
        <div className={`text-sm mt-2 ${state === "error" ? "text-destructive" : ""}`}>{msg}</div>
      ) : (
        <div className="flex gap-2 mt-3">
          <button disabled={state === "busy"} onClick={() => act(true)} className="px-3 py-1.5 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium disabled:opacity-60" data-testid="delete-confirm">{state === "busy" ? "Working..." : "Delete"}</button>
          <button disabled={state === "busy"} onClick={() => act(false)} className="px-3 py-1.5 rounded-lg border text-sm disabled:opacity-60" data-testid="delete-cancel">Cancel</button>
        </div>
      )}
    </div>
  );
}

function ElapsedTimer({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const sec = Math.max(0, Math.floor((now - since) / 1000));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), r = sec % 60;
  return <span className="font-mono tabular-nums text-xs text-muted-foreground ml-2">{h > 0 ? `${h}h ` : ""}{m > 0 || h > 0 ? `${m}m ` : ""}{r}s</span>;
}

function TypingIndicator({ action, steps, startedAt }: { action?: string | null; steps?: { status: string; detail?: string }[]; startedAt?: number | null }) {
  const list = (steps && steps.length ? steps : [{ status: action || "writing" }]).slice(-5);
  return (
    <div className="py-2 px-1 space-y-1.5" data-testid="chat-action-indicator" aria-live="polite">
      {list.map((st, i) => {
        const info = ACTION_LABELS[st.status] || ACTION_LABELS.writing;
        const Icon = info.icon;
        const active = i === list.length - 1;
        const terminal = st.status === "completed" || st.status === "failed" || st.status === "cancelled";
        return (
          <div key={`${st.status}-${i}`} className={`flex items-center gap-2.5 text-sm ${active ? "text-foreground" : "text-muted-foreground"}`}>
            <div className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 ${active ? "bg-primary/15" : "bg-muted"}`}>
              {active && !terminal ? <Icon className="w-3.5 h-3.5 text-primary animate-pulse" /> : <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />}
            </div>
            <span className="min-w-0 truncate">
              <span className={active ? "font-medium" : ""}>{info.label}</span>
              {st.detail ? <span className="text-muted-foreground"> — {st.detail}</span> : null}
              {active && !terminal && startedAt ? <ElapsedTimer since={startedAt} /> : null}
              {active && !terminal ? <span className="ml-1 inline-flex gap-0.5 align-middle"><span className="w-1 h-1 rounded-full bg-primary/60 animate-bounce" style={{ animationDelay: "0ms" }} /><span className="w-1 h-1 rounded-full bg-primary/60 animate-bounce" style={{ animationDelay: "150ms" }} /><span className="w-1 h-1 rounded-full bg-primary/60 animate-bounce" style={{ animationDelay: "300ms" }} /></span> : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ─── Code block with copy / expand / download ─────────────────────────────────
function CodeBlock({ children, className }: { children: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const lang = className?.replace("language-", "") || "code";

  const copy = async () => {
    await navigator.clipboard.writeText(children);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const download = () => {
    const ext: Record<string, string> = { javascript: "js", typescript: "ts", python: "py", html: "html", css: "css", json: "json", bash: "sh", shell: "sh" };
    const extension = ext[lang] || lang || "txt";
    const blob = new Blob([children], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `code.${extension}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // No expand/fullscreen mode — code stays inline in a fixed, copyable box.
  // whitespace-pre-wrap + overflow-x-hidden together guarantee long lines
  // wrap instead of requiring horizontal scroll/swipe to read.
  return (
    <div className="relative group my-3 rounded-xl overflow-hidden border border-border/50">
      <div className="flex items-center justify-between px-4 py-2 bg-muted/80 border-b border-border/40">
        <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">{lang}</span>
        <div className="flex items-center gap-2">
          <button
            onClick={download}
            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
            data-testid="button-download-code"
            title="Download file"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={copy}
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
            data-testid="button-copy-code"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-green-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? "Copied!" : "Copy"}</span>
          </button>
        </div>
      </div>
      <pre className="p-4 text-sm bg-muted/30 font-mono leading-relaxed whitespace-pre-wrap break-words overflow-x-hidden">
        <code>{children}</code>
      </pre>
    </div>
  );
}

// ─── Markdown renderer ────────────────────────────────────────────────────────
function LenoryMarkdown({ content, onImageClick }: { content: string; onImageClick?: (url: string, title?: string) => void }) {
  if (!content) return null;
  return (
    <div className="prose prose-sm dark:prose-invert max-w-none overflow-x-hidden
      prose-p:my-2 prose-p:leading-relaxed
      prose-headings:my-3 prose-headings:font-semibold
      prose-ul:my-2 prose-ol:my-2 prose-li:my-1
      prose-blockquote:border-l-primary prose-blockquote:bg-primary/5 prose-blockquote:py-1 prose-blockquote:px-4 prose-blockquote:rounded-r-lg prose-blockquote:not-italic
      prose-strong:text-foreground prose-strong:font-semibold
      prose-em:text-muted-foreground
      prose-table:my-0
      prose-th:bg-muted/50 prose-th:px-3 prose-th:py-2
      prose-td:px-3 prose-td:py-2 prose-td:border-border
    ">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          code({ node, className, children, ...props }: any) {
            const isBlock = !!(props as any).inline === false || className?.includes("language-");
            const codeStr = String(children).replace(/\n$/, "");
            if (isBlock || className) {
              return <CodeBlock className={className}>{codeStr}</CodeBlock>;
            }
            return (
              <code className="bg-muted px-1.5 py-0.5 rounded text-sm font-mono text-primary" {...props}>
                {children}
              </code>
            );
          },
          // Tables can legitimately be wider than the screen (many columns of
          // data) — that's the ONE place horizontal scroll should exist. This
          // wraps just the <table> in its own scrollable box so swiping is
          // contained to that table, never the rest of the page.
          table({ children }) {
            return (
              <div className="overflow-x-auto my-3 -mx-1 px-1">
                <table>{children}</table>
              </div>
            );
          },
          img({ src, alt }) {
            if (!src) return null;
            return (
              <button
                type="button"
                onClick={() => onImageClick?.(String(src), String(alt || "Image"))}
                className="block max-w-full cursor-zoom-in rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                aria-label={`View ${alt || "image"} full screen`}
                data-testid="button-open-markdown-image"
              >
                <img src={src} alt={alt || "Image"} loading="lazy" className="max-w-full h-auto rounded-lg" />
              </button>
            );
          },
          a({ href, children }) {
            const isArtifact =
              !!href &&
              (href.includes("/api/assistant/artifacts/") ||
                href.startsWith("data:") ||
                /\.(pdf|docx?|pptx?|xlsx?|csv|zip|txt|md)(\?|$)/i.test(href));
            if (isArtifact) {
              return (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const handler = (window as any).__lenoryDownloadArtifact;
                    if (typeof handler === "function") {
                      handler({ url: href, name: String(children || "download") });
                    } else if (href?.startsWith("http")) {
                      window.open(href, "_blank", "noopener,noreferrer");
                    }
                  }}
                  className="text-primary underline underline-offset-2 hover:text-primary/80 inline-flex items-center gap-0.5 font-medium"
                >
                  {children}
                  <ExternalLink className="w-3 h-3 inline" />
                </button>
              );
            }
            if (!href || href === "#" || href.startsWith("#")) {
              return <span className="text-primary">{children}</span>;
            }
            if (href.startsWith("/") && !href.startsWith("//")) {
              return (
                <a
                  href={href}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey) return;
                    e.preventDefault();
                    navigateInApp(href);
                  }}
                  className="text-primary underline underline-offset-2 hover:text-primary/80 inline-flex items-center gap-0.5"
                >
                  {children}
                </a>
              );
            }
            return (
              <a href={href} target="_blank" rel="noopener noreferrer"
                className="text-primary underline underline-offset-2 hover:text-primary/80 inline-flex items-center gap-0.5">
                {children}
                <ExternalLink className="w-3 h-3 inline" />
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

// ─── Credit alert card ────────────────────────────────────────────────────────
function CreditAlert({ credits, onUpgrade, onDismiss }: { credits: number; onUpgrade: () => void; onDismiss: () => void }) {
  return (
    <div className="mx-auto max-w-2xl my-4">
      <div className="relative rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-950/30 via-amber-900/20 to-orange-950/30 p-5 backdrop-blur-sm">
        <button onClick={onDismiss} className="absolute top-3 right-3 text-muted-foreground hover:text-foreground" data-testid="button-dismiss-credit-alert">
          <X className="w-4 h-4" />
        </button>
        <div className="flex items-start gap-4">
          <div className="rounded-xl bg-amber-500/15 p-2.5 flex-shrink-0">
            <AlertTriangle className="w-5 h-5 text-amber-400" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="font-semibold text-amber-300 mb-1">Low Credit Balance</h3>
            <p className="text-sm text-muted-foreground mb-3">
              You have <span className="font-bold text-amber-400">{credits} credits</span> remaining. Upgrade to Pro or Premium for unlimited AI access and exclusive features.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={onUpgrade}
                className="bg-gradient-to-r from-amber-500 to-orange-500 text-white border-0 hover:opacity-90"
                data-testid="button-upgrade-credits"
              >
                <Zap className="w-3.5 h-3.5 mr-1.5" />
                Upgrade Plan
              </Button>
              <Button size="sm" variant="ghost" onClick={onDismiss} data-testid="button-maybe-later">
                Maybe later
              </Button>
            </div>
          </div>
        </div>
        <div className="mt-3 h-1.5 rounded-full bg-muted/30 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-amber-500 to-red-500 transition-all"
            style={{ width: `${Math.max(5, Math.min(100, credits))}%` }}
          />
        </div>
        <p className="text-xs text-muted-foreground text-right mt-1">{credits} credits left</p>
      </div>
    </div>
  );
}



// ─── Main Chat component ──────────────────────────────────────────────────────
export default function Chat() {
  const { user, isLoading: authLoading, refetchUser } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { speak, stop, isPlaying } = useVoice();
  const [, setLocation] = useLocation();

  // UI state
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [browserWorkspaceOpen, setBrowserWorkspaceOpen] = useState(false);
  const [browserWorkspaceReadOnly, setBrowserWorkspaceReadOnly] = useState(false);
  const [browserTaskId, setBrowserTaskId] = useState<string | null>(null);
  const [browserLiveViewUrl, setBrowserLiveViewUrl] = useState<string | null>(null);
  const [browserBtnLabel, setBrowserBtnLabel] = useState("Browser");
  const [showBrowserButton, setShowBrowserButton] = useState(() => {
    try { return localStorage.getItem("lenory_show_browser_btn") !== "0"; } catch { return true; }
  });
  useEffect(() => {
    if (!showBrowserButton) return;
    setBrowserBtnLabel("Browser");
    let on = false;
    const tick = () => {
      on = !on;
      setBrowserBtnLabel(on ? "Preview" : "Browser");
    };
    const tmr = setInterval(tick, 1200);
    return () => clearInterval(tmr);
  }, [showBrowserButton, browserWorkspaceOpen]);
  useEffect(() => {
    const onStorage = () => {
      try { setShowBrowserButton(localStorage.getItem("lenory_show_browser_btn") !== "0"); } catch {}
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("lenory-browser-btn-pref", onStorage as any);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("lenory-browser-btn-pref", onStorage as any);
    };
  }, []);
  const [isListening, setIsListening] = useState(false);
  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [videoMode, setVideoMode] = useState(false);
  const [imageGenMode, setImageGenMode] = useState(false);
  const [advancedMode, setAdvancedMode] = useState(false);
  const voiceCall = useVoiceCall();
  const [showCreditAlert, setShowCreditAlert] = useState(false);
  const [creditAlertShown, setCreditAlertShown] = useState(false);
  const [historyTab, setHistoryTab] = useState("all");
  const [selectedChatsForDelete, setSelectedChatsForDelete] = useState<Set<string>>(new Set());
  const [searchResults, setSearchResults] = useState<any>(null);
  const [latestSources, setLatestSources] = useState<{ title: string; link: string; snippet: string; rawContent?: string }[] | null>(null);
  const [latestArtifacts, setLatestArtifacts] = useState<any[] | null>(null);
  const [openSource, setOpenSource] = useState<{ title: string; link: string; snippet: string; rawContent?: string } | null>(null);
  const [selectedChatImage, setSelectedChatImage] = useState<{ url: string; title: string } | null>(null);
  const [chatAction, setChatAction] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sendLockRef = useRef(false);
  const [streamImages, setStreamImages] = useState<{ url: string; title: string; id?: string }[]>([]);
  const [workStartedAt, setWorkStartedAt] = useState<number | null>(null);
  const [chatSteps, setChatSteps] = useState<{ status: string; detail?: string }[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [playingMessageId, setPlayingMessageId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  // Default to Vision — the one model every tier has unlocked — until we know
  // the user's real tier, then upgrade to their tier's actual default model
  // (see effect below). Previously always defaulted to Ultra, so Free and Pro
  // users landed on a model selector showing "LENORY Ultra" even though it
  // was locked for them the moment they tried to send a message.
  const [selectedModel, setSelectedModel] = useState(AI_MODELS.find(m => m.id === "lenory-vision") || AI_MODELS[0]);
  const aiStatus = useAiStatus();
  const [toolsOpen, setToolsOpen] = useState(false);
  const selectedLane = aiStatus.laneOf(selectedModel.id);
  const laneBlocked = !!selectedLane && !selectedLane.available;
  const userPickedModelRef = useRef(false);
  // If a payment went through but the webhook/redirect missed it, the server finds and applies it here.
  const paymentSyncedRef = useRef(false);
  // Header icon row (Live Session / Dashboard / Settings) auto-hides while
  // scrolling forward through messages to give more reading room, and comes
  // back on scroll-up or a tap — the brand row (logo + LENORY) always stays.
  const [headerIconsVisible, setHeaderIconsVisible] = useState(true);
  const lastScrollTopRef = useRef(0);
  const handleMessagesScroll = (e: UIEvent<HTMLDivElement>) => {
    const top = e.currentTarget.scrollTop;
    const goingDown = top > lastScrollTopRef.current + 4;
    const goingUp = top < lastScrollTopRef.current - 4;
    if (goingDown && top > 40) setHeaderIconsVisible(false);
    else if (goingUp || top <= 40) setHeaderIconsVisible(true);
    lastScrollTopRef.current = top;
  };

  // Chat state
  const searchString = useSearch();
  const urlSessionId = new URLSearchParams(searchString).get("sessionId");
  const newFolderSessionId = new URLSearchParams(searchString).get("newFolderSession");
  const newFolderSessionName = new URLSearchParams(searchString).get("folderName");
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(urlSessionId);
  const [activeFolder, setActiveFolder] = useState<{ id: string; name: string } | null>(null);
  const [message, setMessage] = useState("");
  const [pendingFiles, setPendingFiles] = useState<{ id: string; file: File; previewUrl?: string; status: "loading" | "ready" | "error"; error?: string }[]>([]);
  const [previewPending, setPreviewPending] = useState<{ id: string; file: File; previewUrl?: string } | null>(null);
  const [pastedFile, setPastedFile] = useState<{ name: string; content: string } | null>(null);
  const LONG_PASTE_THRESHOLD = 2000; // characters — matches Claude-style paste-as-file UX

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const text = e.clipboardData.getData("text");
    if (text && text.length > LONG_PASTE_THRESHOLD) {
      e.preventDefault();
      setPastedFile({ name: `Pasted text (${text.length.toLocaleString()} chars).txt`, content: text });
    }
  };
  const [isLoading, setIsLoading] = useState(false);
  // Live text for an in-progress streamed file/image analysis — rendered as
  // its own bubble while tokens are still arriving, then handed off to the
  // normal persisted message list once the stream finishes and the result
  // is saved. This is what makes uploaded-file analysis "start writing
  // immediately" instead of showing a spinner then dumping the whole
  // response at once.
  const [streamingAnalysis, setStreamingAnalysis] = useState<string | null>(null);
  const [streamingContent, setStreamingContent] = useState("");
  const [optimisticMessages, setOptimisticMessages] = useState<ChatMessageWithAttachments[]>([]);
  const clientRequestIdRef = useRef<string | null>(null);
  const clientPerfRef = useRef<{ submitted?: number; firstToken?: number; firstPaint?: number }>({});

  const recognitionRef = useRef<any>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // ─── Credit status ────────────────────────────────────────────────────────
  const { data: creditsData } = useQuery<{ credits: number; used: number; limit: number }>({
    queryKey: ["/api/user/credits"],
    enabled: !!user,
    refetchInterval: 30000,
  });

  useEffect(() => {
    if (creditsData && creditsData.credits <= 5 && !creditAlertShown) {
      setShowCreditAlert(true);
      setCreditAlertShown(true);
    }
  }, [creditsData]);

  // ─── Auto-resize textarea ─────────────────────────────────────────────────
  const autoResize = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 220) + "px";
  };

  // ─── Activate video mode ──────────────────────────────────────────────────
  const activateVideoMode = () => {
    setVideoMode(true);
    setShowPlusMenu(false);
    setMessage("Generate a short video about: ");
    setTimeout(() => { textareaRef.current?.focus(); autoResize(); }, 50);
  };

  // ─── File analyze ─────────────────────────────────────────────────────────
  const addFilesToPending = (files: FileList | File[]) => {
    setShowPlusMenu(false);
    const fileArray = Array.from(files);
    const oversized = fileArray.filter(f => f.size > 20 * 1024 * 1024);
    if (oversized.length > 0) {
      toast({ title: "File too large", description: `${oversized.map(f => f.name).join(", ")} exceeds the 20MB limit`, variant: "destructive" });
    }
    const validFiles = fileArray.filter(f => f.size <= 20 * 1024 * 1024);
    // Show chips immediately in loading state, then mark ready once object URL / meta is available.
    const staged = validFiles.map(file => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
      return { id, file, status: "loading" as const, previewUrl: undefined as string | undefined };
    });
    setPendingFiles(prev => [...prev, ...staged]);
    // Prepare previews without blocking the UI thread for long
    staged.forEach((item) => {
      try {
        const isImage = item.file.type.startsWith("image/");
        const isVideo = item.file.type.startsWith("video/");
        const previewUrl = (isImage || isVideo) ? URL.createObjectURL(item.file) : undefined;
        // Brief tick so the loading spinner is visible, then ready
        window.setTimeout(() => {
          setPendingFiles(prev => prev.map(pf => pf.id === item.id ? { ...pf, previewUrl, status: "ready" } : pf));
        }, 80);
      } catch {
        setPendingFiles(prev => prev.map(pf => pf.id === item.id ? { ...pf, status: "error", error: "Could not load file" } : pf));
      }
    });
  };

  const removePendingFile = (id: string) => {
    setPendingFiles(prev => {
      const target = prev.find(f => f.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter(f => f.id !== id);
    });
  };

  const fileToBase64 = (file: File): Promise<string> => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  // "Image cleaner" — normalizes a photo before it's sent to any model.
  // Phone camera photos are routinely 3000-4000px and several MB; on a slow
  // mobile connection, sending that raw (especially several at once) is what
  // was causing "took too long to analyze" timeouts. Downscaling to a
  // resolution well above what any vision model actually reads detail at,
  // and re-encoding as JPEG, cuts a typical photo from several MB to a few
  // hundred KB — faster upload, faster model read, same or better OCR
  // accuracy since noise/compression artifacts from the original camera JPEG
  // are resampled away. Non-images (PDF, docs, video) pass through untouched.
  const MAX_IMAGE_DIMENSION = 1600;
  const EXT_TO_MIME: Record<string, string> = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
    gif: "image/gif", heic: "image/heic", heif: "image/heif", pdf: "application/pdf",
    mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm",
  };
  const resolveMimeType = (file: File): string => {
    if (file.type) return file.type;
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    return EXT_TO_MIME[ext] || "application/octet-stream";
  };
  const cleanImageFile = (file: File): Promise<{ base64: string; mimeType: string }> => new Promise((resolve, reject) => {
    const mimeType = resolveMimeType(file);
    if (!mimeType.startsWith("image/") || mimeType === "image/gif") {
      // GIFs can be animated — resizing via canvas would flatten them to one
      // frame, so leave those (and non-images) alone.
      fileToBase64(file).then(base64 => resolve({ base64, mimeType })).catch(reject);
      return;
    }
    const img = new window.Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) { fileToBase64(file).then(base64 => resolve({ base64, mimeType })).catch(reject); return; }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
      resolve({ base64: dataUrl.split(",")[1], mimeType: "image/jpeg" });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      // Fall back to the original file untouched rather than failing outright
      fileToBase64(file).then(base64 => resolve({ base64, mimeType })).catch(reject);
    };
    img.src = objectUrl;
  });

  const sendPendingFilesWithPrompt = async (userPrompt: string) => {
    if (pendingFiles.length === 0) return;
    if (pendingFiles.some(f => f.status === "loading")) {
      toast({ title: "Still loading files", description: "Wait until each file finishes loading before sending." });
      return;
    }
    const filesToSend = [...pendingFiles].filter(f => f.status === "ready");
    if (!filesToSend.length) {
      toast({ title: "No ready files", description: "Remove failed files and try again.", variant: "destructive" });
      return;
    }
    setIsLoading(true);
    setChatAction("preparing_files");
    // Auto-answer exam/homework style uploads when the student didn't type a prompt
    const promptToUse = userPrompt.trim() || "These uploads are likely exam questions, homework, or problem sets. Read every question carefully. Extract the text accurately (including handwritten). Answer each question completely and correctly with clear step-by-step reasoning. Do not wait for more instructions — solve what is shown. For math, use LaTeX ($...$ / $$...$$).";
    const fileNames = filesToSend.map(f => f.file.name).join(", ");
    toast({ title: `Analyzing ${filesToSend.length} file${filesToSend.length > 1 ? "s" : ""}...`, description: fileNames });
    try {
      // Previously, N files meant N completely separate, isolated Gemini
      // calls — one full network round-trip per file, each with zero
      // awareness of the others. That was both slower overall (N round-trips
      // instead of 1) and NOT actually "analyzing them together" — the model
      // never saw file 2 while reading file 1. Now every file is compressed
      // client-side, then sent in ONE request to /api/chat/analyze-vision-batch,
      // which gives the model all of them at once so it can relate/compare/
      // treat multiple photos as one continuous document, and it's always a
      // single round-trip no matter how many files were selected.
      // Video is capped here: a raw phone video can be 100-500MB+, and even
      // with Gemini's inline limit raised to 100MB total per request (as of
      // Jan 2026 — up from 20MB), a single video eats most or all of that
      // budget on its own, leaving no room for anything else in the same
      // batch. 60MB leaves headroom for other files + the prompt text in the
      // same request. True support for bigger video (hundreds of MB) needs
      // Gemini's separate Files-API upload flow (upload once, get a URI,
      // reference it — good for up to 2GB) rather than sending raw bytes
      // inline; that's a real, separate feature, not implemented here yet.
      const MAX_VIDEO_BYTES = 60 * 1024 * 1024; // 60MB
      const tooLargeVideos = filesToSend.filter(({ file }) => file.type.startsWith("video/") && file.size > MAX_VIDEO_BYTES);
      const sendable = filesToSend.filter(f => !tooLargeVideos.includes(f));

      if (sendable.length === 0) {
        setPendingFiles([]);
        toast({ title: "Video too large", description: `${tooLargeVideos.map(f => f.file.name).join(", ")} — please trim to under 60MB or share a shorter clip.`, variant: "destructive" });
        setIsLoading(false);
        return;
      }

      const cleaned = await Promise.all(sendable.map(async ({ file }) => {
        const { base64, mimeType } = await cleanImageFile(file);
        return { base64, mimeType, fileName: file.name };
      }));

      // Check the REAL final payload size (after image compression) against
      // Gemini's actual inline budget before sending — catches an oversized
      // batch (e.g. several large PDFs, or a video plus other files) up
      // front with a clear message, instead of a slow failed upload over
      // mobile data followed by a vague server error.
      const totalBase64Bytes = cleaned.reduce((sum, f) => sum + f.base64.length, 0);
      const GEMINI_INLINE_BUDGET_BYTES = 95 * 1024 * 1024; // ~95MB of the real ~100MB cap, leaving room for prompt/instruction text
      if (totalBase64Bytes > GEMINI_INLINE_BUDGET_BYTES) {
        setPendingFiles([]);
        toast({ title: "Batch too large", description: "These files together are too large for one request. Try sending fewer files, or a smaller video, at a time.", variant: "destructive" });
        setIsLoading(false);
        return;
      }

      let analysis = "";
      let failed = false;
      let failMsg = "";
      setStreamingAnalysis("");
      setChatAction("reading_upload");

      // "BodyStreamBuffer was aborted" is what Chrome throws (not a
      // TimeoutError, so checking only that name never caught it) when an
      // AbortSignal fires WHILE the response stream is still being read —
      // exactly what happens on a slow mobile connection uploading a large
      // base64 image payload: the timeout budget runs out mid-stream
      // instead of before the request even starts, and the raw, cryptic
      // browser message leaked straight to the user instead of a real
      // explanation. Detected here as a transient, retryable failure.
      const isTransientNetworkError = (e: unknown) => {
        const msg = e instanceof Error ? e.message : String(e);
        const name = e instanceof Error ? e.name : "";
        return name === "TimeoutError" || name === "AbortError" || /BodyStreamBuffer|Failed to fetch|NetworkError|network error|aborted/i.test(msg);
      };

      const MAX_ATTEMPTS = 3;
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        analysis = "";
        failed = false;
        failMsg = "";
        try {
          const authHeaders = await getAuthHeaders();
          const response = await fetch("/api/chat/analyze-vision-stream", {
            method: "POST",
            headers: { "Content-Type": "application/json", ...authHeaders },
            credentials: "include",
            body: JSON.stringify({ files: cleaned, prompt: promptToUse, sessionId: currentSessionId }),
            // Raised from 120s: with batches now allowed up to ~95MB, just
            // the UPLOAD phase on a slow connection can approach the old
            // budget before the server even starts responding.
            signal: AbortSignal.timeout(360000),
          });
          if (!response.ok || !response.body) {
            const errData = await response.json().catch(() => ({}));
            throw new Error(errData.message || errData.error || `HTTP ${response.status}`);
          }
          setChatAction("writing");
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";
            for (const line of lines) {
              if (!line.startsWith("data: ")) continue;
              let event: any;
              try { event = JSON.parse(line.slice(6)); } catch { continue; }
              if (event.type === "token" && event.token) {
                analysis += event.token;
                setStreamingAnalysis(analysis);
              } else if (event.type === "done") {
                analysis = event.analysis || analysis;
              } else if (event.type === "error") {
                failed = true;
                // Prefer the detailed provider error when present so we can
                // see e.g. "gemini: 404 | openrouter: 401" instead of only the
                // generic "both providers unavailable" banner.
                failMsg = event.detail
                  ? `${event.message || "Analysis failed"} (${String(event.detail).slice(0, 180)})`
                  : (event.message || "Analysis failed");
              }
            }
          }
          if (!analysis && !failed) { failed = true; failMsg = "No analysis returned"; }
          break; // got a real response (success or a genuine server-side error) — stop retrying
        } catch (e) {
          const transient = isTransientNetworkError(e);
          failed = true;
          failMsg = e instanceof Error && e.name === "TimeoutError"
            ? "Analysis took too long — try fewer or smaller files at once, or check your connection."
            : transient
              ? "Upload was interrupted — this usually means a slow or unstable connection."
              : (e instanceof Error ? e.message : "Failed to analyze files");
          if (transient && attempt < MAX_ATTEMPTS) {
            setStreamingAnalysis(`Connection interrupted — retrying (${attempt}/${MAX_ATTEMPTS - 1})...`);
            await new Promise(r => setTimeout(r, attempt * 2000)); // 2s, then 4s
            continue;
          }
        }
      }
      setStreamingAnalysis(null);

      filesToSend.forEach(f => { if (f.previewUrl) URL.revokeObjectURL(f.previewUrl); });
      setPendingFiles([]);

      if (tooLargeVideos.length > 0) {
        toast({ title: "Some videos skipped", description: `${tooLargeVideos.map(f => f.file.name).join(", ")} exceeded 60MB and weren't sent.`, variant: "destructive" });
      }
      if (failed) {
        toast({ title: "Analysis failed", description: failMsg, variant: "destructive" });
      }

      const userLabel = filesToSend.length > 1 ? `Analyze these ${filesToSend.length} files: ${fileNames}` : `Analyze this file: ${fileNames}`;
      const userChatContent = userPrompt.trim() ? `${userPrompt.trim()}\n\n[Attached: ${fileNames}]` : userLabel;

      if (!failed && analysis) {
        const skippedNote = tooLargeVideos.length > 0 ? `\n\n*(${tooLargeVideos.map(f => f.file.name).join(", ")} skipped — over 60MB)*` : "";
        await handleSendMessageWithContent(userChatContent, analysis + skippedNote);
        // If a voice call is active on this same session, hand the
        // assistant the analysis directly instead of making the student
        // read it out loud or re-describe it — "even while talking you can
        // upload a file, it uses it to see and guide the user."
        if (voiceCall.status === "active" && voiceCall.activeSessionId === currentSessionId) {
          voiceCall.sendMidCallContext(
            `The student just shared ${sendable.length > 1 ? "these files" : "a file"} (${sendable.map(f => f.file.name).join(", ")}) during this call. Here's what's in ${sendable.length > 1 ? "them" : "it"}:\n\n${analysis}\n\nBriefly acknowledge you can see it, then continue helping based on this — don't ask the student to describe it.`
          );
        }
      } else {
        await handleSendMessageWithContent(
          userChatContent,
          `I wasn't able to analyze ${sendable.length === 1 ? "the attached file" : "the attached files"} (${sendable.map(f => f.file.name).join(", ")}). ${failMsg || "Please try again with a smaller file or check the format."}`
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  // ─── FIXED: handleSendMessageWithContent ──────────────────────────────────
  const handleSendMessageWithContent = async (userContent: string, assistantContent: string) => {
    if (!user) return;
    let sessionId = currentSessionId;
    if (!sessionId) {
      try {
        const res = await apiRequest("POST", "/api/chat/sessions", { title: (userContent || "New Chat").replace(/\s+/g, " ").trim().slice(0, 42) || "New Chat", mode: "standard" });
        const newSession = await res.json();
        sessionId = newSession.id;
        switchToSession(sessionId);
        queryClient.invalidateQueries({ queryKey: ["/api/chat/sessions"] });
      } catch { return; }
    }
    // FIX: Use /api/chat/save-message instead of /api/chat/messages
    await apiRequest("POST", "/api/chat/save-message", { sessionId, role: "user", content: userContent });
    await apiRequest("POST", "/api/chat/save-message", { sessionId, role: "assistant", content: assistantContent });
    queryClient.invalidateQueries({ queryKey: ["/api/chat/messages", sessionId] });
    setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }), 100);
  };

  // ─── Sessions ─────────────────────────────────────────────────────────────
  const { data: sessionsRaw = [] } = useQuery<ChatSession[]>({
    queryKey: ["/api/chat/sessions"],
    enabled: !!user,
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/chat/sessions");
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    },
  });
  const sessions = Array.isArray(sessionsRaw) ? sessionsRaw : [];

  const { data: messagesRaw = [], refetch: refetchMessages } = useQuery<ChatMessageWithAttachments[]>({
    queryKey: ["/api/chat/messages", currentSessionId],
    enabled: !!user && !!currentSessionId,
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/chat/messages?sessionId=${currentSessionId}`);
      const data = await res.json();
      if (!Array.isArray(data)) return [];
      return data.sort((a: any, b: any) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
    },
  });
  const serverMessages = Array.isArray(messagesRaw) ? messagesRaw : [];
  // Merge server messages with in-flight optimistic rows (client ids start with "local-").
  const messages = (() => {
    if (!optimisticMessages.length) return serverMessages;
    const serverIds = new Set(serverMessages.map((m) => m.id));
    const pending = optimisticMessages.filter((m) => !serverIds.has(m.id) && !(m as any)._replaceWith);
    // Drop optimistic rows once a matching server message appears for the same role near the end.
    const filtered = optimisticMessages.filter((om) => {
      if (String(om.id).startsWith("local-")) {
        const same = serverMessages.some((sm) => sm.role === om.role && String(sm.content || "").slice(0, 80) === String(om.content || "").slice(0, 80));
        return !same;
      }
      return !serverIds.has(om.id);
    });
    return [...serverMessages, ...filtered];
  })();

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading, streamingContent]);

  useEffect(() => {
    setOptimisticMessages([]);
    setStreamingContent("");
  }, [currentSessionId]);

  useEffect(() => {
    if (!isPlaying) setPlayingMessageId(null);
  }, [isPlaying]);

  useEffect(() => {
    if (user) {
      if (urlSessionId && sessions.some(s => s.id === urlSessionId)) {
        setCurrentSessionId(urlSessionId);
      } else if (!currentSessionId && sessions.length > 0 && !newFolderSessionId) {
        setCurrentSessionId(sessions[0].id);
      }
    }
  }, [user, sessions, urlSessionId]);

  // Create a new folder-scoped session when arriving from Knowledge Base
  const folderSessionCreated = useRef(false);
  useEffect(() => {
    if (newFolderSessionId && user && !folderSessionCreated.current) {
      folderSessionCreated.current = true;
      (async () => {
        try {
          const res = await apiRequest("POST", "/api/chat/sessions", {
            title: newFolderSessionName ? `${newFolderSessionName}` : "Folder chat",
            mode: "chat",
            kbFolderId: newFolderSessionId,
            kbFolderName: newFolderSessionName,
          });
          const session = await res.json();
          queryClient.invalidateQueries({ queryKey: ["/api/chat/sessions"] });
          setCurrentSessionId(session.id);
          setActiveFolder({ id: newFolderSessionId, name: newFolderSessionName || "Folder" });
          setMessage("");
          setLocation(`/chat?sessionId=${session.id}`, { replace: true } as any);
          setTimeout(() => textareaRef.current?.focus(), 100);
          toast({
            title: `Chatting about ${newFolderSessionName || "this notebook"}`,
            description: "Ask anything — Lenory will search this folder's notes and files.",
          });
        } catch {
          toast({ title: "Couldn't start folder chat", variant: "destructive" });
        }
      })();
    }
  }, [newFolderSessionId, user]);

  // Detect folder-scoping on an existing/reloaded session
  useEffect(() => {
    const session = sessions.find((s) => s.id === currentSessionId);
    if (session?.summary?.startsWith("KBFOLDER:")) {
      const rest = session.summary.substring("KBFOLDER:".length);
      const [folderId, ...nameParts] = rest.split(":");
      setActiveFolder({ id: folderId, name: nameParts.join(":") || "Folder" });
    } else if (session) {
      setActiveFolder(null);
    }
  }, [currentSessionId, sessions]);

  // Auto-fill from URL
  const searchParams = new URLSearchParams(searchString);
  const voiceParam = searchParams.get("voice");
  useEffect(() => {
    if (voiceParam) setMessage(decodeURIComponent(voiceParam));
  }, [voiceParam]);

  // ─── Session management ───────────────────────────────────────────────────
  const switchToSession = (id: string | null) => {
    setCurrentSessionId(id);
    setLocation(id ? `/chat?sessionId=${id}` : "/chat", { replace: true } as any);
    // On mobile, selecting a chat should open it full-width (close drawer).
    setSidebarOpen(false);
  };

  const createNewChat = async () => {
    try {
      const res = await apiRequest("POST", "/api/chat/sessions", { title: "New Chat", mode: "chat" });
      const session = await res.json();
      switchToSession(session.id);
      setMessage("");
      queryClient.invalidateQueries({ queryKey: ["/api/chat/sessions"] });
    } catch {
      toast({ title: "Error", description: "Failed to create chat", variant: "destructive" });
    }
  };

  const deleteChat = async (sessionId: string) => {
    try {
      await apiRequest("DELETE", `/api/chat/sessions/${sessionId}`, {});
      queryClient.invalidateQueries({ queryKey: ["/api/chat/sessions"] });
      if (currentSessionId === sessionId) switchToSession(null);
      toast({ title: "Chat deleted" });
    } catch {
      toast({ title: "Error", description: "Failed to delete chat", variant: "destructive" });
    }
  };

  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const startRename = (session: ChatSession) => {
    setRenamingSessionId(session.id);
    setRenameValue(session.title);
  };

  const submitRename = async (sessionId: string) => {
    const newTitle = renameValue.trim();
    setRenamingSessionId(null);
    if (!newTitle) return;
    try {
      await apiRequest("PATCH", `/api/chat/sessions/${sessionId}`, { title: newTitle });
      queryClient.invalidateQueries({ queryKey: ["/api/chat/sessions"] });
    } catch {
      toast({ title: "Error", description: "Failed to rename chat", variant: "destructive" });
    }
  };

  const togglePinChat = async (session: ChatSession) => {
    try {
      await apiRequest("PATCH", `/api/chat/sessions/${session.id}`, { isBookmarked: !(session as any).isBookmarked });
      queryClient.invalidateQueries({ queryKey: ["/api/chat/sessions"] });
    } catch {
      toast({ title: "Error", description: "Failed to pin chat", variant: "destructive" });
    }
  };

  const bulkDeleteChats = async () => {
    if (selectedChatsForDelete.size === 0) return;
    try {
      await apiRequest("POST", "/api/chat/sessions/bulk-delete", { sessionIds: Array.from(selectedChatsForDelete) });
      queryClient.invalidateQueries({ queryKey: ["/api/chat/sessions"] });
      if (selectedChatsForDelete.has(currentSessionId || "")) switchToSession(null);
      setSelectedChatsForDelete(new Set());
      toast({ title: `Deleted ${selectedChatsForDelete.size} chats` });
    } catch {
      toast({ title: "Error", description: "Failed to delete chats", variant: "destructive" });
    }
  };

  const toggleSelectAll = () => {
    setSelectedChatsForDelete(
      selectedChatsForDelete.size === sessions.length ? new Set() : new Set(sessions.map(s => s.id))
    );
  };

  const toggleChatSelection = (id: string) => {
    const next = new Set(selectedChatsForDelete);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelectedChatsForDelete(next);
  };

  // ─── Internet search ──────────────────────────────────────────────────────
  const detectSearchQuery = (text: string): string | null => {
    const keywords = ["search for", "find", "look up", "latest", "current", "today", "news about", "recent", "internet search", "google", "web search"];
    const lower = text.toLowerCase();
    for (const kw of keywords) {
      if (lower.includes(kw)) return text.replace(new RegExp(kw, "gi"), "").trim();
    }
    return null;
  };

  const performSearch = async (query: string) => {
    try {
      setIsSearching(true);
      setSearchResults(null);
      const res = await apiRequest("POST", "/api/chat/search", { query });
      const data = await res.json();
      setSearchResults(data);
    } catch {
      toast({ title: "Search failed", description: "Could not search the internet", variant: "destructive" });
    } finally {
      setIsSearching(false);
    }
  };

  // ─── Voice input ──────────────────────────────────────────────────────────
  const handleMicToggle = () => {
    if (isListening) { recognitionRef.current?.stop(); setIsListening(false); return; }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { toast({ title: "Not supported", description: "Voice input not supported in this browser", variant: "destructive" }); return; }
    const recognition = new SR();
    recognition.lang = "en-NG";
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onresult = (e: any) => { setMessage(prev => prev ? prev + " " + e.results[0][0].transcript : e.results[0][0].transcript); setIsListening(false); };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);
    recognitionRef.current = recognition;
    recognition.start();
    setIsListening(true);
  };

  // ─── Send message ─────────────────────────────────────────────────────────
  const resetInput = () => {
    setMessage("");
    setPastedFile(null);
    if (textareaRef.current) textareaRef.current.style.height = "44px";
  };

  // ─── Folder shortcut actions (Quiz / Flashcards / Summary) ────────────────
  const postAssistantMessage = async (content: string) => {
    if (!currentSessionId) return;
    await apiRequest("POST", "/api/chat/save-message", { sessionId: currentSessionId, role: "assistant", content });
    queryClient.invalidateQueries({ queryKey: ["/api/chat/messages", currentSessionId] });
  };

  const folderQuizMutation = useMutation({
    mutationFn: async () => {
      if (!activeFolder) return;
      await apiRequest("POST", "/api/chat/save-message", { sessionId: currentSessionId, role: "user", content: "Quiz me on this folder" });
      const res = await apiRequest("POST", `/api/kb/folders/${activeFolder.id}/quiz`, { questionCount: 5 });
      return res.json();
    },
    onSuccess: async (data) => {
      if (!data?.questions) return;
      const text = data.questions.map((q: any, i: number) =>
        `**${i + 1}. ${q.question}**\n${q.options?.map((o: string) => (o === q.correctAnswer ? `✅ ${o}` : `• ${o}`)).join("\n")}`
      ).join("\n\n");
      await postAssistantMessage(`Here's a quick quiz from this folder:\n\n${text}`);
    },
  });

  const folderFlashcardsMutation = useMutation({
    mutationFn: async () => {
      if (!activeFolder) return;
      await apiRequest("POST", "/api/chat/save-message", { sessionId: currentSessionId, role: "user", content: "Make flashcards from this folder" });
      const res = await apiRequest("POST", `/api/kb/folders/${activeFolder.id}/flashcards`, { count: 10 });
      return res.json();
    },
    onSuccess: async (data) => {
      if (!data?.flashcards) return;
      const text = data.flashcards.map((c: any, i: number) => `**${i + 1}. ${c.front}**\n${c.back}`).join("\n\n");
      await postAssistantMessage(`Here are flashcards from this folder:\n\n${text}`);
    },
  });

  const folderSummaryMutation = useMutation({
    mutationFn: async () => {
      if (!activeFolder) return;
      await apiRequest("POST", "/api/chat/save-message", { sessionId: currentSessionId, role: "user", content: "Summarize this folder" });
      const res = await apiRequest("POST", `/api/kb/folders/${activeFolder.id}/summary`);
      return res.json();
    },
    onSuccess: async (data) => {
      if (!data?.summary) return;
      await postAssistantMessage(data.summary);
    },
  });

  const folderActionPending = folderQuizMutation.isPending || folderFlashcardsMutation.isPending || folderSummaryMutation.isPending;

  const handleSendMessage = async (overrideContent?: unknown) => {
    const promptText = resolveOutgoingMessage(overrideContent, message);
    // Do not block or hide Send based on a possibly stale client-side lane status.
    // The API is authoritative and returns an actionable error if a lane is unavailable.
    if ((!promptText.trim() && !pastedFile && pendingFiles.length === 0) || isLoading || sendLockRef.current) return;
    if (pendingFiles.some(f => f.status === "loading")) {
      toast({ title: "Files still loading", description: "Wait until uploads finish loading." });
      return;
    }
    sendLockRef.current = true;

    // Image Gen mode — toggled from the + menu. Reuses the same
    // /api/generate-image endpoint and credit gate as the standalone
    // /image-gen page (2 credits, tier-based monthly limits) rather than a
    // separate scheme, then saves the result into this chat session via the
    // same overrideResponse pattern videoMode already uses below.
    // Files attached — send them with whatever prompt (or default) is typed
    if (pendingFiles.length > 0) {
      const userPrompt = promptText.trim();
      try {
        await sendPendingFilesWithPrompt(userPrompt);
        if (typeof overrideContent !== "string") resetInput();
      } finally {
        sendLockRef.current = false;
      }
      return;
    }

    // REMOVED: Feature keyword navigation hijack. All messages now go directly to the AI model.

    // Video mode
    if (videoMode) {
      const prompt = promptText.trim();
      const userName = (user as any)?.firstName || "there";
      setIsLoading(true);
      if (typeof overrideContent !== "string") resetInput();
      try {
        const res = await apiRequest("POST", "/api/video/generate", { prompt });
        const data = await res.json();
        if (data.error) { toast({ title: "Video generation failed", description: data.error, variant: "destructive" }); return; }
        let output = data.output;
        let pollId = data.id;
        let attempts = 0;
        while (!output && pollId && attempts < 60) {
          await new Promise(r => setTimeout(r, 3000));
          const pollRes = await apiRequest("GET", `/api/video/status/${pollId}`);
          const pollData = await pollRes.json();
          if (pollData.output) { output = pollData.output; break; }
          if (pollData.status === "failed") { toast({ title: "Video failed", variant: "destructive" }); return; }
          attempts++;
        }
        const videoUrl = Array.isArray(output) ? output[0] : output;
        let sessionId = currentSessionId;
        if (!sessionId) {
          const sRes = await apiRequest("POST", "/api/chat/sessions", { title: prompt.slice(0, 60), mode: "chat" });
          const sData = await sRes.json();
          sessionId = sData.id;
          switchToSession(sData.id);
          queryClient.invalidateQueries({ queryKey: ["/api/chat/sessions"] });
        }
        await apiRequest("POST", "/api/chat/send", {
          content: prompt, sessionId, autoLearn: false, skipAi: false,
          overrideResponse: videoUrl
            ? `Here's your generated video:\n\n**Prompt:** ${prompt}\n\n[Watch Video](${videoUrl})\n\n\`\`\`\n${videoUrl}\n\`\`\`\n\n*Right-click → Save video. Link expires after 24 hours.*`
            : `Sorry, the video could not be generated right now. Please try again.`,
        });
        await refetchMessages();
        setVideoMode(false);
      } catch {
        toast({ title: "Video error", description: "Failed to generate video.", variant: "destructive" });
      } finally {
        setIsLoading(false);
        sendLockRef.current = false;
      }
      return;
    }

    // Note: internet search now happens automatically server-side inside
    // /api/chat/send when the message needs it — routed through the same
    // credited AI flow instead of a separate free, untracked search-only path.

    // Normal AI chat — optimistic UI first (ChatGPT-style instant feedback).
    const outgoingText = promptText.trim();
    const localUserId = `local-user-${Date.now()}`;
    const localAssistantId = `local-assistant-${Date.now()}`;
    clientRequestIdRef.current = `req_${Date.now().toString(36)}`;
    clientPerfRef.current = { submitted: Date.now() };
    setIsLoading(true);
    setLatestSources(null); setLatestArtifacts(null);
    setChatAction("thinking");
    setChatSteps([{ status: "thinking" }]);
    setWorkStartedAt(Date.now());
    setStreamImages([]);
    setStreamingContent("");
    // Show the user message and an empty assistant placeholder immediately.
    setOptimisticMessages((prev) => [
      ...prev,
      { id: localUserId, role: "user", content: outgoingText, createdAt: new Date().toISOString() } as any,
      { id: localAssistantId, role: "assistant", content: "", createdAt: new Date().toISOString() } as any,
    ]);
    if (typeof overrideContent !== "string") resetInput();

    let sessionId = currentSessionId;
    if (!sessionId) {
      try {
        const res = await apiRequest("POST", "/api/chat/sessions", { title: outgoingText.slice(0, 60) || "New Chat", mode: "chat" });
        const session = await res.json();
        sessionId = session.id;
        switchToSession(session.id);
        queryClient.invalidateQueries({ queryKey: ["/api/chat/sessions"] });
      } catch {
        setIsLoading(false);
        setChatAction(null);
        setChatSteps([]);
        setOptimisticMessages((prev) => prev.filter((m) => m.id !== localUserId && m.id !== localAssistantId));
        toast({ title: "Error", description: "Failed to create chat session", variant: "destructive" });
        sendLockRef.current = false;
        return;
      }
    }

    try {
      const combinedContent = pastedFile
        ? `${promptText.trim() ? promptText.trim() + "\n\n" : ""}[Attached file: ${pastedFile.name}]\n\n${pastedFile.content}`
        : promptText.trim();

      const authHeaders = await getAuthHeaders();
      abortRef.current = new AbortController();
      const streamRes = await fetch("/api/chat/send", {
        signal: abortRef.current.signal,
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        credentials: "include",
        body: JSON.stringify({
          content: combinedContent,
          sessionId,
          autoLearn: true,
          model: selectedModel.id,
          isAdvanced: advancedMode,
          isLongPaste: !!pastedFile,
          stream: true,
        }),
      });

      if (streamRes.status === 429) {
        const j = await streamRes.clone().json().catch(() => null);
        if (j?.code === "LANE_UNAVAILABLE") {
          toast({ title: `${j.label} is resting`, description: j.message });
          queryClient.invalidateQueries({ queryKey: ["/api/ai/status"] });
          setIsLoading(false);
          setOptimisticMessages((prev) => prev.filter((m) => m.id !== localUserId && m.id !== localAssistantId));
          setStreamingContent("");
          return;
        }
      }
      if (streamRes.status === 402) {
        const errData = await streamRes.json();
        setShowCreditAlert(true);
        toast({ title: "Out of credits", description: errData.message || "You need more credits. Upgrade your plan.", variant: "destructive" });
        setIsLoading(false);
        setChatAction(null);
        setOptimisticMessages((prev) => prev.filter((m) => m.id !== localUserId && m.id !== localAssistantId));
        setStreamingContent("");
        return;
      }
      if (!streamRes.ok || !streamRes.body) {
        let detail = "LENORY couldn't respond to that message. Please try again.";
        try {
          const j = await streamRes.clone().json();
          if (j?.message) detail = j.message;
          if (j?.code === "LANE_UNAVAILABLE") detail = j.message || detail;
        } catch {}
        toast({ title: "Message failed", description: detail, variant: "destructive" });
        setIsLoading(false);
        setChatAction(null);
        setOptimisticMessages((prev) => prev.filter((m) => m.id !== localUserId && m.id !== localAssistantId));
        setStreamingContent("");
        return;
      }

      const reader = streamRes.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finalSources: any = null;
      let streamErrored = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() || "";
        for (const part of parts) {
          if (!part.startsWith("data: ")) continue;
          try {
            const evt = JSON.parse(part.slice(6));
            if (evt.type === "images") {
              setStreamImages((prev) => [...prev, ...evt.images]);
              // Local-first: persist Actions screenshots on device (not Supabase)
              for (const img of evt.images || []) {
                const b64 = img.base64 || (typeof img.url === "string" && img.url.startsWith("data:") ? img.url : null);
                const taskId = img.taskId || browserTaskId || "chat";
                if (b64 && (img.storeLocally || img.taskId)) {
                  saveScreenshotFromBase64(taskId, b64, img.mimeType || "image/png", img.title).catch(() => {});
                }
              }
            }
            else if (evt.type === "token" && typeof evt.token === "string") {
              if (!clientPerfRef.current.firstToken) {
                clientPerfRef.current.firstToken = Date.now();
                // firstPaint approximates first React commit after first token
                requestAnimationFrame(() => {
                  if (!clientPerfRef.current.firstPaint) clientPerfRef.current.firstPaint = Date.now();
                });
              }
              setStreamingContent((prev) => prev + evt.token);
              setOptimisticMessages((prev) => prev.map((m) => m.id === localAssistantId ? { ...m, content: (m.content || "") + evt.token } : m));
              setChatAction("writing");
            }
            else if (evt.type === "perf") {
              try {
                const c = clientPerfRef.current;
                const merged = {
                  ...evt.timings,
                  clientFirstTokenReceived: c.firstToken ?? null,
                  clientFirstPaint: c.firstPaint ?? null,
                  clientSubmitToFirstTokenMs: c.firstToken && c.submitted ? c.firstToken - c.submitted : null,
                };
                if (typeof console !== "undefined" && console.info) {
                  console.info("[lenory-perf]", evt.requestId || clientRequestIdRef.current, merged);
                }
              } catch {}
            }
            else if (evt.type === "status") {
              setChatAction(evt.status);
              let displayDetail = evt.detail;
              if (typeof evt.detail === "string" && evt.detail.startsWith("LENORY_BROWSER_PROGRESS:")) {
                try {
                  const progress = JSON.parse(evt.detail.slice("LENORY_BROWSER_PROGRESS:".length));
                  displayDetail = progress?.detail || "LENORY browser workflow is running.";
                  if (progress?.taskId) {
                    setBrowserTaskId(progress.taskId);
                    const terminal = ["completed", "failed", "cancelled"].includes(progress.status);
                    setBrowserWorkspaceReadOnly(terminal || progress.status !== "awaiting_human");
                    if (progress.liveViewUrl) setBrowserLiveViewUrl(progress.liveViewUrl);
                    setBrowserWorkspaceOpen(true);
                  }
                } catch { displayDetail = "LENORY browser workflow is running."; }
              }
              setChatSteps((prev) => (prev.length && prev[prev.length - 1].status === evt.status && prev[prev.length - 1].detail === displayDetail ? prev : [...prev, { status: evt.status, detail: displayDetail }].slice(-12)));
            }
            else if (evt.type === "done") {
              finalSources = evt.sources || null;
              if (evt.message) {
                setStreamingContent(evt.message);
                setOptimisticMessages((prev) => prev.map((m) => m.id === localAssistantId ? { ...m, content: evt.message } : m));
              }
              if (evt.artifacts?.length) { setLatestArtifacts(evt.artifacts); (window as any).__lenoryPendingArtifacts = evt.artifacts; }
              (window as any).__lenoryLastStreamDone = evt;
              try {
                const tools = [
                  ...(Array.isArray(evt.toolsUsed) ? evt.toolsUsed : []),
                  ...(Array.isArray(evt.toolResults) ? evt.toolResults : []),
                ];
                for (const tr of tools) {
                  if (tr?.success === false || tr?.result?.success === false) continue;
                  // Only browser tools may attach the preview; other tools (documents,
                  // exports, ...) can also carry a taskId and must not open it.
                  const toolName = String(tr?.tool || tr?.name || tr?.result?.tool || "");
                  if (!/^browser/i.test(toolName)) continue;
                  const candidates = [tr?.data, tr?.result?.data, tr?.result, tr];
                  const d = candidates.find((candidate) => candidate?.taskId);
                  // A finished one-shot read has no live session; don't open a dead preview.
                  if (d && ["completed", "failed", "cancelled", "timed_out"].includes(String(d.status || ""))) continue;
                  if (d?.taskId) {
                    setBrowserTaskId(String(d.taskId));
                    setBrowserWorkspaceReadOnly(false);
                    if (d.liveViewUrl) setBrowserLiveViewUrl(d.liveViewUrl);
                    setBrowserWorkspaceOpen(true);
                    break;
                  }
                }
              } catch {}
            }
            else if (evt.type === "error") {
              streamErrored = true;
              toast({ title: "Message failed", description: evt.message || "Something went wrong.", variant: "destructive" });
            }
          } catch {}
        }
      }

      setChatAction(null);
      if (streamErrored) {
        setIsLoading(false);
        setOptimisticMessages((prev) => prev.filter((m) => m.id !== localUserId && m.id !== localAssistantId));
        setStreamingContent("");
        return;
      }

      setLatestSources(finalSources);
      // Show finished answer immediately (don't wait only on refetch)
      try {
        const doneEvt = (window as any).__lenoryLastStreamDone;
        if (doneEvt?.message || doneEvt?.artifacts) {
          if (doneEvt.artifacts) setLatestArtifacts(doneEvt.artifacts);
        }
        (window as any).__lenoryLastStreamDone = null;
      } catch {}
      await refetchMessages();
      setOptimisticMessages([]);
      setStreamingContent("");
      queryClient.invalidateQueries({ queryKey: ["/api/chat/sessions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/user/credits"] });
    } catch (err: any) {
      if (err?.name === "AbortError") toast({ title: "Stopped", description: "You stopped this request." });
      else toast({ title: "Error", description: "Failed to send message", variant: "destructive" });
      setOptimisticMessages((prev) => prev.filter((m) => m.id !== localUserId && m.id !== localAssistantId));
      setStreamingContent("");
    } finally {
      abortRef.current = null;
      sendLockRef.current = false;
      setIsLoading(false);
      setChatAction(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSendMessage(); }
  };

  const handleBrowserPageChange = async (snapshot: {
    taskId: string; url: string; title: string; text: string;
    fields: Array<{ type: string; name: string; id: string; placeholder: string; label: string; sensitive: boolean; value?: string }>;
  }) => {
    if (isLoading || !snapshot.taskId || snapshot.taskId !== browserTaskId) return;
    const visibleFields = snapshot.fields.slice(0, 20).map((field) => ({
      type: field.type, name: field.name, id: field.id,
      placeholder: field.placeholder, label: field.label,
      sensitive: field.sensitive,
      ...(field.sensitive ? {} : { value: field.value || "" }),
    }));
    const continuation = [
      "LENORY_BROWSER_AUTO_CONTINUE",
      "The user changed the page in the live Browser Workspace. Continue the existing user-authorized task automatically; do not ask the user to repeat the request.",
      `Existing browser task ID: ${snapshot.taskId}`,
      `Current page URL: ${snapshot.url}`,
      `Page title: ${snapshot.title}`,
      `Visible page text: ${snapshot.text.slice(0, 3500)}`,
      `Visible form fields (sensitive values are deliberately omitted): ${JSON.stringify(visibleFields)}`,
      "Use the existing browser task/session only. Do not create a second browser session. First call browser_resume with this taskId to resume the user handoff, then continue safe navigation and fill ordinary fields only when the user's requested values are known. Never fill or read passwords, OTPs, payment/card data, PINs, or security answers. Do not click a final purchase, payment, transfer, delete, or irreversible confirmation; leave those to the user.",
    ].join("\n\n");
    await handleSendMessage(continuation);
  };

  const downloadAssistantArtifact = async (art: {
    url?: string;
    name?: string;
    mimeType?: string;
    dataBase64?: string;
  }) => {
    const fileName = art.name || "lenory-file";
    try {
      // 1) Inline base64 (most reliable — no extra request)
      if (art.dataBase64) {
        const bin = atob(art.dataBase64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const blob = new Blob([bytes], { type: art.mimeType || "application/octet-stream" });
        const obj = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = obj;
        a.download = fileName;
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(obj), 1500);
        toast({ title: "Download started", description: fileName });
        return;
      }

      if (art.url?.startsWith("data:")) {
        const a = document.createElement("a");
        a.href = art.url;
        a.download = fileName;
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        a.remove();
        toast({ title: "Download started", description: fileName });
        return;
      }
      if (!art.url) throw new Error("No file URL");

      // 2) Authenticated API artifact
      const isApi =
        art.url.startsWith("/api/assistant/artifacts/") ||
        art.url.includes("/api/assistant/artifacts/");
      if (isApi) {
        const path = art.url.startsWith("http")
          ? new URL(art.url).pathname
          : art.url;
        const headers = await getAuthHeaders();
        let res = await fetch(path, { headers, credentials: "include" });
        if (!res.ok && (art as any).fallbackUrl) {
          res = await fetch((art as any).fallbackUrl, { mode: "cors" });
        }
        if (!res.ok) {
          throw new Error(res.status === 404 ? "This file is no longer available. Ask LENORY to create it again." : `Download failed (${res.status})`);
        }
        const blob = await res.blob();
        const obj = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = obj;
        a.download = fileName;
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(obj), 1500);
        toast({ title: "Download started", description: fileName });
        return;
      }

      // 3) Public URL (Supabase etc.) — force download via blob when possible
      const res = await fetch(art.url, { mode: "cors" });
      if (res.ok) {
        const blob = await res.blob();
        const obj = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = obj;
        a.download = fileName;
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(obj), 1500);
        toast({ title: "Download started", description: fileName });
        return;
      }
      // Fallback open
      window.open(art.url, "_blank", "noopener,noreferrer");
    } catch (e: any) {
      console.error("download failed", e);
      toast({ title: "Download failed", description: e?.message || "Try again", variant: "destructive" });
    }
  };

  // Expose for markdown link buttons (must not navigate / reload)
  useEffect(() => {
    (window as any).__lenoryDownloadArtifact = downloadAssistantArtifact;
    return () => {
      try { delete (window as any).__lenoryDownloadArtifact; } catch {}
    };
  });

  const copyMessage = async (content: string, msgId: string) => {

    await navigator.clipboard.writeText(content);
    setCopiedMsgId(msgId);
    setTimeout(() => setCopiedMsgId(null), 2000);
  };

  // ─── Values needed before the auth guard below (userPlan is needed by the
  // model-default effect, which itself must run before any early return —
  // ALL hooks must be called unconditionally on every render, never after a
  // conditional return, or React throws and unmounts the whole page) ────────
  const isAdmin = (user as any)?.email === "felixahuruonye@gmail.com";
  const userPlan: "free" | "pro" | "premium" = isAdmin ? "premium" : ((user as any)?.subscriptionTier || "free");

  // Sets the model selector to what a user on this tier would actually use,
  // the first time we know their real tier — never overrides a manual pick.
  // Free → Vision (Ultra/Fast are locked). Pro → Fast (Ultra is locked, but
  // Fast is their real "main" model, not a fallback). Premium/admin → Ultra.
  useEffect(() => {
    if (authLoading || userPickedModelRef.current || !aiStatus.profile) return;
    const m = AI_MODELS.find((x) => x.id === `lenory-${aiStatus.profile!.lane}`);
    if (m) setSelectedModel(m);
  }, [authLoading, aiStatus.profile?.lane]);
  useEffect(() => {
    if (authLoading || !user || paymentSyncedRef.current) return;
    paymentSyncedRef.current = true;
    apiRequest("POST", "/api/payments/sync", {}).then((r) => r.json()).then(async (d) => {
      if (d?.applied) { await refetchUser?.(); queryClient.invalidateQueries({ queryKey: ["/api/ai/status"] }); toast({ title: "Plan activated", description: `You're now on the ${d.applied} plan.` }); }
    }).catch(() => {});
  }, [authLoading, user]);

  // ─── Auth guard ───────────────────────────────────────────────────────────
  if (authLoading || !user) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center animate-pulse">
            <Brain className="w-7 h-7 text-primary" />
          </div>
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
        </div>
      </div>
    );
  }

  const userName = (user as any)?.firstName || (user as any)?.email?.split("@")[0] || "there";
  const credits = creditsData?.credits ?? 20;

  const getModelLock = (modelId: string): string | null => {
    const allowed = aiStatus.profile?.allowed;
    if (!allowed) return null;
    const lane = modelId.replace("lenory-", "") as any;
    if (allowed.includes(lane)) return null;
    return lane === "ultra" ? "Requires Premium" : "Requires Pro";
  };

  const quickSuggestions = [
    { icon: Code, label: "Code", prompt: "Help me write code for " },
    { icon: BookOpen, label: "Learn", prompt: "Teach me about " },
    { icon: Globe, label: "Research", prompt: "Research and explain " },
    { icon: Lightbulb, label: "Ideas", prompt: "Give me creative ideas for " },
  ];

  // ─── JSX ──────────────────────────────────────────────────────────────────
  return (
    <div className="h-screen bg-background flex overflow-hidden">
      {/* ── Sidebar ── */}
      <div className={`${sidebarOpen ? "w-64" : "w-0"} flex-shrink-0 transition-all duration-300 border-r border-border flex flex-col overflow-hidden bg-background/80 backdrop-blur-xl`}>
        <div className="p-3 border-b border-border flex-shrink-0 space-y-1">
          <button
            type="button"
            onClick={() => setHistoryTab("all")}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-full text-sm font-medium bg-muted/80 text-foreground"
            data-testid="nav-sidebar-chats"
          >
            <MessageSquare className="w-4 h-4 shrink-0" />
            Chats
          </button>
          <button
            type="button"
            onClick={() => { setSidebarOpen(false); setLocation("/workspace"); }}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            data-testid="nav-sidebar-projects"
          >
            <FolderOpen className="w-4 h-4 shrink-0" />
            Projects
          </button>
          <button
            type="button"
            onClick={() => { setSidebarOpen(false); setLocation("/website-generator"); }}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            data-testid="nav-sidebar-code"
          >
            <Code2 className="w-4 h-4 shrink-0" />
            Code
          </button>
          <button
            type="button"
            onClick={() => { setSidebarOpen(false); setLocation("/artifacts"); }}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            data-testid="nav-sidebar-artifacts"
          >
            <FileStack className="w-4 h-4 shrink-0" />
            Artifacts
          </button>
          <Button onClick={createNewChat} className="w-full mt-1" size="sm" data-testid="button-new-chat">
            <Plus className="w-4 h-4 mr-2" />
            New chat
          </Button>
        </div>

        <div className="px-3 pt-3 pb-1 flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Recents</p>
          <button
            type="button"
            className="text-[11px] text-primary font-medium shrink-0"
            onClick={() => setHistoryTab(historyTab === "manage" ? "all" : "manage")}
            data-testid="tab-history-manage"
          >
            {historyTab === "manage" ? "Done" : "Manage"}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {historyTab === "all" ? (
            sessions.length === 0
              ? <p className="text-xs text-muted-foreground text-center py-6">No chats yet</p>
              : sessions.map(session => (
                  <div key={session.id} className={`flex items-center gap-1.5 p-2 rounded-lg cursor-pointer transition-colors group ${currentSessionId === session.id ? "bg-primary/15 text-primary" : "hover:bg-muted/60"}`}>
                    {renamingSessionId === session.id ? (
                      <input
                        autoFocus
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onBlur={() => submitRename(session.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") submitRename(session.id);
                          if (e.key === "Escape") setRenamingSessionId(null);
                        }}
                        className="flex-1 min-w-0 text-xs font-medium bg-transparent border border-primary/40 rounded px-1 py-0.5 outline-none"
                        data-testid={`input-rename-${session.id}`}
                      />
                    ) : (
                      <div className="flex-1 min-w-0 flex items-center gap-1" onClick={() => switchToSession(session.id)}>
                        {(session as any).isBookmarked && <Pin className="w-3 h-3 shrink-0 text-primary fill-primary" />}
                        <p className="text-xs truncate font-medium" data-testid={`button-session-${session.id}`}>{session.title}</p>
                      </div>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          onClick={(e) => e.stopPropagation()}
                          className="opacity-0 group-hover:opacity-100 p-1 hover:bg-muted rounded transition-all flex-shrink-0"
                          data-testid={`button-menu-${session.id}`}
                        >
                          <MoreVertical className="w-3.5 h-3.5" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => startRename(session)}>
                          <Pencil className="w-3.5 h-3.5 mr-2" /> Rename
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => togglePinChat(session)}>
                          {(session as any).isBookmarked
                            ? <><PinOff className="w-3.5 h-3.5 mr-2" /> Unpin</>
                            : <><Pin className="w-3.5 h-3.5 mr-2" /> Pin to top</>}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => { if (window.confirm("Delete " + session.title + "?")) deleteChat(session.id); }}
                          className="text-destructive focus:text-destructive"
                        >
                          <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                ))
          ) : (
            <>
              {sessions.length > 0 && (
                <button onClick={toggleSelectAll} className="w-full flex items-center gap-2 p-2 rounded hover:bg-muted text-xs font-semibold mb-1" data-testid="button-select-all-chats">
                  {selectedChatsForDelete.size === sessions.length ? <CheckSquare className="w-4 h-4 text-primary" /> : <Square className="w-4 h-4 text-muted-foreground" />}
                  {selectedChatsForDelete.size > 0 ? `${selectedChatsForDelete.size} selected` : "Select All"}
                </button>
              )}
              {sessions.map(session => (
                <div key={session.id} className="flex items-center gap-2 p-2 rounded hover:bg-muted cursor-pointer" onClick={() => toggleChatSelection(session.id)}>
                  {selectedChatsForDelete.has(session.id) ? <CheckSquare className="w-4 h-4 text-primary flex-shrink-0" /> : <Square className="w-4 h-4 text-muted-foreground flex-shrink-0" />}
                  <span className="text-xs truncate">{session.title}</span>
                </div>
              ))}
              {selectedChatsForDelete.size > 0 && (
                <button onClick={bulkDeleteChats} className="w-full mt-2 flex items-center justify-center gap-2 p-2 rounded bg-destructive/15 text-destructive hover:bg-destructive/25 text-xs font-semibold" data-testid="button-bulk-delete-chats">
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete {selectedChatsForDelete.size}
                </button>
              )}
            </>
          )}
        </div>

        {/* Credits in sidebar */}
        {creditsData && (
          <div className="p-3 border-t border-border flex-shrink-0">
            <div className="rounded-lg bg-muted/40 p-2.5">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs text-muted-foreground">AI Credits</span>
                <span className={`text-xs font-bold ${credits <= 5 ? "text-amber-400" : "text-primary"}`}>{credits}</span>
              </div>
              <div className="h-1 rounded-full bg-muted overflow-hidden">
                <div className={`h-full rounded-full transition-all ${credits <= 5 ? "bg-amber-500" : "bg-primary"}`} style={{ width: `${Math.min(100, credits)}%` }} />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── Main area ── */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Header */}
        <header className="h-14 flex items-center justify-between px-3 bg-background/80 backdrop-blur-sm flex-shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <Button variant="ghost" size="icon" className="shrink-0" onClick={() => setLocation("/dashboard")} aria-label="Back to dashboard" data-testid="button-back-dashboard">
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <Button variant="ghost" size="icon" className="shrink-0" onClick={() => setSidebarOpen(!sidebarOpen)} data-testid="button-toggle-sidebar">
              {sidebarOpen ? <ChevronLeft className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </Button>
            <div className="flex items-center gap-1.5 min-w-0">
              <Brain className="w-6 h-6 text-primary shrink-0" />
              <span className="font-bold text-sm truncate">LENORY</span>
              {isAdmin && <span className="text-[9px] font-bold bg-primary/20 text-primary px-1.5 py-0.5 rounded uppercase shrink-0">Admin</span>}
            </div>
          </div>

          <div className={`flex items-center gap-1.5 transition-all duration-200 ${headerIconsVisible ? "opacity-100 translate-x-0" : "opacity-0 translate-x-2 pointer-events-none"}`}>
            <Button
              variant="ghost"
              size="icon"
              title="New chat"
              aria-label="New chat"
              data-testid="button-new-chat-header"
              onClick={() => void createNewChat()}
            >
              <Plus className="w-5 h-5" />
            </Button>
            <ThemeToggle />
          </div>
        </header>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden" onScroll={handleMessagesScroll} onClick={() => setHeaderIconsVisible(true)}>
          <div className="max-w-3xl mx-auto px-4 py-6 min-h-full flex flex-col">

            {/* Empty state — Claude-like */}
            {messages.length === 0 && !searchResults && !isLoading && (
              <div className="flex-1 flex flex-col items-center justify-center text-center gap-6 py-12">
                <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center">
                  <Brain className="w-9 h-9 text-primary" />
                </div>
                <div>
                  <h1 className="text-3xl font-bold mb-2">
                    Hello, {userName}
                  </h1>
                  <p className="text-muted-foreground text-base">
                    I'm LENORY — your advanced AI. What can I help you with?
                  </p>
                </div>

                {/* Quick suggestion pills */}
                <div className="flex flex-wrap items-center justify-center gap-2 max-w-sm">
                  {quickSuggestions.map(s => (
                    <button
                      key={s.label}
                      onClick={() => { setMessage(s.prompt); setTimeout(() => textareaRef.current?.focus(), 50); }}
                      className="flex items-center gap-2 px-4 py-2 rounded-full border border-border bg-card hover-elevate text-sm font-medium transition-all"
                      data-testid={`suggestion-${s.label.toLowerCase()}`}
                    >
                      <s.icon className="w-4 h-4 text-muted-foreground" />
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Search results */}
            {searchResults && (
              <div className="mb-6 rounded-xl border border-blue-500/30 bg-blue-950/20 p-5">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <Search className="w-4 h-4 text-blue-400" />
                    <h3 className="font-semibold text-sm">Search Results</h3>
                    <span className="text-xs text-blue-400">{searchResults.results?.length || 0} results</span>
                  </div>
                  <button onClick={() => setSearchResults(null)} className="text-muted-foreground hover:text-foreground" data-testid="button-close-search">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {searchResults.summary && (
                  <p className="text-sm mb-4 p-3 bg-muted/30 rounded-lg"><strong>Summary:</strong> {searchResults.summary}</p>
                )}
                <div className="space-y-2">
                  {(searchResults.results || []).map((r: any, i: number) => (
                    <a key={i} href={r.link} target="_blank" rel="noopener noreferrer"
                      className="flex items-start gap-3 p-3 rounded-lg bg-muted/20 hover:bg-muted/40 transition-colors group"
                      data-testid={`search-result-${i}`}
                    >
                      <ExternalLink className="w-4 h-4 text-blue-400 flex-shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="font-medium text-sm truncate group-hover:text-blue-400 transition-colors">{r.title}</p>
                        <p className="text-xs text-blue-400 mb-0.5">{r.source}</p>
                        <p className="text-xs text-muted-foreground line-clamp-2">{r.snippet}</p>
                      </div>
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* Credit alert in chat */}
            {showCreditAlert && (
              <CreditAlert
                credits={credits}
                onUpgrade={() => { setShowCreditAlert(false); setLocation("/pricing"); }}
                onDismiss={() => setShowCreditAlert(false)}
              />
            )}

            {/* Live voice call UI is now global (VoiceOrb, rendered at the
                app root) so it survives navigating between chat sessions —
                see VoiceCallContext. Nothing rendered here anymore. */}

            {/* Messages */}
            {messages.length > 0 && (
              <div className="flex-1 space-y-6">
                {messages.map(msg => (
                  <div key={msg.id} className={`flex gap-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`} data-testid={`message-${msg.role}-${msg.id}`}>
                    {msg.role === "assistant" && (
                      <div className="flex-shrink-0 mt-1">
                        <div className="w-7 h-7 rounded-full bg-primary/10 flex items-center justify-center">
                          <Brain className="w-4 h-4 text-primary" />
                        </div>
                      </div>
                    )}
                    <div className={`group relative ${msg.role === "user" ? "max-w-xl" : "flex-1 min-w-0"}`} data-testid={`card-message-${msg.id}`}>
                      {msg.role === "user" ? (
                        <div className="rounded-2xl rounded-tr-sm bg-primary text-primary-foreground px-4 py-3 text-sm">
                          {(msg.attachments?.confirmations || []).map((c: any) => <DeleteConfirmCard key={c.token} c={c} />)}
                          {(msg.attachments?.images || msg.images || []).map((img: any, idx: number) => (
                            <div key={idx} className="mb-3 rounded-lg overflow-hidden">
                              <button type="button" onClick={() => setSelectedChatImage({ url: img.url, title: img.title || "Image" })} className="block w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg" aria-label={`View ${img.title || "image"} full screen`} data-testid="button-open-chat-image">
                                <img src={img.url} alt={img.title || "Image"} className="w-full h-auto max-h-64 object-contain rounded-lg" loading="lazy" />
                              </button>
                            </div>
                          ))}
                          <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                        </div>
                      ) : (
                        <div className="text-sm">
                          {Array.isArray(msg.attachments?.artifacts) && msg.attachments.artifacts.length > 0 && (
                            <div className="mb-4 space-y-2">
                              {msg.attachments.artifacts.map((art: any, idx: number) => (
                                <button
                                  type="button"
                                  key={art.id || idx}
                                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); downloadAssistantArtifact(art); }}
                                  className="w-full flex items-center gap-3 rounded-xl border-2 border-primary/40 bg-primary/10 px-3 py-3 hover:bg-primary/20 transition cursor-pointer text-left"
                                  data-testid={`artifact-download-${idx}`}
                                >
                                  <div className="w-11 h-11 rounded-lg bg-primary text-primary-foreground flex items-center justify-center text-xs font-bold uppercase shrink-0">
                                    {(art.format || art.name?.split(".").pop() || "file").slice(0, 4)}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-sm font-semibold truncate">{art.name || "Download file"}</p>
                                    <p className="text-xs text-muted-foreground">
                                      {art.size ? `${Math.max(1, Math.round(art.size / 1024))} KB` : "File"} · tap to save to your device
                                    </p>
                                  </div>
                                  <span className="text-xs font-bold text-primary shrink-0 px-2 py-1 rounded-md bg-primary/20">Download</span>
                                </button>
                              ))}
                            </div>
                          )}
                          {(msg.attachments?.images || msg.images || []).map((img: any, idx: number) => (
                            <div key={idx} className="mb-3 rounded-lg overflow-hidden">
                              <button type="button" onClick={() => setSelectedChatImage({ url: img.url, title: img.title || "Image" })} className="block w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg" aria-label={`View ${img.title || "image"} full screen`} data-testid="button-open-chat-image">
                                <img src={img.url} alt={img.title || "Image"} className="w-full h-auto max-h-80 object-contain rounded-lg" loading="lazy" />
                              </button>
                            </div>
                          ))}
                          <ResponseRenderer content={msg.content || ""} streaming={isLoading && messages[messages.length - 1]?.id === msg.id} onImageClick={(url, title) => setSelectedChatImage({ url, title: title || "Image" })} onAction={(action) => {
                              if (action.type === "form_submit") {
                                const lines = Object.entries(action.values).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`);
                                toast({ title: action.title || "Form submitted", description: lines.slice(0, 4).join(" · ") + (lines.length > 4 ? "…" : "") });
                              }
                            }} />
                          {/* Message actions */}
                          <div className="flex items-center gap-2 mt-2 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button
                              onClick={() => copyMessage(msg.content, msg.id)}
                              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded-md hover:bg-muted transition-colors"
                              data-testid={`button-copy-msg-${msg.id}`}
                            >
                              {copiedMsgId === msg.id ? <Check className="w-3 h-3 text-green-400" /> : <Copy className="w-3 h-3" />}
                              <span>{copiedMsgId === msg.id ? "Copied" : "Copy"}</span>
                            </button>
                            <button
                              onClick={() => {
                                if (playingMessageId === msg.id) { stop(); setPlayingMessageId(null); }
                                else { if (playingMessageId) stop(); setPlayingMessageId(msg.id); speak(msg.content); }
                              }}
                              className={`flex items-center gap-1 text-xs px-2 py-1 rounded-md transition-colors ${
                                playingMessageId === msg.id ? "text-primary bg-primary/10" : "text-muted-foreground hover:text-foreground hover:bg-muted"
                              }`}
                              data-testid={`button-speak-${msg.id}`}
                            >
                              {playingMessageId === msg.id ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                              <span>{playingMessageId === msg.id ? "Stop" : "Read"}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                    {msg.role === "user" && (
                      <div className="flex-shrink-0 mt-1">
                        <div className="w-7 h-7 rounded-full bg-primary flex items-center justify-center">
                          <UserIcon className="w-4 h-4 text-primary-foreground" />
                        </div>
                      </div>
                    )}
                  </div>
                ))}

                {latestArtifacts && latestArtifacts.length > 0 && !isLoading && (
                  <div className="pl-10 -mt-1 mb-2 space-y-2 max-w-lg">
                    {latestArtifacts.map((art: any, i: number) => (
                      <a key={art.id || i} href={art.url} onClick={(e) => { e.preventDefault(); downloadAssistantArtifact(art); }}
                        className="flex items-center gap-3 rounded-xl border bg-card px-3 py-2 hover:bg-muted/50 cursor-pointer">
                        <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center text-[10px] font-bold text-primary uppercase">{(art.format || "file").slice(0, 4)}</div>
                        <div className="min-w-0"><p className="text-sm font-medium truncate">{art.name}</p><p className="text-xs text-muted-foreground">Download file</p></div>
                      </a>
                    ))}
                  </div>
                )}
                {/* Web search sources for the latest response */}
                {latestSources && latestSources.length > 0 && !isLoading && (
                  <div className="flex flex-wrap gap-2 pl-10 -mt-2">
                    {latestSources.map((src, i) => (
                      <button
                        key={i}
                        onClick={() => setOpenSource(src)}
                        className="flex items-center gap-1.5 text-xs bg-muted hover:bg-muted/70 rounded-full px-3 py-1.5 max-w-[220px]"
                        data-testid={`search-source-${i}`}
                      >
                        <img
                          src={`https://www.google.com/s2/favicons?domain=${new URL(src.link).hostname}&sz=32`}
                          className="w-3.5 h-3.5 rounded-sm flex-shrink-0"
                          alt=""
                        />
                        <span className="truncate">{src.title}</span>
                        <ChevronRight className="w-3 h-3 flex-shrink-0 text-muted-foreground" />
                      </button>
                    ))}
                  </div>
                )}

                {/* Live streaming file-analysis bubble — matches the normal
                    assistant message styling, but shows text as it arrives */}
                {streamingAnalysis !== null && (
                  <div className="flex gap-3 justify-start" data-testid="message-streaming-analysis">
                    <div className="flex-shrink-0 mt-1">
                      <div className="w-7 h-7 rounded-full bg-primary/10 flex items-center justify-center">
                        <Brain className="w-4 h-4 text-primary" />
                      </div>
                    </div>
                    <div className="flex-1 min-w-0">
                      {streamingAnalysis ? <ResponseRenderer content={streamingAnalysis} streaming /> : <TypingIndicator action="reading_file" />}
                    </div>
                  </div>
                )}

                {/* Writing / typing indicator */}
                {isLoading && streamingAnalysis === null && !streamingContent && <TypingIndicator action={chatAction} steps={chatSteps} startedAt={workStartedAt} />}

                <div ref={messagesEndRef} />
              </div>
            )}

            {/* Loading when no messages yet */}
            {messages.length === 0 && isLoading && (
              <div className="flex-1 flex flex-col gap-6">
                <TypingIndicator />
                <div ref={messagesEndRef} />
              </div>
            )}
          </div>
        </div>

        {/* ── Input Area ── */}
        <div className="flex-shrink-0 px-4 pb-4 pt-2 bg-background/90 backdrop-blur-sm">
          <div className="max-w-3xl mx-auto">

            {/* Plus menu popup */}
            {showPlusMenu && (
              <div className="mb-3 p-4 bg-card rounded-2xl border border-border shadow-xl">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-sm font-semibold">Attach or Create</span>
                  <button onClick={() => setShowPlusMenu(false)} className="text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  {[
                    { icon: Camera, label: "Camera", color: "text-blue-400 bg-blue-500/10", action: () => cameraInputRef.current?.click() },
                    { icon: Image, label: "Photos", color: "text-green-400 bg-green-500/10", action: () => { if (fileInputRef.current) { fileInputRef.current.accept = "image/*"; fileInputRef.current.click(); } } },
                    { icon: FileText, label: "Files", color: "text-orange-400 bg-orange-500/10", action: () => { if (fileInputRef.current) { fileInputRef.current.accept = "*/*"; fileInputRef.current.click(); } } },
                    { icon: BookOpen, label: "My Notes", color: "text-purple-300 bg-purple-400/10", action: () => { setShowPlusMenu(false); setLocation("/notes"); } },
                    { icon: BookOpen, label: "Courses", color: "text-amber-400 bg-amber-500/10", action: () => { setShowPlusMenu(false); setLocation("/courses"); } },
                  ].map(item => (
                    <button key={item.label} onClick={item.action}
                      className="flex flex-col items-center gap-1.5 p-2.5 rounded-xl hover-elevate transition-all"
                      data-testid={`plus-menu-${item.label.toLowerCase().replace(/\s+/g, "-")}`}
                    >
                      <div className={`p-2.5 rounded-xl ${item.color}`}><item.icon className="w-5 h-5" /></div>
                      <span className="text-xs text-muted-foreground font-medium leading-tight text-center">{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Advanced mode indicator */}
            {advancedMode && (
              <div className="flex items-center gap-2 px-3 py-2 mb-2 bg-cyan-500/10 border border-cyan-500/30 rounded-xl">
                <Code className="w-4 h-4 text-cyan-400 flex-shrink-0" />
                <span className="text-xs text-cyan-300 flex-1">Advanced mode — deep technical & coding responses with DeepSeek</span>
                <button onClick={() => setAdvancedMode(false)} className="text-cyan-400 hover:text-cyan-200" data-testid="button-close-advanced-mode"><X className="w-3.5 h-3.5" /></button>
              </div>
            )}

            {/* Video mode indicator */}
            {videoMode && (
              <div className="flex items-center gap-2 px-3 py-2 mb-2 bg-purple-500/10 border border-purple-500/30 rounded-xl">
                <Film className="w-4 h-4 text-purple-400 flex-shrink-0" />
                <span className="text-xs text-purple-300 flex-1">Video generation mode — describe what you want to see</span>
                <button onClick={() => { setVideoMode(false); setMessage(""); }} className="text-purple-400 hover:text-purple-200"><X className="w-3.5 h-3.5" /></button>
              </div>
            )}

            {/* Attached files preview chips */}
            {pendingFiles.length > 0 && (
              <div className="flex flex-wrap gap-2 px-3 py-2 mb-2 bg-muted border border-border rounded-xl">
                {pendingFiles.map(pf => (
                  <div
                    key={pf.id}
                    className={`relative flex items-center gap-1.5 border rounded-lg pl-1.5 pr-6 py-1 max-w-[min(100%,220px)] ${pf.status === "error" ? "bg-destructive/10 border-destructive/40" : "bg-background border-border"}`}
                    data-testid={`chip-file-${pf.id}`}
                  >
                    <button
                      type="button"
                      className="flex items-center gap-1.5 min-w-0 text-left"
                      onClick={() => {
                        if (pf.status === "ready") setPreviewPending({ id: pf.id, file: pf.file, previewUrl: pf.previewUrl });
                      }}
                      title={pf.status === "ready" ? "Tap to preview" : pf.status === "loading" ? "Loading…" : "Failed to load"}
                    >
                      {pf.status === "loading" ? (
                        <Loader2 className="w-5 h-5 animate-spin text-muted-foreground flex-shrink-0" />
                      ) : pf.previewUrl && pf.file.type.startsWith("image/") ? (
                        <img src={pf.previewUrl} alt={pf.file.name} className="w-7 h-7 rounded object-cover flex-shrink-0" />
                      ) : pf.previewUrl && pf.file.type.startsWith("video/") ? (
                        <video src={pf.previewUrl} className="w-7 h-7 rounded object-cover flex-shrink-0" muted playsInline />
                      ) : (
                        <FileText className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                      )}
                      <span className="text-xs max-w-[100px] truncate">{pf.file.name}</span>
                    </button>
                    <button
                      onClick={() => removePendingFile(pf.id)}
                      className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      data-testid={`button-remove-file-${pf.id}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Long paste → file chip, Claude-style */}
            {pastedFile && (
              <div className="flex items-center gap-2 px-3 py-2 mb-2 bg-muted border border-border rounded-xl">
                <FileText className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                <span className="text-xs flex-1 truncate">{pastedFile.name} — will be processed as an attachment (12 credits)</span>
                <button onClick={() => setPastedFile(null)} className="text-muted-foreground hover:text-foreground" data-testid="button-remove-pasted-file"><X className="w-3.5 h-3.5" /></button>
              </div>
            )}

            {/* Folder-scoped chat: banner + beginner-friendly shortcut buttons */}
            {activeFolder && (
              <div className="mb-2">
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-2 px-1">
                  <FolderOpen className="w-3.5 h-3.5" />
                  Chatting about <span className="font-medium text-foreground">{activeFolder.name}</span> — answers come only from this folder's files
                </div>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  <Button
                    size="sm" variant="outline" className="gap-1.5 flex-shrink-0 rounded-full"
                    disabled={folderActionPending}
                    onClick={() => folderQuizMutation.mutate()}
                    data-testid="button-folder-quiz-shortcut"
                  >
                    {folderQuizMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                    Quiz me
                  </Button>
                  <Button
                    size="sm" variant="outline" className="gap-1.5 flex-shrink-0 rounded-full"
                    disabled={folderActionPending}
                    onClick={() => folderFlashcardsMutation.mutate()}
                    data-testid="button-folder-flashcards-shortcut"
                  >
                    {folderFlashcardsMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Layers className="w-3.5 h-3.5" />}
                    Flashcards
                  </Button>
                  <Button
                    size="sm" variant="outline" className="gap-1.5 flex-shrink-0 rounded-full"
                    disabled={folderActionPending}
                    onClick={() => folderSummaryMutation.mutate()}
                    data-testid="button-folder-summary-shortcut"
                  >
                    {folderSummaryMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
                    Summarize
                  </Button>
                </div>
              </div>
            )}

            {showBrowserButton && (
              <div className="flex justify-center mb-2">
                <button
                  type="button"
                  className="rounded-full border border-primary/40 bg-background shadow px-4 py-1.5 text-sm font-semibold hover:bg-primary/10 transition-colors"
                  onClick={() => setBrowserWorkspaceOpen((v) => !v)}
                  title="Browser Preview"
                  data-testid="button-browser-preview"
                >
                  {browserBtnLabel}
                </button>
              </div>
            )}

            {/* Main input card — Claude style */}
            <div className={`rounded-2xl border transition-all ${
              isListening ? "border-red-500/60 bg-red-500/5 shadow-red-500/10 shadow-lg" :
              videoMode ? "border-purple-500/40 bg-purple-500/5" :
              "border-border bg-card shadow-sm hover:shadow-md"
            }`}>

              {/* Textarea */}
              <div className="px-4 pt-4 pb-2">
                <textarea
                  ref={textareaRef}
                  value={message}
                  onChange={e => { setMessage(e.target.value); autoResize(); }}
                  onKeyDown={handleKeyDown}
                  onPaste={handlePaste}
                  placeholder={
                    isListening ? "Listening..." :
                    videoMode ? "Describe your video..." :
                    pendingFiles.length > 0 ? "Add a prompt for these files (optional)..." :
                    "How can I help you today?"
                  }
                  className="w-full resize-none bg-transparent text-foreground placeholder:text-muted-foreground/60 text-sm leading-relaxed outline-none border-none min-h-[44px] max-h-[220px] overflow-y-auto"
                  rows={1}
                  style={{ height: "44px" }}
                  disabled={isLoading}
                  data-testid="input-message"
                />
              </div>

              {/* Bottom toolbar */}
              <div className="flex items-center justify-between px-3 pb-3 pt-1">
                <div className="flex items-center gap-1">
                  {/* Plus button */}
                  <button
                    onClick={() => setShowPlusMenu(!showPlusMenu)}
                    className={`p-2 rounded-xl transition-all ${showPlusMenu ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-muted"}`}
                    title="Attach or create"
                    data-testid="button-plus-menu"
                  >
                    <Plus className="w-5 h-5" />
                  </button>

                  {/* Model selector */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-all" data-testid="button-model-selector">
                        <span>{selectedModel.label}</span>
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" side="top" className="w-72 rounded-2xl p-2 bg-popover/95 backdrop-blur" data-testid="model-card">
                      {AI_MODELS.map(model => {
                        const lockMsg = getModelLock(model.id);
                        const lane = aiStatus.laneOf(model.id);
                        const resting = !!lane && !lane.available;
                        return (
                          <DropdownMenuItem
                            key={model.id}
                            onClick={() => {
                              if (lockMsg) {
                                toast({ title: `${model.label} locked`, description: `${lockMsg} to use this model.`, variant: "destructive" });
                              } else {
                                userPickedModelRef.current = true;
                                setSelectedModel(model);
                                apiRequest("PUT", "/api/ai/lane", { lane: model.id }).then(() => queryClient.invalidateQueries({ queryKey: ["/api/ai/status"] })).catch(() => {});
                              }
                            }}
                            className={`flex items-start gap-2 cursor-pointer rounded-xl px-4 py-3 ${selectedModel.id === model.id ? "bg-primary/15" : ""} ${lockMsg ? "opacity-60" : ""}`}
                            data-testid={`model-option-${model.id}`}
                          >
                            <div className="flex-1 min-w-0">
                              <span className="font-medium text-base block leading-tight">{model.label}</span>
                              <span className="text-sm text-muted-foreground block mt-0.5">{resting && lane ? `Resting - back in ${fmtCountdown(lane.left)}` : model.description}</span>
                            </div>
                            {lockMsg && <Lock className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0 mt-1" />}
                          </DropdownMenuItem>
                        );
                      })}
                      <DropdownMenuItem
                        onClick={() => setToolsOpen(true)}
                        className="flex items-center gap-2 cursor-pointer rounded-xl px-4 py-3"
                        data-testid="model-option-tools"
                      >
                        <span className="font-medium text-base flex-1">LENORY Tools</span>
                        <ChevronRight className="w-4 h-4 text-muted-foreground" />
                      </DropdownMenuItem>
                      <DropdownMenuSeparator className="my-2" />
                      <div className="px-4 py-2 text-sm text-muted-foreground cursor-default select-none">
                        {userPlan === "free" ? "Upgrade to Pro/Premium to unlock all models" : "Model controls AI capabilities"}
                      </div>
                    </DropdownMenuContent>
                  </DropdownMenu>

                </div>

                <div className="flex items-center gap-1">
                  {/* Live AI / VAPI wave button — previously toggled an
                      idle "Ready to talk" card requiring a second tap to
                      actually start the call. Now taps straight into
                      starting the call (or does nothing if one's already
                      active — ending is handled by the persistent VoiceOrb). */}
                  <button
                    onClick={async () => {
                      setShowPlusMenu(false);
                      if (voiceCall.status !== "idle") return;
                      const history = messages?.map((m: any) => `${m.role}: ${m.content}`).join("\n") || "";
                      // Previously passed currentSessionId straight through
                      // even when it was null (a brand-new chat with no
                      // session created yet) — the transcript-save endpoint
                      // silently does nothing without a sessionId, which is
                      // exactly why the transcript never showed up in the
                      // chat page for a call started from a fresh session.
                      let sid = currentSessionId;
                      if (!sid) {
                        try {
                          const sRes = await apiRequest("POST", "/api/chat/sessions", { title: "Voice Call", mode: "chat" });
                          const sData = await sRes.json();
                          sid = sData.id;
                          switchToSession(sData.id);
                          queryClient.invalidateQueries({ queryKey: ["/api/chat/sessions"] });
                        } catch {}
                      }
                      voiceCall.startVoiceCall({
                        sessionId: sid,
                        userId: (user as any)?.id,
                        userName: (user as any)?.firstName || (user as any)?.email?.split("@")[0],
                        isAdmin,
                        chatHistory: history,
                      });
                    }}
                    className={`p-2 rounded-xl transition-all ${voiceCall.status !== "idle" ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-muted"}`}
                    title="Live Voice AI"
                    data-testid="button-live-ai"
                  >
                    {/* Wave icon */}
                    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2}>
                      <path d="M2 12s2-4 4-4 4 8 4 8 2-8 4-8 4 4 4 4" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>

                  {/* Mic */}
                  <button
                    onClick={handleMicToggle}
                    className={`p-2 rounded-xl transition-all ${isListening ? "bg-red-500 text-white animate-pulse" : "text-muted-foreground hover:text-foreground hover:bg-muted"}`}
                    title={isListening ? "Stop listening" : "Voice input"}
                    data-testid="button-mic"
                  >
                    {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                  </button>

                  {/* Send */}
                  <button
                    type="button"
                    onClick={() => { if (isLoading) abortRef.current?.abort(); else void handleSendMessage(); }}
                    disabled={!isLoading && ((!message.trim() && !pastedFile && pendingFiles.length === 0) || isSearching || pendingFiles.some(f => f.status === "loading"))}
                    className={`p-2 rounded-xl transition-all ${
                      isLoading ? "bg-destructive text-destructive-foreground" : (!message.trim() && !pastedFile && pendingFiles.length === 0) || isSearching
                        ? "text-muted-foreground/30 cursor-not-allowed"
                        : videoMode
                          ? "bg-purple-600 text-white"
                          : "bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm"
                    }`}
                    data-testid="button-send"
                  >
                    {isLoading ? (
                      <Square className="w-5 h-5 fill-current" aria-label="Stop" />
                    ) : isSearching ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : videoMode ? (
                      <Film className="w-5 h-5" />
                    ) : (
                      <Send className="w-5 h-5" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {streamImages.length > 0 && isLoading && (
              <div className="mt-2 grid grid-cols-2 gap-1.5" data-testid="stream-images">
                {streamImages.map((img, i) => (
                  <div key={img.id || i} className="relative group rounded-xl overflow-hidden border border-border/40">
                    <button type="button" onClick={() => setSelectedChatImage({ url: img.url, title: img.title || "Generated image" })} className="block w-full cursor-zoom-in" aria-label="View generated image full screen" data-testid="button-open-stream-image">
                      <img src={img.url} alt={img.title} className="w-full aspect-square object-contain bg-black/5" loading="lazy" />
                    </button>
                    <a href={img.url} download={`lenory-${img.id || i}.png`} className="absolute bottom-2 right-2 rounded-full bg-black/60 p-2 text-white hover:bg-black/80" aria-label="Download image">
                      <Download className="w-4 h-4" />
                    </a>
                  </div>
                ))}
              </div>
            )}

            <ToolsMiniPage open={toolsOpen} onOpenChange={setToolsOpen} />
            {laneBlocked && selectedLane && (
              <div className="mt-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs" data-testid="limit-banner" aria-live="polite">
                <div>LENORY {selectedLane.label.replace("LENORY ", "")} could not answer just now (This mode is currently unavailable). Please try again after your limit is over or pick another model.</div>
                {selectedLane.resetsAt && <div className="mt-1 font-mono tabular-nums font-medium">Back in {fmtCountdown(selectedLane.left)}</div>}
              </div>
            )}

            <p className="text-xs text-muted-foreground text-center mt-2">
              LENORY AI · Advanced intelligence for everyone · Always verify critical information
            </p>
          </div>
        </div>
      </div>

      {/* Hidden file inputs */}
      <input ref={fileInputRef} type="file" accept="image/*" multiple className="hidden" data-testid="input-file-upload"
        onChange={e => { const files = e.target.files; if (files && files.length > 0) addFilesToPending(files); e.target.value = ""; }} />
      <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden" data-testid="input-camera-upload"
        onChange={e => { const files = e.target.files; if (files && files.length > 0) addFilesToPending(files); e.target.value = ""; }} />

      <BrowserWorkspace
        open={browserWorkspaceOpen}
        taskId={browserTaskId}
        initialLiveViewUrl={browserLiveViewUrl}
        readOnly={browserWorkspaceReadOnly}
        conversationId={currentSessionId}
        onTaskAttached={(id) => { setBrowserTaskId(id); setBrowserWorkspaceReadOnly(false); }}
        onPageChange={handleBrowserPageChange}
        onClose={() => setBrowserWorkspaceOpen(false)}
      />

      <Dialog open={!!selectedChatImage} onOpenChange={(open) => !open && setSelectedChatImage(null)}>
        <DialogContent className="w-[96vw] max-w-[96vw] h-[92dvh] max-h-[92dvh] p-3 sm:p-5 flex flex-col gap-3">
          <DialogHeader className="shrink-0">
            <DialogTitle className="text-sm truncate">{selectedChatImage?.title || "Image preview"}</DialogTitle>
            <DialogDescription>Tap outside or press Escape to close. Pinch to zoom using your device controls if supported.</DialogDescription>
          </DialogHeader>
          {selectedChatImage && (
            <div className="flex-1 min-h-0 flex items-center justify-center overflow-auto rounded-lg bg-black/5 dark:bg-black/30">
              <img src={selectedChatImage.url} alt={selectedChatImage.title} className="max-w-full max-h-full w-auto h-auto object-contain" />
            </div>
          )}
          {selectedChatImage && (
            <div className="flex items-center justify-end gap-2 shrink-0">
              <a href={selectedChatImage.url} target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline">Open original</a>
              <a href={selectedChatImage.url} download className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground">
                <Download className="w-3.5 h-3.5" /> Download
              </a>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Source mini-page */}
      <Dialog open={!!openSource} onOpenChange={(open) => !open && setOpenSource(null)}>
        <DialogContent className="max-w-lg max-h-[80vh] flex flex-col">
          <DialogHeader>
            <div className="flex items-center gap-2">
              {openSource && (
                <img
                  src={`https://www.google.com/s2/favicons?domain=${new URL(openSource.link).hostname}&sz=32`}
                  className="w-4 h-4 rounded-sm flex-shrink-0"
                  alt=""
                />
              )}
              <DialogTitle className="text-base">{openSource?.title}</DialogTitle>
            </div>
            <DialogDescription>
              <a href={openSource?.link} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline break-all">
                {openSource?.link}
              </a>
            </DialogDescription>
          </DialogHeader>
          <div className="flex-1 overflow-y-auto text-sm whitespace-pre-wrap leading-relaxed">
            {openSource?.rawContent || openSource?.snippet || "No preview available — open the link above to view the full page."}
          </div>
        </DialogContent>
      </Dialog>

      {previewPending && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4" onClick={() => setPreviewPending(null)}>
          <div className="bg-background rounded-2xl border shadow-xl max-w-lg w-full max-h-[85vh] overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b">
              <p className="text-sm font-medium truncate pr-2">{previewPending.file.name}</p>
              <button type="button" onClick={() => setPreviewPending(null)} className="p-1 rounded-md hover:bg-muted"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-3 overflow-auto max-h-[70vh]">
              {previewPending.previewUrl && previewPending.file.type.startsWith("image/") ? (
                <img src={previewPending.previewUrl} alt={previewPending.file.name} className="w-full rounded-lg object-contain max-h-[65vh]" />
              ) : previewPending.previewUrl && previewPending.file.type.startsWith("video/") ? (
                <video src={previewPending.previewUrl} controls className="w-full rounded-lg max-h-[65vh]" playsInline />
              ) : (
                <div className="flex flex-col items-center gap-2 py-10 text-muted-foreground">
                  <FileText className="w-10 h-10" />
                  <p className="text-sm">{previewPending.file.name}</p>
                  <p className="text-xs">{Math.round(previewPending.file.size / 1024)} KB · {previewPending.file.type || "file"}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
