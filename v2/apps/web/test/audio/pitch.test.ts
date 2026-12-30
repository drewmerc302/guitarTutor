import { describe, expect, it } from "vitest";
import { PITCH_SAMPLES, pitchOf } from "../../src/audio/pitch";

const RATE = 48_000;
/** A string: its tone with the overtones over it, the second louder than the first as on a thick string. */
const string = (hz: number, loud = 0.1): Float32Array =>
  Float32Array.from({ length: PITCH_SAMPLES }, (_, i) => loud * [0.6, 1, 0.5, 0.35, 0.2].reduce((sum, a, n) => sum + a * Math.sin((2 * Math.PI * hz * (n + 1) * i) / RATE + n), 0));
const cents = (a: number, b: number): number => 1200 * Math.log2(a / b);

describe("pitchOf", () => {
  it.each([65.41, 82.41, 110, 146.83, 196, 246.94, 329.63])("hears a string at %f Hz to within a cent, in tune or not", (hz) => {
    for (const off of [-40, -7, 0, 13, 45]) {
      const real = hz * 2 ** (off / 1200);
      for (const rate of [string(real), string(real, 0.004)]) expect(Math.abs(cents(pitchOf(rate, RATE) ?? 1, real))).toBeLessThan(1);
    }
  });

  it("hears nothing in silence, in noise and in a strum", () => {
    let seed = 1;
    const noise = (): number => (seed = (seed * 16807) % 2147483647) / 1073741823 - 1;
    expect(pitchOf(new Float32Array(PITCH_SAMPLES), RATE)).toBeNull();
    expect(pitchOf(Float32Array.from({ length: PITCH_SAMPLES }, () => 0.1 * noise()), RATE)).toBeNull();
    const chord = [82.41, 116.54, 155.56, 207.65].map((hz) => string(hz));
    expect(pitchOf(chord[0]!.map((x, i) => x + chord[1]![i]! + chord[2]![i]! + chord[3]![i]!), RATE)).toBeNull();
  });
});

