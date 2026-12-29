/**
 * Calculate how many microphone processing blocks to keep forwarding after
 * speech stops. Deepgram Flux's end-of-turn timeout advances on received audio,
 * so a short fixed block count can strand a completed utterance.
 */
export function getLiveAiSilenceTailBlocks(
  sampleRate: number,
  blockSamples: number,
  tailMs = 4500,
): number {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) return 1;
  if (!Number.isFinite(blockSamples) || blockSamples <= 0) return 1;
  if (!Number.isFinite(tailMs) || tailMs <= 0) return 1;
  return Math.max(1, Math.ceil((sampleRate * tailMs) / (1000 * blockSamples)));
}
