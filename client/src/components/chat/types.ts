/** Structured response protocol for LENORY chat (never shown as raw JSON). */

export type ResponseBlockType =
  | "markdown"
  | "callout"
  | "checklist"
  | "chart"
  | "cards"
  | "sources"
  | "images"
  | "table"
  | "code"
  | "progress";

export type ChartKind = "bar" | "line" | "pie";

export type ResponseBlock =
  | { type: "markdown"; content: string }
  | { type: "callout"; variant?: "info" | "warning" | "success" | "tip"; title?: string; content: string }
  | { type: "checklist"; title?: string; items: { id?: string; label: string; checked?: boolean }[] }
  | {
      type: "chart";
      kind: ChartKind;
      title?: string;
      xKey?: string;
      series?: { key: string; label?: string; color?: string }[];
      data: Record<string, string | number>[];
    }
  | {
      type: "cards";
      title?: string;
      columns?: 1 | 2 | 3;
      items: { title: string; body?: string; footer?: string }[];
    }
  | {
      type: "sources";
      items: { title: string; url?: string; snippet?: string }[];
    }
  | {
      type: "images";
      items: { url: string; alt?: string; caption?: string }[];
    }
  | {
      type: "table";
      title?: string;
      headers: string[];
      rows: (string | number)[][];
    }
  | {
      type: "code";
      language?: string;
      code: string;
      filename?: string;
    }
  | {
      type: "progress";
      label?: string;
      value: number;
      max?: number;
    };

export type StructuredResponse = {
  version: 1;
  blocks: ResponseBlock[];
};
