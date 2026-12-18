import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import type { ResponseBlock } from "../types";

function safeEval(formula: string, vars: Record<string, number>): number | null {
  // Only allow field ids and math operators already validated at parse time
  let expr = formula;
  for (const [id, val] of Object.entries(vars)) {
    expr = expr.replace(new RegExp(`\\b${id}\\b`, "g"), `(${Number(val)})`);
  }
  if (!/^[0-9+\-*/().\s]+$/.test(expr)) return null;
  try {
    // eslint-disable-next-line no-new-func
    const result = Function(`"use strict"; return (${expr});`)();
    return typeof result === "number" && Number.isFinite(result) ? result : null;
  } catch {
    return null;
  }
}

export function CalculatorBlock({ block }: { block: Extract<ResponseBlock, { type: "calculator" }> }) {
  const [vals, setVals] = useState<Record<string, number>>(() => {
    const o: Record<string, number> = {};
    for (const f of block.fields) o[f.id] = f.defaultValue ?? 0;
    return o;
  });

  const result = useMemo(() => safeEval(block.formula, vals), [block.formula, vals]);

  return (
    <div className="my-3 rounded-xl border border-border bg-card/50 p-3 sm:p-4 space-y-3">
      {block.title && <p className="text-sm font-semibold">{block.title}</p>}
      {block.expressionHint && <p className="text-xs text-muted-foreground">{block.expressionHint}</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {block.fields.map((f) => (
          <div key={f.id} className="space-y-1">
            <label className="text-xs font-medium" htmlFor={`calc-${f.id}`}>
              {f.label}
            </label>
            <Input
              id={`calc-${f.id}`}
              type="number"
              value={vals[f.id]}
              onChange={(e) => setVals((prev) => ({ ...prev, [f.id]: Number(e.target.value) }))}
            />
          </div>
        ))}
      </div>
      <div className="rounded-lg bg-primary/10 border border-primary/20 px-3 py-2 flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">{block.resultLabel || "Result"}</span>
        <span className="font-mono font-semibold tabular-nums">{result === null ? "—" : result}</span>
      </div>
    </div>
  );
}
