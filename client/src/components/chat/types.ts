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
  | "progress"
  | "form"
  | "mermaid"
  | "timeline"
  | "calculator";

export type ChartKind = "bar" | "line" | "pie";

export type FormFieldType =
  | "text"
  | "email"
  | "number"
  | "textarea"
  | "select"
  | "radio"
  | "checkbox"
  | "date"
  | "slider"
  | "segmented";

export type FormField = {
  id: string;
  type: FormFieldType;
  label: string;
  placeholder?: string;
  required?: boolean;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  defaultValue?: string | number | boolean | string[];
};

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
    }
  | {
      type: "form";
      title?: string;
      description?: string;
      submitLabel?: string;
      fields: FormField[];
    }
  | {
      type: "mermaid";
      title?: string;
      diagram: string;
    }
  | {
      type: "timeline";
      title?: string;
      items: { time?: string; title: string; body?: string }[];
    }
  | {
      type: "calculator";
      title?: string;
      expressionHint?: string;
      fields: { id: string; label: string; defaultValue?: number }[];
      /** Safe expression using field ids as variables, e.g. "a + b * c" */
      formula: string;
      resultLabel?: string;
    };

export type StructuredResponse = {
  version: 1;
  blocks: ResponseBlock[];
};

export type ResponseAction =
  | { type: "form_submit"; title?: string; values: Record<string, unknown> }
  | { type: "checklist_change"; items: { id?: string; label: string; checked?: boolean }[] };
