export type LiveAiSseEvent = {
  type?: string;
  [key: string]: unknown;
};

function parseFrame(frame: string): LiveAiSseEvent | null {
  const data = frame
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("\n");
  if (!data || data === "[DONE]") return null;
  try {
    const parsed = JSON.parse(data);
    return parsed && typeof parsed === "object" ? parsed as LiveAiSseEvent : null;
  } catch {
    return null;
  }
}

/** Incrementally parse JSON data events from a fetch() SSE response body. */
export function parseLiveAiSseChunk(
  buffer: string,
  chunk: string,
): { buffer: string; events: LiveAiSseEvent[] } {
  const frames = (buffer + chunk).split(/\r?\n\r?\n/);
  const remainder = frames.pop() || "";
  return {
    buffer: remainder,
    events: frames.map(parseFrame).filter((event): event is LiveAiSseEvent => event !== null),
  };
}

/** Parse a final unterminated frame when the response body closes. */
export function parseLiveAiSseFinal(buffer: string): LiveAiSseEvent[] {
  const event = parseFrame(buffer);
  return event ? [event] : [];
}

/** Return complete spoken sentences and retain the unfinished trailing text. */
export function takeLiveAiSentences(text: string): { sentences: string[]; remainder: string } {
  const sentences: string[] = [];
  let remainder = String(text || "");
  const sentencePattern = /^([\s\S]*?[.!?][)"'’”\]]*)(?:\s+|$)/;
  let match: RegExpMatchArray | null;
  while ((match = remainder.match(sentencePattern))) {
    const sentence = String(match[1] || "").trim();
    if (sentence) sentences.push(sentence);
    const consumed = match[0].length;
    if (!consumed) break;
    remainder = remainder.slice(consumed);
  }
  return { sentences, remainder };
}

export function normalizeLiveAiText(text: string): string {
  return String(text || "").replace(/\s+/g, " ").trim();
}
