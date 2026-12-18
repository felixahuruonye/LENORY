import { useMemo, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { LenoryMarkdown, CodeBlock } from "./LenoryMarkdown";
import { parseChatResponse } from "./parseResponse";
import type { ResponseBlock } from "./types";
import { ChartBlock } from "./blocks/ChartBlock";
import { FormBlock } from "./blocks/FormBlock";
import { MermaidBlock } from "./blocks/MermaidBlock";
import { CalculatorBlock } from "./blocks/CalculatorBlock";
import { Progress } from "@/components/ui/progress";
import type { ResponseAction } from "./types";

function CalloutBlock({ block }: { block: Extract<ResponseBlock, { type: "callout" }> }) {
  const styles: Record<string, string> = {
    info: "border-sky-500/30 bg-sky-500/10",
    warning: "border-amber-500/30 bg-amber-500/10",
    success: "border-emerald-500/30 bg-emerald-500/10",
    tip: "border-primary/30 bg-primary/10",
  };
  return (
    <div className={`my-3 rounded-xl border px-3 py-2.5 ${styles[block.variant || "info"]}`}>
      {block.title && <p className="text-sm font-semibold mb-1">{block.title}</p>}
      <div className="text-sm leading-relaxed whitespace-pre-wrap">{block.content}</div>
    </div>
  );
}

function ChecklistBlock({ block }: { block: Extract<ResponseBlock, { type: "checklist" }> }) {
  const [items, setItems] = useState(block.items);
  return (
    <div className="my-3 rounded-xl border border-border bg-card/40 p-3">
      {block.title && <p className="text-sm font-semibold mb-2">{block.title}</p>}
      <ul className="space-y-2">
        {items.map((it, i) => (
          <li key={it.id || i} className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 accent-primary"
              checked={!!it.checked}
              onChange={() =>
                setItems((prev) => prev.map((x, j) => (j === i ? { ...x, checked: !x.checked } : x)))
              }
            />
            <span className={it.checked ? "line-through text-muted-foreground" : ""}>{it.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CardsBlock({ block }: { block: Extract<ResponseBlock, { type: "cards" }> }) {
  const cols =
    block.columns === 1
      ? "grid-cols-1"
      : block.columns === 3
        ? "grid-cols-1 sm:grid-cols-3"
        : "grid-cols-1 sm:grid-cols-2";
  return (
    <div className="my-3 space-y-2">
      {block.title && <p className="text-sm font-semibold">{block.title}</p>}
      <div className={`grid gap-2 ${cols}`}>
        {block.items.map((it, i) => (
          <div key={i} className="rounded-xl border border-border bg-card/50 p-3">
            <p className="text-sm font-semibold">{it.title}</p>
            {it.body && <p className="text-xs text-muted-foreground mt-1 leading-relaxed whitespace-pre-wrap">{it.body}</p>}
            {it.footer && <p className="text-[11px] text-muted-foreground mt-2 border-t border-border pt-1.5">{it.footer}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

function TableBlock({ block }: { block: Extract<ResponseBlock, { type: "table" }> }) {
  return (
    <div className="my-3">
      {block.title && <p className="text-sm font-semibold mb-2">{block.title}</p>}
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="bg-muted/50">
              {block.headers.map((h, i) => (
                <th key={i} className="px-3 py-2 text-left font-medium whitespace-nowrap">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, ri) => (
              <tr key={ri} className="border-t border-border">
                {row.map((cell, ci) => (
                  <td key={ci} className="px-3 py-2 align-top">
                    {String(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TimelineBlock({ block }: { block: Extract<ResponseBlock, { type: "timeline" }> }) {
  return (
    <div className="my-3 rounded-xl border border-border bg-card/40 p-3">
      {block.title && <p className="text-sm font-semibold mb-3">{block.title}</p>}
      <ol className="relative border-l border-border ml-2 space-y-4">
        {block.items.map((it, i) => (
          <li key={i} className="ml-4">
            <span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full bg-primary" />
            {it.time && <p className="text-[11px] text-muted-foreground font-mono">{it.time}</p>}
            <p className="text-sm font-medium">{it.title}</p>
            {it.body && <p className="text-xs text-muted-foreground mt-0.5 whitespace-pre-wrap">{it.body}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}

function BlockView({
  block,
  onImageClick,
  onAction,
}: {
  block: ResponseBlock;
  onImageClick?: (url: string, title?: string) => void;
  onAction?: (action: ResponseAction) => void;
}) {
  switch (block.type) {
    case "markdown":
      return <LenoryMarkdown content={block.content} onImageClick={onImageClick} />;
    case "callout":
      return <CalloutBlock block={block} />;
    case "checklist":
      return <ChecklistBlock block={block} />;
    case "chart":
      return <ChartBlock block={block} />;
    case "cards":
      return <CardsBlock block={block} />;
    case "table":
      return <TableBlock block={block} />;
    case "code":
      return (
        <CodeBlock className={block.language ? `language-${block.language}` : undefined} filename={block.filename}>
          {block.code}
        </CodeBlock>
      );
    case "progress":
      return (
        <div className="my-3 space-y-1.5">
          {block.label && <p className="text-xs text-muted-foreground">{block.label}</p>}
          <Progress value={Math.min(100, (block.value / (block.max || 100)) * 100)} className="h-2" />
        </div>
      );
    case "sources":
      return (
        <div className="my-3 flex flex-wrap gap-2">
          {block.items.map((s, i) => (
            <a
              key={i}
              href={s.url || "#"}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-1 text-xs hover:bg-muted"
            >
              <span className="truncate font-medium">{s.title}</span>
              {s.url && <ExternalLink className="w-3 h-3 shrink-0 opacity-70" />}
            </a>
          ))}
        </div>
      );
    case "images":
      return (
        <div className="my-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
          {block.items.map((img, i) => (
            <button
              key={i}
              type="button"
              className="rounded-xl border border-border overflow-hidden text-left"
              onClick={() => onImageClick?.(img.url, img.alt || img.caption)}
            >
              <img src={img.url} alt={img.alt || ""} className="w-full h-40 object-cover" loading="lazy" />
              {img.caption && <p className="text-[11px] text-muted-foreground px-2 py-1.5">{img.caption}</p>}
            </button>
          ))}
        </div>
      );
    case "form":
      return <FormBlock block={block} onAction={onAction} />;
    case "mermaid":
      return <MermaidBlock title={block.title} diagram={block.diagram} />;
    case "timeline":
      return <TimelineBlock block={block} />;
    case "calculator":
      return <CalculatorBlock block={block} />;
    default:
      return null;
  }
}

export function ResponseRenderer({
  content,
  streaming = false,
  onImageClick,
  onAction,
}: {
  content: string;
  streaming?: boolean;
  onImageClick?: (url: string, title?: string) => void;
  onAction?: (action: ResponseAction) => void;
}) {
  const parsed = useMemo(() => parseChatResponse(content, { streaming }), [content, streaming]);

  if (!content?.trim()) return null;

  return (
    <div className="space-y-1 min-w-0">
      {parsed.segments.map((seg, i) =>
        seg.kind === "markdown" ? (
          <LenoryMarkdown key={i} content={seg.content} onImageClick={onImageClick} />
        ) : (
          <div key={i} className="space-y-1">
            {seg.response.blocks.map((b, j) => (
              <BlockView key={j} block={b} onImageClick={onImageClick} onAction={onAction} />
            ))}
          </div>
        )
      )}
      {parsed.streamingStructured && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground py-1">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Building structured view…
        </div>
      )}
    </div>
  );
}
