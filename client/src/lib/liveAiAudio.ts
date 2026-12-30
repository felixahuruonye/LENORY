/**
 * Keep a short, bounded silence tail so Flux can detect the end of a turn
 * without making every reply wait several unnecessary seconds.
 */
export const LIVE_AI_SILENCE_TAIL_MS = 1800;

export function getLiveAiSilenceTailBlocks(
  sampleRate: number,
  blockSamples: number,
  tailMs = LIVE_AI_SILENCE_TAIL_MS,
): number {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) return 1;
  if (!Number.isFinite(blockSamples) || blockSamples <= 0) return 1;
  if (!Number.isFinite(tailMs) || tailMs <= 0) return 1;
  return Math.max(1, Math.ceil((sampleRate * tailMs) / (1000 * blockSamples)));
}
