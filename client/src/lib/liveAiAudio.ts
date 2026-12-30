/** Encode mono signed PCM16 samples as a browser-compatible WAV file. */
export function encodePcm16Wav(samples: ArrayLike<number>, sampleRate = 16000): ArrayBuffer {
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 48000) throw new Error("Invalid WAV sample rate");
  const count = Math.max(0, Math.floor(samples.length));
  const buffer = new ArrayBuffer(44 + count * 2);
  const view = new DataView(buffer);
  const write = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
  write(0, "RIFF"); view.setUint32(4, 36 + count * 2, true); write(8, "WAVE");
  write(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true);
  view.setUint16(34, 16, true); write(36, "data"); view.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i++) view.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(Number(samples[i]) || 0))), true);
  return buffer;
}

/** Convert Float32 microphone audio to mono signed PCM16 at the target rate. */
export function downsampleToPcm16(input: Float32Array, inputRate: number, targetRate = 16000): number[] {
  if (!Number.isFinite(inputRate) || inputRate <= 0 || !Number.isFinite(targetRate) || targetRate <= 0) return [];
  const ratio = inputRate / targetRate;
  const length = Math.floor(input.length / ratio);
  const output = new Array<number>(length);
  for (let i = 0; i < length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.max(start + 1, Math.min(input.length, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j] || 0;
    const value = Math.max(-1, Math.min(1, sum / Math.max(1, end - start)));
    output[i] = value < 0 ? Math.round(value * 32768) : Math.round(value * 32767);
  }
  return output;
}

export const LIVE_AI_SILENCE_TAIL_MS = 1200;

export function getLiveAiSilenceTailBlocks(sampleRate: number, blockSamples: number, tailMs = LIVE_AI_SILENCE_TAIL_MS): number {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0 || !Number.isFinite(blockSamples) || blockSamples <= 0 || !Number.isFinite(tailMs) || tailMs <= 0) return 1;
  return Math.max(1, Math.ceil((sampleRate * tailMs) / (1000 * blockSamples)));
}
