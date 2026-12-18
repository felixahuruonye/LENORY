import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { FormField, ResponseBlock, ResponseAction } from "../types";

function initialValues(fields: FormField[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    if (f.defaultValue !== undefined) out[f.id] = f.defaultValue;
    else if (f.type === "checkbox") out[f.id] = false;
    else if (f.type === "slider") out[f.id] = f.min ?? 0;
    else out[f.id] = "";
  }
  return out;
}

export function FormBlock({
  block,
  onAction,
}: {
  block: Extract<ResponseBlock, { type: "form" }>;
  onAction?: (action: ResponseAction) => void;
}) {
  const [values, setValues] = useState(() => initialValues(block.fields));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);

  const setVal = (id: string, v: unknown) => setValues((prev) => ({ ...prev, [id]: v }));

  const validate = () => {
    const next: Record<string, string> = {};
    for (const f of block.fields) {
      const v = values[f.id];
      if (f.required) {
        if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) {
          next[f.id] = "Required";
        }
      }
      if (f.type === "email" && v && typeof v === "string" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
        next[f.id] = "Enter a valid email";
      }
      if (f.type === "number" && v !== "" && v !== undefined && !Number.isFinite(Number(v))) {
        next[f.id] = "Enter a number";
      }
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    setSubmitted(true);
    onAction?.({ type: "form_submit", title: block.title, values: { ...values } });
  };

  return (
    <form onSubmit={onSubmit} className="my-3 rounded-xl border border-border bg-card/50 p-3 sm:p-4 space-y-3">
      {(block.title || block.description) && (
        <div>
          {block.title && <p className="text-sm font-semibold">{block.title}</p>}
          {block.description && <p className="text-xs text-muted-foreground mt-0.5">{block.description}</p>}
        </div>
      )}
      {block.fields.map((f) => (
        <div key={f.id} className="space-y-1">
          <label className="text-xs font-medium text-foreground" htmlFor={`lenory-form-${f.id}`}>
            {f.label}
            {f.required ? <span className="text-destructive"> *</span> : null}
          </label>
          <FieldInput field={f} value={values[f.id]} onChange={(v) => setVal(f.id, v)} />
          {errors[f.id] && <p className="text-[11px] text-destructive">{errors[f.id]}</p>}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button type="submit" size="sm">
          {block.submitLabel || "Submit"}
        </Button>
        {submitted && <span className="text-xs text-emerald-500">Saved in this chat view</span>}
      </div>
    </form>
  );
}

function FieldInput({
  field,
  value,
  onChange,
}: {
  field: FormField;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const id = `lenory-form-${field.id}`;
  const common = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm";

  switch (field.type) {
    case "textarea":
      return (
        <textarea
          id={id}
          className={`${common} min-h-[80px] resize-y`}
          placeholder={field.placeholder}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case "select":
      return (
        <select id={id} className={common} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
          <option value="">Select…</option>
          {(field.options || []).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    case "radio":
      return (
        <div className="space-y-1.5">
          {(field.options || []).map((o) => (
            <label key={o.value} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name={id}
                checked={String(value) === o.value}
                onChange={() => onChange(o.value)}
                className="accent-primary"
              />
              {o.label}
            </label>
          ))}
        </div>
      );
    case "checkbox":
      return (
        <label className="flex items-center gap-2 text-sm">
          <input
            id={id}
            type="checkbox"
            checked={Boolean(value)}
            onChange={(e) => onChange(e.target.checked)}
            className="accent-primary"
          />
          {field.placeholder || "Yes"}
        </label>
      );
    case "slider": {
      const min = field.min ?? 0;
      const max = field.max ?? 100;
      const step = field.step ?? 1;
      const n = Number(value ?? min);
      return (
        <div className="flex items-center gap-3">
          <input
            id={id}
            type="range"
            min={min}
            max={max}
            step={step}
            value={n}
            onChange={(e) => onChange(Number(e.target.value))}
            className="flex-1 accent-primary"
          />
          <span className="text-xs font-mono tabular-nums w-10 text-right">{n}</span>
        </div>
      );
    }
    case "segmented":
      return (
        <div className="flex flex-wrap gap-1 rounded-lg border border-border p-1 bg-muted/30">
          {(field.options || []).map((o) => {
            const active = String(value) === o.value;
            return (
              <button
                key={o.value}
                type="button"
                onClick={() => onChange(o.value)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition ${
                  active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      );
    case "date":
      return (
        <Input id={id} type="date" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />
      );
    case "number":
      return (
        <Input
          id={id}
          type="number"
          placeholder={field.placeholder}
          value={value === undefined || value === null ? "" : String(value)}
          min={field.min}
          max={field.max}
          step={field.step}
          onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))}
        />
      );
    case "email":
      return (
        <Input
          id={id}
          type="email"
          placeholder={field.placeholder || "you@example.com"}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    default:
      return (
        <Input
          id={id}
          type="text"
          placeholder={field.placeholder}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
}
