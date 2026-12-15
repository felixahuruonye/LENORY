/**
 * Handwriting / document OCR abstraction for Write My Note → Scan notes.
 * Isolated from Live Session recording / transcription paths.
 *
 * Pipeline:
 *  1) Standard pass (flash-lite / flash) with confidence.
 *  2) Automatic escalation to stronger vision models when confidence is medium/low.
 *  3) OpenRouter vision fallback if Gemini is unavailable.
 */
export interface OcrPageInput {
  index: number;
  buffer: Buffer;
  mimeType: string;
  fileName: string;
}

export interface OcrPageResult {
  index: number;
  fileName: string;
  text: string;
  confidence: "high" | "medium" | "low" | "none";
  warnings: string[];
  isBlank: boolean;
  /** Optional structured description of drawn marks (underlines, arrows, boxes, …). */
  visualMarks?: string;
  modelUsed?: string;
}

export interface OcrProvider {
  id: string;
  label: string;
  available(): boolean;
  extractPage(page: OcrPageInput): Promise<OcrPageResult>;
}

const HANDWRITING_PROMPT = `You are a STRICT handwriting OCR engine for student lecture notes (math, physics, chemistry, general).

Task: Copy ONLY characters that are VISIBLY present on this page. Zero invention.

ABSOLUTE RULES:
1. Output ONLY what you can see written. Every letter, digit, and symbol must appear on the page.
2. NEVER invent operators, letters, or signs that are not on the page (+ − × ÷ = ≠ ≈ √ ∫ Σ π θ ∞ parentheses, fractions, subscripts, superscripts, etc.).
3. If a math symbol or word is unclear or cut off, write [unclear: best-guess] or [cut off] — do NOT invent clean text.
4. Do NOT "fix" equations, complete missing steps, add solution steps, or change numbers.
5. Do NOT summarize, paraphrase, expand abbreviations, or improve grammar.
6. Do NOT add titles, headings, dates, or labels that are not written on the page.
7. Preserve layout as plain text: line breaks, numbering (i, ii, a, b, 1, 2), indentation where visible.
8. Math: transcribe left-to-right as written. Use Unicode only for symbols you clearly see.
9. Chemistry/physics: copy formulas only as written — no extra atoms or terms.
10. Blank page or no readable text → reply with exactly: NO_TEXT_FOUND

DRAWN LINES & VISUAL MARKS (when present):
After the transcription, if the page contains underlines, strikethroughs, arrows, brackets, boxes, dividers, connectors, or simple diagrams/lines, add a second section exactly like:

=== VISUAL MARKS ===
- underline under: <short text or line reference>
- arrow from: <A> to: <B>
- box around: <content>
- divider / horizontal line near: <where>
- bracket grouping: <items>
- simple diagram: <brief description of shapes/flow>

If there are no drawn marks, omit the VISUAL MARKS section entirely.

Output format:
1) Transcription first (plain text only).
2) Optional === VISUAL MARKS === section second.
3) On the last line, output exactly one of:
CONFIDENCE: high
CONFIDENCE: medium
CONFIDENCE: low

Use high when nearly all text is clear; medium when some parts need attention; low when messy/hard to read.`;

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function isApiErrorText(text: string): boolean {
  if (!text) return false;
  const t = text.trim();
  if (/^\{[\s\S]*"error"/.test(t)) return true;
  if (/API key|quota|RESOURCE_EXHAUSTED|PERMISSION_DENIED|UNAUTHENTICATED/i.test(t) && t.length < 400) return true;
  return false;
}

function isRetryable(msg: string): boolean {
  return /503|UNAVAILABLE|high.?demand|try again|rate.?limit|429|timeout|OCR_TIMEOUT|ECONNRESET|fetch failed|socket/i.test(msg);
}

function isModelDead(msg: string): boolean {
  return /404|NOT_FOUND|no longer available|not found|invalid model|deprecated|is not found for API version/i.test(msg);
}

/** Prefer response.text, else walk candidates[0].content.parts. */
function extractTextFromGeminiResponse(response: any): string {
  if (!response) return "";
  const direct = String(response.text || "").trim();
  if (direct) return direct;

  const candidates = response.candidates || response.response?.candidates || [];
  const parts: string[] = [];
  for (const c of candidates) {
    const contentParts = c?.content?.parts || c?.parts || [];
    for (const p of contentParts) {
      if (typeof p?.text === "string" && p.text.trim()) parts.push(p.text.trim());
    }
  }
  return parts.join("\n").trim();
}

function parseOcrPayload(raw: string): {
  text: string;
  visualMarks: string;
  confidence: OcrPageResult["confidence"];
} {
  let body = String(raw || "").trim();
  if (!body || body === "NO_TEXT_FOUND") {
    return { text: "", visualMarks: "", confidence: "none" };
  }

  let confidence: OcrPageResult["confidence"] = "medium";
  const confMatch = body.match(/CONFIDENCE:\s*(high|medium|low)\s*$/im);
  if (confMatch) {
    confidence = confMatch[1].toLowerCase() as "high" | "medium" | "low";
    body = body.replace(/\n?CONFIDENCE:\s*(high|medium|low)\s*$/im, "").trim();
  }

  let visualMarks = "";
  const visIdx = body.search(/\n===\s*VISUAL MARKS\s*===/i);
  if (visIdx >= 0) {
    visualMarks = body.slice(visIdx).replace(/^\n===\s*VISUAL MARKS\s*===/i, "").trim();
    body = body.slice(0, visIdx).trim();
  }

  if (!body || body === "NO_TEXT_FOUND") {
    return { text: "", visualMarks, confidence: visualMarks ? "medium" : "none" };
  }
  return { text: body, visualMarks, confidence };
}

function scoreConfidenceFallback(text: string, modelConfidence: OcrPageResult["confidence"]): OcrPageResult["confidence"] {
  if (!text) return "none";
  const unclear = (text.match(/\[unclear:|\[\[unclear\]\]|\[cut off\]/gi) || []).length;
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words < 3) return "low";
  if (modelConfidence === "high" || modelConfidence === "medium" || modelConfidence === "low") {
    if (unclear / Math.max(words, 1) > 0.12 && modelConfidence === "high") return "medium";
    return modelConfidence;
  }
  if (unclear === 0 && words > 20) return "high";
  if (unclear / Math.max(words, 1) > 0.08) return "low";
  if (unclear > 0) return "medium";
  return "high";
}

function standardOcrModels(): string[] {
  const env = [
    process.env.GEMINI_OCR_MODEL,
    process.env.GEMINI_OCR_STANDARD_MODEL,
    process.env.GEMINI_VISION_MODEL,
  ].filter(Boolean) as string[];
  const defaults = [
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
    "gemini-3.6-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.5-flash",
    "gemini-2.0-flash",
  ];
  const out: string[] = [];
  for (const id of [...env, ...defaults]) {
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

function escalationOcrModels(): string[] {
  const env = [
    process.env.GEMINI_OCR_ESCALATION_MODEL,
    process.env.GEMINI_OCR_HEAVY_MODEL,
  ].filter(Boolean) as string[];
  const defaults = [
    "gemini-4-hydrogen",
    "gemini-4-neon",
    "gemini-4-carbon",
    "gemini-3.8-flash",
    "gemini-2.5-flash",
    "gemini-2.0-flash",
  ];
  const out: string[] = [];
  for (const id of [...env, ...defaults]) {
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

async function callGeminiOnce(
  ai: any,
  model: string,
  buffer: Buffer,
  mimeType: string
): Promise<string> {
  if (!buffer || buffer.length === 0) {
    throw new Error("Empty image buffer — nothing to OCR");
  }
  const cleanMime = (mimeType || "image/jpeg").split(";")[0].trim() || "image/jpeg";
  const base64 = buffer.toString("base64");
  if (!base64) throw new Error("Failed to encode image as base64");

  const timeout = new Promise<never>((_, rej) =>
    setTimeout(() => rej(new Error("OCR_TIMEOUT")), 50_000)
  );
  const run = ai.models.generateContent({
    model,
    contents: [
      {
        role: "user",
        parts: [
          {
            inlineData: {
              mimeType: cleanMime,
              data: base64,
            },
          },
          { text: HANDWRITING_PROMPT },
        ],
      },
    ] as any,
    config: { thinkingConfig: { thinkingBudget: 0 } } as any,
  });
  const response = await Promise.race([run, timeout]);
  const text = extractTextFromGeminiResponse(response);
  if (isApiErrorText(text)) {
    throw new Error(text.slice(0, 220));
  }
  return text;
}

async function openRouterOcr(buffer: Buffer, mimeType: string): Promise<string> {
  if (!process.env.OPENROUTER_API_KEY) {
    throw new Error("OPENROUTER_API_KEY not configured");
  }
  const { analyzeFilesWithOpenRouterVision } = await import("./imageProviders");
  const text = await analyzeFilesWithOpenRouterVision(
    [{ base64: buffer.toString("base64"), mimeType: mimeType || "image/jpeg" }],
    HANDWRITING_PROMPT
  );
  const cleaned = String(text || "").trim();
  if (isApiErrorText(cleaned)) throw new Error(cleaned.slice(0, 200));
  return cleaned;
}

async function tryModels(
  ai: any | null,
  models: string[],
  buffer: Buffer,
  mimeType: string
): Promise<{ text: string; model: string }> {
  let lastErr = "";
  if (ai) {
    for (const model of models) {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          if (attempt > 0) await sleep(800 * Math.pow(2, attempt - 1));
          const text = await callGeminiOnce(ai, model, buffer, mimeType);
          return { text, model };
        } catch (e: any) {
          const msg = String(e?.message || e || "");
          lastErr = msg.slice(0, 240);
          console.warn(`[ocr] ${model} attempt ${attempt + 1}: ${lastErr}`);
          if (isModelDead(msg)) break;
          if (isRetryable(msg)) continue;
          break;
        }
      }
    }
  }
  throw new Error(lastErr || "OCR failed — no working model in chain");
}

async function geminiExtractWithEscalation(
  buffer: Buffer,
  mimeType: string
): Promise<{ text: string; visualMarks: string; confidence: OcrPageResult["confidence"]; modelUsed: string }> {
  const key = process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY || "";
  const hasGemini = !!key;
  const hasOr = !!process.env.OPENROUTER_API_KEY;
  if (!hasGemini && !hasOr) {
    throw new Error(
      "No OCR provider key configured (need GOOGLE_API_KEY/GEMINI_API_KEY or OPENROUTER_API_KEY)"
    );
  }

  let ai: any = null;
  if (hasGemini) {
    const { GoogleGenAI } = await import("@google/genai");
    ai = new GoogleGenAI({ apiKey: key });
  }

  let raw = "";
  let modelUsed = "";
  let lastErr = "";

  try {
    const first = await tryModels(ai, standardOcrModels(), buffer, mimeType);
    raw = first.text;
    modelUsed = first.model;
  } catch (e: any) {
    lastErr = String(e?.message || e || "");
  }

  if (!raw && hasOr) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (attempt > 0) await sleep(1200);
        raw = await openRouterOcr(buffer, mimeType);
        modelUsed = "openrouter-vision";
        break;
      } catch (e: any) {
        lastErr = String(e?.message || e || "").slice(0, 240);
      }
    }
  }

  if (!raw) {
    throw new Error(
      lastErr
        ? `OCR temporarily unavailable (${lastErr.slice(0, 160)}). Try again in a moment.`
        : "OCR failed — no working model"
    );
  }

  let parsed = parseOcrPayload(raw);
  let confidence = scoreConfidenceFallback(parsed.text, parsed.confidence);

  if (confidence === "medium" || confidence === "low" || confidence === "none") {
    const escalate = escalationOcrModels().filter((m) => m !== modelUsed);
    if (ai && escalate.length) {
      try {
        const second = await tryModels(ai, escalate, buffer, mimeType);
        const parsed2 = parseOcrPayload(second.text);
        const conf2 = scoreConfidenceFallback(parsed2.text, parsed2.confidence);
        const betterText = (parsed2.text?.length || 0) > (parsed.text?.length || 0) * 0.8;
        const betterConf =
          (conf2 === "high" && confidence !== "high") ||
          (conf2 === "medium" && confidence === "low") ||
          (conf2 !== "none" && confidence === "none");
        if (parsed2.text && (betterText || betterConf || conf2 === "high")) {
          parsed = parsed2;
          confidence = conf2;
          modelUsed = second.model;
        }
      } catch (e: any) {
        console.warn("[ocr] escalation failed:", String(e?.message || e).slice(0, 160));
      }
    }
  }

  return {
    text: parsed.text,
    visualMarks: parsed.visualMarks,
    confidence,
    modelUsed,
  };
}

