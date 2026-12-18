import type { ResponseBlock, StructuredResponse } from "./types";

const FENCE_RE = /```(?:lenory|lenory-json|json-lenory)\s*\n([\s\S]*?)```/gi;
const OPEN_FENCE_RE = /```(?:lenory|lenory-json|json-lenory)\s*\n([\s\S]*)$/i;

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function normalizeBlock(raw: unknown): ResponseBlock | null {
  if (!isObject(raw) || typeof raw.type !== "string") return null;
  const type = raw.type;

  switch (type) {
    case "markdown":
      if (typeof raw.content !== "string") return null;
      return { type: "markdown", content: raw.content };
    case "callout":
      if (typeof raw.content !== "string") return null;
      return {
        type: "callout",
        content: raw.content,
        title: typeof raw.title === "string" ? raw.title : undefined,
        variant: ["info", "warning", "success", "tip"].includes(String(raw.variant))
          ? (raw.variant as "info" | "warning" | "success" | "tip")
          : "info",
      };
    case "checklist": {
      const items = Array.isArray(raw.items) ? raw.items : [];
      const normalized = items
        .filter(isObject)
        .map((it, i) => ({
          id: typeof it.id === "string" ? it.id : `c-${i}`,
          label: String(it.label ?? it.text ?? ""),
          checked: Boolean(it.checked),
        }))
        .filter((it) => it.label);
      if (!normalized.length) return null;
      return {
        type: "checklist",
        title: typeof raw.title === "string" ? raw.title : undefined,
        items: normalized,
      };
    }
    case "chart": {
      const data = Array.isArray(raw.data) ? raw.data.filter(isObject) : [];
      if (!data.length) return null;
      const kind = ["bar", "line", "pie"].includes(String(raw.kind)) ? (raw.kind as "bar" | "line" | "pie") : "bar";
      return {
        type: "chart",
        kind,
        title: typeof raw.title === "string" ? raw.title : undefined,
        xKey: typeof raw.xKey === "string" ? raw.xKey : "name",
        series: Array.isArray(raw.series)
          ? raw.series.filter(isObject).map((s) => ({
              key: String(s.key ?? ""),
              label: typeof s.label === "string" ? s.label : undefined,
              color: typeof s.color === "string" ? s.color : undefined,
            })).filter((s) => s.key)
          : [{ key: "value" }],
        data: data as Record<string, string | number>[],
      };
    }
    case "cards": {
      const items = Array.isArray(raw.items) ? raw.items.filter(isObject) : [];
      const normalized = items
        .map((it) => ({
          title: String(it.title ?? ""),
          body: typeof it.body === "string" ? it.body : typeof it.description === "string" ? it.description : undefined,
          footer: typeof it.footer === "string" ? it.footer : undefined,
        }))
        .filter((it) => it.title);
      if (!normalized.length) return null;
      const columns = [1, 2, 3].includes(Number(raw.columns)) ? (Number(raw.columns) as 1 | 2 | 3) : 2;
      return {
        type: "cards",
        title: typeof raw.title === "string" ? raw.title : undefined,
        columns,
        items: normalized,
      };
    }
    case "sources": {
      const items = Array.isArray(raw.items) ? raw.items.filter(isObject) : [];
      const normalized = items
        .map((it) => ({
          title: String(it.title ?? it.name ?? "Source"),
          url: typeof it.url === "string" ? it.url : typeof it.link === "string" ? it.link : undefined,
          snippet: typeof it.snippet === "string" ? it.snippet : undefined,
        }))
        .filter((it) => it.title);
      if (!normalized.length) return null;
      return { type: "sources", items: normalized };
    }
    case "images": {
      const items = Array.isArray(raw.items) ? raw.items.filter(isObject) : [];
      const normalized = items
        .map((it) => ({
          url: String(it.url ?? ""),
          alt: typeof it.alt === "string" ? it.alt : undefined,
          caption: typeof it.caption === "string" ? it.caption : undefined,
        }))
        .filter((it) => it.url && (it.url.startsWith("http") || it.url.startsWith("/") || it.url.startsWith("data:")));
      if (!normalized.length) return null;
      return { type: "images", items: normalized };
    }
    case "table": {
      const headers = Array.isArray(raw.headers) ? raw.headers.map(String) : [];
      const rows = Array.isArray(raw.rows)
        ? raw.rows.filter(Array.isArray).map((r) => (r as unknown[]).map((c) => (typeof c === "number" ? c : String(c ?? ""))))
        : [];
      if (!headers.length || !rows.length) return null;
      return {
        type: "table",
        title: typeof raw.title === "string" ? raw.title : undefined,
        headers,
        rows,
      };
    }
    case "code":
      if (typeof raw.code !== "string") return null;
      return {
        type: "code",
        code: raw.code,
        language: typeof raw.language === "string" ? raw.language : undefined,
        filename: typeof raw.filename === "string" ? raw.filename : undefined,
      };
    case "progress": {
      const value = Number(raw.value);
      if (!Number.isFinite(value)) return null;
      return {
        type: "progress",
        label: typeof raw.label === "string" ? raw.label : undefined,
        value,
        max: Number.isFinite(Number(raw.max)) ? Number(raw.max) : 100,
      };
    }
    case "form": {
      const fieldsRaw = Array.isArray(raw.fields) ? raw.fields.filter(isObject) : [];
      const allowed = new Set(["text","email","number","textarea","select","radio","checkbox","date","slider","segmented"]);
      const fields = fieldsRaw.map((f, i) => {
        const type = allowed.has(String(f.type)) ? String(f.type) : "text";
        const id = String(f.id || `field_${i}`);
        const label = String(f.label || id);
        const options = Array.isArray(f.options)
          ? f.options.filter(isObject).map((o) => ({ value: String(o.value ?? o.label ?? ""), label: String(o.label ?? o.value ?? "") })).filter((o) => o.value)
          : undefined;
        return {
          id,
          type: type as any,
          label,
          placeholder: typeof f.placeholder === "string" ? f.placeholder : undefined,
          required: Boolean(f.required),
          options,
          min: Number.isFinite(Number(f.min)) ? Number(f.min) : undefined,
          max: Number.isFinite(Number(f.max)) ? Number(f.max) : undefined,
          step: Number.isFinite(Number(f.step)) ? Number(f.step) : undefined,
          defaultValue: f.defaultValue as any,
        };
      }).filter((f) => f.label);
      if (!fields.length) return null;
      return {
        type: "form",
        title: typeof raw.title === "string" ? raw.title : undefined,
        description: typeof raw.description === "string" ? raw.description : undefined,
        submitLabel: typeof raw.submitLabel === "string" ? raw.submitLabel : undefined,
        fields,
      };
    }
    case "mermaid": {
      const diagram = typeof raw.diagram === "string" ? raw.diagram : typeof raw.code === "string" ? raw.code : "";
      if (!diagram.trim()) return null;
      // Strip script-like content — mermaid is declarative only
      if (/<script|javascript:/i.test(diagram)) return null;
      return {
        type: "mermaid",
        title: typeof raw.title === "string" ? raw.title : undefined,
        diagram: diagram.slice(0, 20_000),
      };
    }
    case "timeline": {
      const items = Array.isArray(raw.items) ? raw.items.filter(isObject) : [];
      const normalized = items.map((it) => ({
        time: typeof it.time === "string" ? it.time : typeof it.date === "string" ? it.date : undefined,
        title: String(it.title || ""),
        body: typeof it.body === "string" ? it.body : typeof it.description === "string" ? it.description : undefined,
      })).filter((it) => it.title);
      if (!normalized.length) return null;
      return {
        type: "timeline",
        title: typeof raw.title === "string" ? raw.title : undefined,
        items: normalized,
      };
    }
    case "calculator": {
      const fields = Array.isArray(raw.fields) ? raw.fields.filter(isObject).map((f, i) => ({
        id: String(f.id || `n${i}`).replace(/[^a-zA-Z0-9_]/g, ""),
        label: String(f.label || f.id || `Value ${i + 1}`),
        defaultValue: Number.isFinite(Number(f.defaultValue)) ? Number(f.defaultValue) : 0,
      })).filter((f) => f.id) : [];
      const formula = typeof raw.formula === "string" ? raw.formula.trim() : "";
      if (!fields.length || !formula) return null;
      // Only allow safe math tokens
      if (!/^[0-9a-zA-Z_\s+\-*/().]+$/.test(formula)) return null;
      return {
        type: "calculator",
        title: typeof raw.title === "string" ? raw.title : undefined,
        expressionHint: typeof raw.expressionHint === "string" ? raw.expressionHint : undefined,
        fields,
        formula,
        resultLabel: typeof raw.resultLabel === "string" ? raw.resultLabel : undefined,
      };
    }
    default:
      return null;
  }
}

function parseStructuredJson(raw: string): StructuredResponse | null {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const blocks = parsed.map(normalizeBlock).filter(Boolean) as ResponseBlock[];
      return blocks.length ? { version: 1, blocks } : null;
    }
    if (isObject(parsed) && Array.isArray(parsed.blocks)) {
      const blocks = parsed.blocks.map(normalizeBlock).filter(Boolean) as ResponseBlock[];
      return blocks.length ? { version: 1, blocks } : null;
    }
    // Single block object
    const one = normalizeBlock(parsed);
    return one ? { version: 1, blocks: [one] } : null;
  } catch {
    return null;
  }
}

export type ParsedChatResponse = {
  /** Plain markdown segments and structured blocks in order */
  segments: Array<{ kind: "markdown"; content: string } | { kind: "structured"; response: StructuredResponse }>;
  /** True when an open ```lenory fence is still streaming */
  streamingStructured: boolean;
};

