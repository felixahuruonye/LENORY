/**
 * Small, deterministic expression evaluator for educational graphing.
 * It intentionally supports a restricted grammar and never uses eval/Function.
 */
type Token = { type: "number" | "identifier" | "symbol"; value: string };

const FUNCTION_MAP: Record<string, { min: number; max: number; run: (...values: number[]) => number }> = {
  sin: { min: 1, max: 1, run: Math.sin }, cos: { min: 1, max: 1, run: Math.cos },
  tan: { min: 1, max: 1, run: Math.tan }, asin: { min: 1, max: 1, run: Math.asin },
  acos: { min: 1, max: 1, run: Math.acos }, atan: { min: 1, max: 1, run: Math.atan },
  sinh: { min: 1, max: 1, run: Math.sinh }, cosh: { min: 1, max: 1, run: Math.cosh },
  tanh: { min: 1, max: 1, run: Math.tanh }, sqrt: { min: 1, max: 1, run: Math.sqrt },
  abs: { min: 1, max: 1, run: Math.abs }, ln: { min: 1, max: 1, run: Math.log },
  log: { min: 1, max: 1, run: Math.log10 }, log10: { min: 1, max: 1, run: Math.log10 },
  exp: { min: 1, max: 1, run: Math.exp }, floor: { min: 1, max: 1, run: Math.floor },
  ceil: { min: 1, max: 1, run: Math.ceil }, round: { min: 1, max: 1, run: Math.round },
  min: { min: 1, max: 8, run: Math.min }, max: { min: 1, max: 8, run: Math.max },
  pow: { min: 2, max: 2, run: Math.pow },
};
const RESERVED = new Set(["x", "pi", "e", ...Object.keys(FUNCTION_MAP)]);

function tokenize(expression: string): Token[] {
  const input = String(expression || "").trim();
  if (!input || input.length > 160) throw new Error("Each equation must be 1–160 characters.");
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const rest = input.slice(i);
    if (/^\s+/.test(rest)) { i += rest.match(/^\s+/)![0].length; continue; }
    const number = rest.match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i);
    if (number) {
      tokens.push({ type: "number", value: number[0] });
      i += number[0].length;
    } else {
      const identifier = rest.match(/^[A-Za-z_][A-Za-z0-9_]*/);
      if (identifier) {
        tokens.push({ type: "identifier", value: identifier[0].toLowerCase() });
        i += identifier[0].length;
      } else if (/^[+\-*/^(),]$/.test(input[i])) {
        tokens.push({ type: "symbol", value: input[i++] });
      } else {
        throw new Error("Equation contains an unsupported character or operator.");
      }
    }
    if (tokens.length > 256) throw new Error("Equation is too complex.");
  }
  return tokens;
}

function evaluateAt(expression: string, x: number, constants: Record<string, number>): number {
  const tokens = tokenize(expression);
  let index = 0;
  const peek = () => tokens[index];
  const take = () => tokens[index++];

  function primary(): number {
    const token = take();
    if (!token) throw new Error("Equation ended unexpectedly.");
    if (token.type === "number") return Number(token.value);
    if (token.value === "(") {
      const value = addSub();
      if (take()?.value !== ")") throw new Error("Equation has an unmatched parenthesis.");
      return value;
    }
    if (token.type !== "identifier") throw new Error("Expected a number, variable or function.");
    const name = token.value;
    if (peek()?.value === "(") {
      take();
      const args: number[] = [];
      if (peek()?.value !== ")") {
        while (true) {
          args.push(addSub());
          if (peek()?.value !== ",") break;
          take();
        }
      }
      if (take()?.value !== ")") throw new Error("Function call has an unmatched parenthesis.");
      const fn = FUNCTION_MAP[name];
      if (!fn || args.length < fn.min || args.length > fn.max) throw new Error(`Unsupported function or argument count: ${name}.`);
      return fn.run(...args);
    }
    if (name === "x") return x;
    if (name === "pi") return Math.PI;
    if (name === "e") return Math.E;
    if (Object.prototype.hasOwnProperty.call(constants, name)) return constants[name];
    throw new Error(`Unknown variable: ${name}. Add it to constants or use x.`);
  }

  function power(): number {
    const left = primary();
    if (peek()?.value === "^") { take(); return Math.pow(left, unary()); }
    return left;
  }
  function unary(): number {
    if (peek()?.value === "+") { take(); return unary(); }
    if (peek()?.value === "-") { take(); return -unary(); }
    return power();
  }
  function mulDiv(): number {
    let value = unary();
    while (peek()?.value === "*" || peek()?.value === "/") {
      const op = take()!.value;
      const right = unary();
      if (op === "/" && right === 0) throw new Error("Division by zero in equation.");
      value = op === "*" ? value * right : value / right;
    }
    return value;
  }
  function addSub(): number {
    let value = mulDiv();
    while (peek()?.value === "+" || peek()?.value === "-") {
      const op = take()!.value;
      const right = mulDiv();
      value = op === "+" ? value + right : value - right;
    }
    return value;
  }

  const result = addSub();
  if (index !== tokens.length) throw new Error("Equation contains unexpected trailing input.");
  return result;
}

export interface EquationInput { name: string; expression: string }

export function computeEquationSeries(
  equations: EquationInput[],
  xMin = -10,
  xMax = 10,
  samples = 51,
  constants: Record<string, number> = {},
): { name: string; points: [number, number][] }[] {
  if (!Array.isArray(equations) || equations.length < 1 || equations.length > 6) throw new Error("Provide between one and six equations.");
  if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMin >= xMax || Math.abs(xMin) > 1e9 || Math.abs(xMax) > 1e9) {
    throw new Error("Equation graph range must contain finite increasing x_min and x_max values.");
  }
  if (!Number.isInteger(samples) || samples < 2 || samples > 201 || equations.length * samples > 400) throw new Error("Equation graphs support 2–201 samples per equation and 400 total plotted points.");
  const entries = Object.entries(constants || {});
  if (entries.length > 16) throw new Error("Use no more than 16 numeric constants.");
  const safeConstants: Record<string, number> = {};
  for (const [rawName, value] of entries) {
    const name = rawName.toLowerCase();
    if (!/^[a-z_][a-z0-9_]*$/.test(name) || RESERVED.has(name) || !Number.isFinite(value) || Math.abs(value) > 1e12) {
      throw new Error(`Invalid equation constant: ${rawName}.`);
    }
    safeConstants[name] = value;
  }
  return equations.map((equation) => {
    const name = String(equation?.name || equation?.expression || "f(x)").slice(0, 60);
    const expression = String(equation?.expression || "").trim();
    if (!expression) throw new Error("Every equation needs an expression.");
    // Parse once before sampling so malformed syntax is reported immediately.
    tokenize(expression);
    const points: [number, number][] = [];
    for (let i = 0; i < samples; i++) {
      const x = xMin + (xMax - xMin) * i / (samples - 1);
      try {
        const y = evaluateAt(expression, x, safeConstants);
        if (Number.isFinite(y) && Math.abs(y) <= 1e12) {
          points.push([Number(x.toPrecision(12)), Number(y.toPrecision(12))]);
        }
      } catch {
        // Undefined samples (e.g. a vertical asymptote) are omitted.
      }
    }
    if (points.length < 2) throw new Error(`Equation "${name}" did not produce enough finite graph points.`);
    return { name, points };
  });
}
