export type PrivacyAction = "allow" | "redact" | "block";
export interface PrivacyInspection<T = unknown> {
  action: PrivacyAction;
  value: T;
  redactions: string[];
  blockedReason?: string;
}

const SECRET_PATTERNS: Array<[string, RegExp]> = [
  ["private_key", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i],
  ["bearer_token", /\bBearer\s+[A-Za-z0-9._~+\/-]{20,}/i],
  ["jwt", /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/],
  ["openai_key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/],
  ["google_api_key", /\bAIza[0-9A-Za-z_-]{30,}\b/],
  ["github_token", /\bgh[pousr]_[A-Za-z0-9]{25,}\b/],
  ["slack_token", /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/],
  ["credential_assignment", /\b(?:password|passwd|secret|api[_ -]?key|access[_ -]?token|refresh[_ -]?token)\s*[:=]\s*["']?[^\s,"';]{8,}/i],
];

function passesLuhn(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let doubleDigit = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (doubleDigit) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
    doubleDigit = !doubleDigit;
  }
  return sum % 10 === 0;
}

function inspectText(input: string): { value: string; blocked?: string; redactions: string[] } {
  for (const [category, pattern] of SECRET_PATTERNS) {
    if (pattern.test(input)) return { value: input, blocked: category, redactions: [] };
  }

  const cardCandidate = input.match(/\b(?:\d[ -]*?){13,19}\b/g) || [];
  if (cardCandidate.some(passesLuhn)) return { value: input, blocked: "payment_card_details", redactions: [] };

  let value = input;
  const redactions: string[] = [];
  const apply = (pattern: RegExp, replacement: string, category: string) => {
    const next = value.replace(pattern, replacement);
    if (next !== value) {
      value = next;
      redactions.push(category);
    }
  };

  apply(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]", "email");
  apply(/\b(?:\+234|234|0)[\s-]?(?:70|80|81|90|91)[\s-]?\d{3}[\s-]?\d{4}\b/g, "[REDACTED_PHONE]", "phone");
  apply(/\b(?:nin|bvn|national\s+id|identity\s+number)\s*[:#-]?\s*\d{11}\b/gi, "[REDACTED_ID_NUMBER]", "government_id");
  apply(/\b(?:matric(?:ulation)?(?:\s+(?:no|number))?|student\s+id|registration\s+(?:no|number))\s*[:#-]?\s*[A-Z0-9/-]{5,}\b/gi, "[REDACTED_STUDENT_ID]", "student_identifier");
  apply(/\b(?:account\s+(?:no|number)|bank\s+account)\s*[:#-]?\s*\d{10}\b/gi, "[REDACTED_ACCOUNT_NUMBER]", "bank_account");
  return { value, redactions: [...new Set(redactions)] };
}

function walk(value: unknown, redactions: Set<string>): { value: unknown; blocked?: string } {
  if (typeof value === "string") {
    // Binary payloads are inspected after OCR/transcription extraction, not as base64.
    if (/^data:(?:image|audio|application)\//i.test(value)) return { value };
    if (value.length > 2_000_000) return { value, blocked: "payload_too_large" };
    const result = inspectText(value);
    result.redactions.forEach((x) => redactions.add(x));
    return { value: result.value, blocked: result.blocked };
  }
  if (Array.isArray(value)) {
    const output: unknown[] = [];
    for (const item of value) {
      const result = walk(item, redactions);
      if (result.blocked) return { value, blocked: result.blocked };
      output.push(result.value);
    }
    return { value: output };
  }
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (/^(?:image|audio|binary|base64|data)$/i.test(key)) { output[key] = item; continue; }
      const result = walk(item, redactions);
      if (result.blocked) return { value, blocked: result.blocked };
      output[key] = result.value;
    }
    return { value: output };
  }
  return { value };
}

export function inspectAndRedactAiPayload<T>(payload: T): PrivacyInspection<T> {
  const redactions = new Set<string>();
  const result = walk(payload, redactions);
  if (result.blocked) {
    return {
      action: "block",
      value: payload,
      redactions: [],
      blockedReason: result.blocked === "payload_too_large"
        ? "This input is too large for a safe privacy scan. Split the document into smaller parts and try again."
        : "This request appears to contain credentials or payment details. Remove them before sending the request to an AI provider.",
    };
  }
  return {
    action: redactions.size ? "redact" : "allow",
    value: result.value as T,
    redactions: [...redactions],
  };
}

export function isAiRequestPath(path: string): boolean {
  return /^\/api\/(?:chat|live-ai|voice|kb|notes|documents|study|cbt|exam|course|learning|ai-fix-text|summarize-and-correct|image|builder|automation|projects)(?:\/|$)/i.test(path);
}
