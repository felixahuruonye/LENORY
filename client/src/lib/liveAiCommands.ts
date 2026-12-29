export type LiveAiVoiceCommand = "end_call" | "stop_speaking";

/**
 * Parse short, direct call-control phrases. Requiring an imperative phrase
 * prevents ordinary questions mentioning a call from hanging up accidentally.
 */
export function getLiveAiVoiceCommand(transcript: string): LiveAiVoiceCommand | null {
  const normalized = String(transcript || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\\p{L}\\p{N}\\s]/gu, " ")
    .replace(/\\s+/g, " ")
    .trim();
  const withoutWakePrefix = normalized.replace(/^(?:hey )?lenor(?:y|i) /, "").trim();
  const phrase = withoutWakePrefix.replace(/^(?:please )/, "").replace(/(?: please| now)$/, "").trim();

  if (/^(?:end|hang up|disconnect|close|finish)(?: the)? (?:call|voice call|conversation|session)$/.test(phrase)) {
    return "end_call";
  }
  if (/^(?:goodbye|bye)(?: lenor(?:y|i))?$/.test(phrase)) return "end_call";
  if (/^(?:stop|pause) (?:talking|speaking)$/.test(phrase) || /^(?:be quiet|stop talking)$/.test(phrase)) {
    return "stop_speaking";
  }
  return null;
}