export const geminiOcrProvider: OcrProvider = {
  id: "gemini+openrouter",
  label: "Gemini Vision OCR (escalation + OpenRouter fallback)",
  available: () =>
    !!(process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY || process.env.OPENROUTER_API_KEY),
  async extractPage(page) {
    const warnings: string[] = [];
    if (!page.buffer?.length) {
      return {
        index: page.index,
        fileName: page.fileName,
        text: "",
        confidence: "none",
        warnings: ["Empty image — nothing to read"],
        isBlank: true,
      };
    }
    try {
      const result = await geminiExtractWithEscalation(page.buffer, page.mimeType);
      if (!result.text && !result.visualMarks) {
        return {
          index: page.index,
          fileName: page.fileName,
          text: "",
          confidence: "none",
          warnings: ["No readable text detected on this page"],
          isBlank: true,
          modelUsed: result.modelUsed,
        };
      }
      if (result.confidence === "low") warnings.push("Low confidence — review against the original photo");
      if (result.confidence === "medium") warnings.push("Some parts may need a manual check");
      if (/\[unclear:|\[\[unclear\]\]|\[cut off\]/i.test(result.text)) {
        warnings.push("Some words marked unclear or cut off");
      }
      let text = result.text;
      if (result.visualMarks) {
        text = `${text}\n\n=== VISUAL MARKS ===\n${result.visualMarks}`.trim();
      }
      return {
        index: page.index,
        fileName: page.fileName,
        text,
        confidence: result.confidence === "none" && result.text ? "medium" : result.confidence,
        warnings,
        isBlank: !result.text.trim(),
        visualMarks: result.visualMarks || undefined,
        modelUsed: result.modelUsed,
      };
    } catch (e: any) {
      const msg = String(e?.message || "OCR failed");
      warnings.push(msg.replace(/\{[^}]*"error"[^}]*\}/g, "provider busy").slice(0, 180));
      return {
        index: page.index,
        fileName: page.fileName,
        text: "",
        confidence: "none",
        warnings,
        isBlank: true,
      };
    }
  },
};

export function getOcrProvider(): OcrProvider {
  if (geminiOcrProvider.available()) return geminiOcrProvider;
  throw new Error(
    "No OCR provider configured. Set GOOGLE_API_KEY, GEMINI_API_KEY, or OPENROUTER_API_KEY on the server."
  );
}

/** Combine page texts in order without summarizing. Skip raw API error blobs. */
export function combinePageTexts(pages: OcrPageResult[]): string {
  const parts: string[] = [];
  for (const p of pages) {
    if (p.isBlank || !p.text.trim() || isApiErrorText(p.text)) {
      parts.push(`\n\n--- Page ${p.index + 1} (no readable text) ---\n`);
      continue;
    }
    parts.push(`\n\n--- Page ${p.index + 1} ---\n\n${p.text.trim()}`);
  }
  return parts.join("").trim();
}
