export interface CartesiaLiveTtsOptions {
  accessToken: string;
  voiceId: string;
  onAudioStarted?: () => Promise<void>;
  onSpeakingChange?: (speaking: boolean) => void;
  onError?: (message: string) => void;
}

const CARTESIA_VERSION = "2026-03-01";
const CARTESIA_MODEL = "sonic-3.6";
const CARTESIA_SAMPLE_RATE = 24_000;

/** Split generated LLM text at phrase boundaries, not at individual model tokens. */
export function takeSpeechReadyChunks(input: string, final = false): { chunks: string[]; remainder: string } {
  let text = String(input || "");
  const chunks: string[] = [];
  while (text.trim()) {
    const trimmed = text.trimStart();
    const punctuation = [...trimmed.matchAll(/[.!?;:\n](?=\s|$)/g)];
    const boundary = punctuation.length ? punctuation[punctuation.length - 1].index! + 1 : -1;
    if (boundary >= 28 && (final || boundary >= 42)) {
      chunks.push(trimmed.slice(0, boundary).trim());
      text = trimmed.slice(boundary);
      continue;
    }
    if (trimmed.length >= 110) {
      const target = Math.min(100, trimmed.length);
      const space = trimmed.lastIndexOf(" ", target);
      if (space >= 55) {
        chunks.push(trimmed.slice(0, space).trim());
        text = trimmed.slice(space + 1);
        continue;
      }
    }
    if (final && trimmed.length) {
      chunks.push(trimmed.trim());
      text = "";
      continue;
    }
    break;
  }
  return { chunks: chunks.filter(Boolean), remainder: text };
}

function uuid(): string {
  try { return crypto.randomUUID(); }
  catch { return `cartesia-${Date.now()}-${Math.random().toString(36).slice(2)}`; }
}

/**
 * Browser-side Cartesia WebSocket stream. The API key never enters the browser;
 * only a short-lived TTS-only access token is used for the WebSocket handshake.
 */
export class CartesiaRealtimeTts {
  private socket: WebSocket | null = null;
  private readonly contextId = uuid();
  private readonly audioContext: AudioContext;
  private nextPlayTime = 0;
  private activeSources = 0;
  private providerDone = false;
  private firstAudioHandled = false;
  private closed = false;
  private completion: Promise<void>;
  private resolveCompletion!: () => void;
  private rejectCompletion!: (error: Error) => void;
  private startPromise: Promise<void>;

  constructor(private readonly options: CartesiaLiveTtsOptions) {
    this.audioContext = new AudioContext({ sampleRate: CARTESIA_SAMPLE_RATE });
    this.completion = new Promise<void>((resolve, reject) => {
      this.resolveCompletion = resolve;
      this.rejectCompletion = reject;
    });
    this.startPromise = this.connect();
  }

  private connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const url = new URL("wss://api.cartesia.ai/tts/websocket");
      url.searchParams.set("cartesia_version", CARTESIA_VERSION);
      url.searchParams.set("access_token", this.options.accessToken);
      const socket = new WebSocket(url.toString());
      this.socket = socket;
      socket.onopen = () => resolve();
      socket.onerror = () => {
        const error = new Error("Cartesia voice connection failed.");
        this.options.onError?.(error.message);
        reject(error);
      };
      socket.onmessage = (event) => { void this.handleMessage(event); };
      socket.onclose = () => {
        if (!this.providerDone && !this.closed) {
          const error = new Error("Cartesia voice connection closed unexpectedly.");
          this.options.onError?.(error.message);
          this.rejectCompletion(error);
        }
      };
    });
  }

  async pushText(text: string, isFinal = false): Promise<void> {
    await this.startPromise;
    if (this.closed || !text.trim()) return;
    if (this.socket?.readyState !== WebSocket.OPEN) throw new Error("Cartesia voice connection is not ready.");
    this.socket.send(JSON.stringify({
      model_id: CARTESIA_MODEL,
      transcript: text,
      voice: { mode: "id", id: this.options.voiceId },
      language: "en",
      context_id: this.contextId,
      output_format: { container: "raw", encoding: "pcm_s16le", sample_rate: CARTESIA_SAMPLE_RATE },
      max_buffer_delay_ms: 0,
      continue: !isFinal,
    }));
  }

  async finish(): Promise<void> {
    await this.startPromise;
    if (this.closed || this.providerDone) return;
    if (this.socket?.readyState !== WebSocket.OPEN) throw new Error("Cartesia voice connection is not ready.");
    // A final continuation with an empty transcript closes the context after
    // all previously pushed phrases have been accepted.
    this.socket.send(JSON.stringify({
      model_id: CARTESIA_MODEL,
      transcript: "",
      voice: { mode: "id", id: this.options.voiceId },
      language: "en",
      context_id: this.contextId,
      output_format: { container: "raw", encoding: "pcm_s16le", sample_rate: CARTESIA_SAMPLE_RATE },
      continue: false,
    }));
    await this.completion;
  }

  private async handleMessage(event: MessageEvent): Promise<void> {
    let payload: any;
    try { payload = JSON.parse(String(event.data)); } catch { return; }
    if (payload?.type === "error") {
      const message = String(payload.error || "Cartesia could not generate speech.").slice(0, 220);
      this.options.onError?.(message);
      this.rejectCompletion(new Error(message));
      return;
    }
    if (payload?.type === "chunk" && typeof payload.data === "string") {
      try {
        if (!this.firstAudioHandled) {
          this.firstAudioHandled = true;
          await this.options.onAudioStarted?.();
        }
        const binary = atob(payload.data);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const samples = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
        if (!samples.length) return;
        const buffer = this.audioContext.createBuffer(1, samples.length, CARTESIA_SAMPLE_RATE);
        const channel = buffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++) channel[i] = samples[i] / 32768;
        const source = this.audioContext.createBufferSource();
        source.buffer = buffer;
        source.connect(this.audioContext.destination);
        const startAt = Math.max(this.audioContext.currentTime + 0.025, this.nextPlayTime);
        this.nextPlayTime = startAt + buffer.duration;
        this.activeSources++;
        this.options.onSpeakingChange?.(true);
        source.onended = () => {
          this.activeSources = Math.max(0, this.activeSources - 1);
          if (this.providerDone && this.activeSources === 0) this.resolveCompletion();
        };
        await this.audioContext.resume();
        source.start(startAt);
      } catch (error: any) {
        const message = String(error?.message || "Could not play Cartesia audio.").slice(0, 220);
        this.options.onError?.(message);
        this.rejectCompletion(new Error(message));
      }
      return;
    }
    if (payload?.type === "done" || payload?.done === true) {
      this.providerDone = true;
      if (this.activeSources === 0) this.resolveCompletion();
    }
  }

  async waitUntilFinished(): Promise<void> {
    await this.completion;
    this.options.onSpeakingChange?.(false);
  }

  cancel(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      if (this.socket?.readyState === WebSocket.OPEN) {
        this.socket.send(JSON.stringify({ context_id: this.contextId, cancel: true }));
      }
    } catch {}
    try { this.socket?.close(1000, "Voice turn interrupted"); } catch {}
    this.audioContext.close().catch(() => undefined);
    this.options.onSpeakingChange?.(false);
    this.resolveCompletion();
  }

  close(): void {
    this.cancel();
  }
}