/**
 * Split assistant text into markdown + optional structured LENORY blocks.
 * Incomplete fences during streaming are held back (not shown as raw JSON).
 */
function promoteMermaidFences(text: string): string {
  return text.replace(/```mermaid\s*\n([\s\S]*?)```/gi, (_m, diagram: string) => {
    const payload = JSON.stringify({
      version: 1,
      blocks: [{ type: "mermaid", diagram: String(diagram).trim() }],
    });
    return "\n```lenory\n" + payload + "\n```\n";
  });
}

export function parseChatResponse(content: string, opts?: { streaming?: boolean }): ParsedChatResponse {
  const text = promoteMermaidFences(String(content || ""));
  if (!text.trim()) return { segments: [], streamingStructured: false };

  const segments: ParsedChatResponse["segments"] = [];
  let lastIndex = 0;
  let streamingStructured = false;
  FENCE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = FENCE_RE.exec(text)) !== null) {
    const before = text.slice(lastIndex, match.index).trim();
    if (before) segments.push({ kind: "markdown", content: before });
    const structured = parseStructuredJson(match[1].trim());
    if (structured) {
      segments.push({ kind: "structured", response: structured });
    } else {
      // Invalid JSON → show as markdown code fence fallback (not raw protocol)
      segments.push({ kind: "markdown", content: "```json\n" + match[1].trim() + "\n```" });
    }
    lastIndex = match.index + match[0].length;
  }

  let remainder = text.slice(lastIndex);
  if (opts?.streaming) {
    const open = remainder.match(OPEN_FENCE_RE);
    if (open && !open[0].includes("```", 3)) {
      streamingStructured = true;
      remainder = remainder.slice(0, open.index).trimEnd();
    }
  }

  const tail = remainder.trim();
  if (tail) segments.push({ kind: "markdown", content: tail });

  if (!segments.length) {
    segments.push({ kind: "markdown", content: text });
  }

  return { segments, streamingStructured };
}
