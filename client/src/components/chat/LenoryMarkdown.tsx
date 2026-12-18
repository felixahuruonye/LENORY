import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { useState } from "react";
import { Check, Copy, ExternalLink, Download } from "lucide-react";

function highlightCode(code: string, lang?: string): string | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const hljs = require("highlight.js/lib/common");
    if (lang && hljs.getLanguage?.(lang)) return hljs.highlight(code, { language: lang }).value;
    return hljs.highlightAuto?.(code)?.value || null;
  } catch {
    return null;
  }
}

export function CodeBlock({ className, children, filename }: { className?: string; children: string; filename?: string }) {
  const [copied, setCopied] = useState(false);
  const lang = /language-([\w-]+)/.exec(className || "")?.[1] || "";
  const html = highlightCode(children, lang) || "";

  const copy = async () => {
    await navigator.clipboard.writeText(children);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="my-3 rounded-xl border border-border overflow-hidden bg-card/50">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-muted/40 border-b border-border text-xs text-muted-foreground">
        <span className="font-mono truncate">{filename || lang || "code"}</span>
        <button type="button" onClick={() => void copy()} className="inline-flex items-center gap-1 hover:text-foreground" data-testid="button-copy-code">
          {copied ? <Check className="w-3.5 h-3.5 text-green-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre className="p-4 text-sm font-mono leading-relaxed overflow-x-auto max-w-full">
        {html ? (
          <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <code className="whitespace-pre-wrap break-words">{children}</code>
        )}
      </pre>
    </div>
  );
}

export function LenoryMarkdown({
  content,
  onImageClick,
}: {
  content: string;
  onImageClick?: (url: string, title?: string) => void;
}) {
  if (!content) return null;
  return (
    <div
      className="prose dark:prose-invert max-w-none overflow-x-hidden text-[16px] sm:text-[17px] leading-7
      prose-p:my-2.5 prose-p:leading-7 prose-p:text-[16px] sm:prose-p:text-[17px]
      prose-headings:my-3.5 prose-headings:font-semibold prose-headings:tracking-tight
      prose-h1:text-2xl prose-h2:text-xl prose-h3:text-lg prose-h4:text-base
      prose-ul:my-2.5 prose-ol:my-2.5 prose-li:my-1.5
      prose-blockquote:border-l-primary prose-blockquote:bg-primary/5 prose-blockquote:py-1 prose-blockquote:px-4 prose-blockquote:rounded-r-lg prose-blockquote:not-italic
      prose-strong:text-foreground prose-strong:font-semibold
      prose-a:text-primary
      prose-hr:my-4 prose-hr:border-border
      prose-table:my-0 prose-table:text-[15px]
      prose-th:bg-muted/50 prose-th:px-3 prose-th:py-2.5 prose-th:text-left
      prose-td:px-3 prose-td:py-2.5 prose-td:border-border"
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          code({ className, children, ...props }: any) {
            const isBlock = !!(props as any).inline === false || className?.includes("language-");
            const codeStr = String(children).replace(/\n$/, "");
            if (isBlock || className) {
              return <CodeBlock className={className}>{codeStr}</CodeBlock>;
            }
            return (
              <code className="bg-muted px-1.5 py-0.5 rounded text-[0.85em] font-mono text-primary" {...props}>
                {children}
              </code>
            );
          },
          table({ children }) {
            return (
              <div
                className="my-3 -mx-1 px-1 rounded-lg border border-border overflow-x-auto overscroll-x-contain touch-pan-x"
                style={{ WebkitOverflowScrolling: "touch" }}
                onTouchStart={(e) => e.stopPropagation()}
              >
                <table className="min-w-full text-[15px]">{children}</table>
              </div>
            );
          },
          img({ src, alt }) {
            if (!src) return null;
            return (
              <button
                type="button"
                onClick={() => onImageClick?.(String(src), String(alt || "Image"))}
                className="block max-w-full my-2 cursor-zoom-in rounded-lg overflow-hidden border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                aria-label={`View ${alt || "image"} full screen`}
              >
                <img src={String(src)} alt={String(alt || "")} className="max-w-full h-auto" loading="lazy" />
              </button>
            );
          },
          a({ href, children }) {
            if (!href) return <span>{children}</span>;
            if (href.includes("/api/assistant/artifacts/") || href.startsWith("/api/assistant/artifacts/")) {
              return (
                <a
                  href={href}
                  onClick={(e) => {
                    e.preventDefault();
                    const handler = (window as any).__lenoryDownloadArtifact;
                    if (typeof handler === "function") {
                      handler({ url: href, name: String(children) });
                    } else {
                      window.open(href, "_blank", "noopener,noreferrer");
                    }
                  }}
                  className="inline-flex items-center gap-1 text-primary underline underline-offset-2"
                >
                  {children}
                  <Download className="w-3 h-3" />
                </a>
              );
            }
            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline underline-offset-2 hover:text-primary/80 inline-flex items-center gap-0.5"
              >
                {children}
                <ExternalLink className="w-3 h-3 inline" />
              </a>
            );
          },
          input({ checked, ...props }: any) {
            if (props.type === "checkbox") {
              return (
                <input
                  type="checkbox"
                  checked={!!checked}
                  readOnly
                  className="mr-2 rounded border-border accent-primary"
                  {...props}
                />
              );
            }
            return <input {...props} />;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
