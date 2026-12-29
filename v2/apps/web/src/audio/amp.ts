/**
 * The way of the guitar to the master: straight, or through a clean amp with its speaker and a small room. The
 * recordings are of a guitar plugged straight in, and dry; the amp takes the boxiness out and the fizz off, and the room
 * lets a note end somewhere. All of it is made here, in code.
 */

/** Length of the room's sound, seconds: it has died away well before. */
const ROOM_SECONDS = 0.7;
/** How much of the room is mixed in. */
const ROOM_LEVEL = 0.28;
/** The room's first echoes: seconds after the note, and how loud. */
const ECHOES: readonly (readonly [number, number])[] = [
  [0.013, 0.7],
  [0.019, -0.5],
  [0.027, 0.42],
  [0.036, -0.3],
];
/** How hard the amp is driven: it rounds off a loud chord and leaves a soft note alone. */
const DRIVE = 1.6;
/** Changing over takes this time constant, seconds: no click. */
const CHANGE_SECONDS = 0.01;

/** The room as an impulse: its echoes, and noise that fades and darkens. The same on every run. */
export function roomImpulse(sampleRate: number): Float32Array<ArrayBuffer> {
  const x = new Float32Array(Math.round(ROOM_SECONDS * sampleRate));
  let seed = 7;
  let low = 0;
  for (let i = 0; i < x.length; i++) {
    seed = (seed * 16807) % 2147483647;
    const t = i / sampleRate;
    low += (0.55 - 0.45 * Math.min(1, t / 0.4)) * (seed / 1073741823.5 - 1 - low);
    x[i] = t < 0.012 ? 0 : low * Math.exp(-t / 0.13);
  }
  for (const [t, level] of ECHOES) {
    const i = Math.round(t * sampleRate);
    x[i] = (x[i] ?? 0) + level;
  }
  return x;
}

/** The guitar's bus into `output`. The amp is made when it is first asked for, and takes no work while it is off. */
export function createGuitarBus(ctx: BaseAudioContext, output: AudioNode): { input: AudioNode; setAmp(on: boolean): void } {
  const input = ctx.createGain();
  const straight = ctx.createGain();
  input.connect(straight);
  straight.connect(output);
  let amp: { from: GainNode; to: GainNode } | undefined;
  let on = false;

  const make = (): { from: GainNode; to: GainNode } => {
    const from = ctx.createGain();
    let last: AudioNode = from;
    const then = (node: AudioNode): void => {
      last.connect(node);
      last = node;
    };
    const eq = (type: BiquadFilterType, hz: number, q: number, db = 0): void => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = hz;
      f.Q.value = q;
      f.gain.value = db;
      then(f);
    };
    eq("highpass", 85, 0.7);
    const curve = new Float32Array(2049);
    for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(DRIVE * (i / 1024 - 1)) / DRIVE;
    const shaper = ctx.createWaveShaper();
    shaper.curve = curve;
    then(shaper);
    eq("peaking", 400, 0.8, -2.5);
    eq("peaking", 2400, 0.9, 4);
    // The speaker: nothing over 5 kHz to speak of.
    eq("lowpass", 5200, 0.54);
    eq("lowpass", 5200, 1.3);
    const to = ctx.createGain();
    to.gain.value = 0;
    last.connect(to);
    const room = ctx.createConvolver();
    const impulse = roomImpulse(ctx.sampleRate);
    const buffer = ctx.createBuffer(1, impulse.length, ctx.sampleRate);
    buffer.copyToChannel(impulse, 0);
    room.buffer = buffer;
    const wet = ctx.createGain();
    wet.gain.value = ROOM_LEVEL;
    last.connect(room);
    room.connect(wet);
    wet.connect(to);
    to.connect(output);
    return { from, to };
  };

  return {
    input,
    setAmp(next) {
      if (next === on) return;
      on = next;
      if (amp === undefined) amp = make();
      const now = ctx.currentTime;
      straight.gain.setTargetAtTime(on ? 0 : 1, now, CHANGE_SECONDS);
      amp.to.gain.setTargetAtTime(on ? 1 : 0, now, CHANGE_SECONDS);
      if (on) input.connect(amp.from);
      else input.disconnect(amp.from);
    },
  };
}
