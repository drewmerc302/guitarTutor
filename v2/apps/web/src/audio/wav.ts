/**
 * Minimal WAV codec for the sample files: mono 16-bit PCM out, 16-bit PCM in
 * (first channel when there are several). Pure; no Web Audio.
 */

/** Encodes mono PCM in [-1, 1] as a 16-bit little-endian WAV file. Samples are clamped and rounded to the nearest step. */
export function encodeWav(pcm: Float32Array, sampleRate: number): Uint8Array<ArrayBuffer> {
  const data = pcm.length * 2;
  const bytes = new Uint8Array(44 + data);
  const view = new DataView(bytes.buffer);
  const ascii = (at: number, s: string): void => {
    for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i));
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + data, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, data, true);
  for (let i = 0; i < pcm.length; i++) {
    const v = Math.max(-1, Math.min(1, pcm[i] as number));
    view.setInt16(44 + 2 * i, Math.round(v * 32767), true);
  }
  return bytes;
}

/** A decoded WAV file: the first channel as floats in [-1, 1]. */
export interface DecodedWav {
  sampleRate: number;
  data: Float32Array<ArrayBuffer>;
}

/** Decodes a 16-bit PCM WAV file (first channel), or `undefined` when the bytes are not one. */
export function decodeWav(bytes: Uint8Array): DecodedWav | undefined {
  if (bytes.length < 12) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number): string => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return undefined;
  let fmt: { channels: number; sampleRate: number; bits: number; format: number } | undefined;
  let at = 12;
  while (at + 8 <= bytes.length) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (body + size > bytes.length) return undefined;
    if (id === "fmt " && size >= 16) {
      fmt = {
        format: view.getUint16(body, true),
        channels: view.getUint16(body + 2, true),
        sampleRate: view.getUint32(body + 4, true),
        bits: view.getUint16(body + 14, true),
      };
    } else if (id === "data") {
      if (fmt === undefined || fmt.format !== 1 || fmt.bits !== 16 || fmt.channels < 1 || fmt.sampleRate <= 0) return undefined;
      const frames = Math.floor(size / (2 * fmt.channels));
      const data = new Float32Array(frames);
      for (let i = 0; i < frames; i++) data[i] = Math.max(-1, view.getInt16(body + 2 * fmt.channels * i, true) / 32767);
      return { sampleRate: fmt.sampleRate, data };
    }
    at = body + size + (size % 2);
  }
  return undefined;
}
