/**
 * The band of the Jam page: a player for each part, on the stage they share (stage.ts). What they play is given to it
 * as notes in beats (session/jamBallad.ts writes them); how it sounds is made here: the amps, the electric piano with
 * its sway from side to side, the echo of the picked guitar, and hands that are never quite the same twice.
 */

import { roomImpulse } from "./amp";
import { keysSample, type KeysSample } from "./keysSamples";
import { drumTakes, nearestSampleMidi, type KitPiece, type PitchedSample, type SampleSet } from "./samples";
import { createStage, eachPiece, seeded, toolsFor } from "./stage";

/** What can be turned off by itself. */
export type BandPart = "drums" | "bass" | "keys" | "guitars";

interface Played {
  /** Beats from the start of the round. */
  readonly at: number;
}
interface Held extends Played {
  readonly midi: number;
  /** How long it is held, in beats. */
  readonly beats: number;
}

/** A note of one of the players. */
export type BandNote =
  | (Played & { readonly player: "drums"; readonly piece: KitPiece; /** 0 to 1. */ readonly velocity: number; /** Seconds behind the beat. */ readonly late?: number })
  | (Held & { readonly player: "bass" | "picked"; /** 0 to 1. */ readonly level: number })
  | (Held & { readonly player: "keys"; /** 1 to 127. */ readonly velocity: number; /** Seconds after the first note of its chord. */ readonly late?: number })
  /** A chord through the loud amps, played twice, once on each side. */
  | (Played & { readonly player: "crunch"; readonly midis: readonly number[]; readonly beats: number; readonly level: number })
  | (Held & { readonly player: "pad" });

const PART_OF: Readonly<Record<BandNote["player"], BandPart>> = { drums: "drums", bass: "bass", keys: "keys", pad: "keys", picked: "guitars", crunch: "guitars" };

export type BandParts = Readonly<Record<BandPart, boolean>>;

export interface Band {
  /** Plays notes whose beat 0 is at `origin` on the clock of the context. They come in the order they start. */
  play(notes: readonly BandNote[], origin: number): void;
  setPart(part: BandPart, on: boolean): void;
  /** The echo and the sway go by the tempo. */
  setTempo(bpm: number): void;
  /** Ends what sounds and takes the stage down. Nothing can be played after that. */
  end(): void;
}

/** Notes take this long to start after their time, seconds, so that a hand that is early is never before it. */
const AHEAD = 0.006;
/** The band goes silent with this time constant, seconds, and its nodes are let go when the room has too. */
const END_SECONDS = 0.03;
const TAKEN_DOWN_MS = 500;

const KIT_LEVELS: Readonly<Record<KitPiece, number>> = { kick: 1, snare: 1, "hat-closed": 0.5, "hat-open": 0.42, ride: 0.5, crash: 0.62, "tom-high": 0.95, "tom-low": 1 };

export function createBand(ctx: BaseAudioContext, set: SampleSet, piano: readonly KeysSample[], to: AudioNode, options: { readonly bpm: number; readonly parts: BandParts }): Band {
  const { gain, eq, pan, shape, chain } = toolsFor(ctx);
  const stage = createStage(ctx, to);
  let beat = 60 / options.bpm;
  const on = { ...options.parts };
  const next = seeded(20270101);
  /** About 0, seldom over 1 either way. */
  const loose = (): number => next() + next() + next() - 1.5;
  /** What runs by itself and has to be stopped. */
  const running: AudioScheduledSourceNode[] = [];

  /** Each part has a switch on the way in, so that its echo and its room die away by themselves when it is turned off. */
  const switches: Readonly<Record<BandPart, GainNode[]>> = { drums: [], bass: [], keys: [], guitars: [] };
  const into = (part: BandPart, node: AudioNode): GainNode => {
    const g = gain(on[part] ? 1 : 0, node);
    switches[part].push(g);
    return g;
  };
  const kit = eachPiece((piece) => into("drums", stage.kit[piece]));
  const bassIn = into("bass", stage.bass);

  // The electric piano. It was recorded in one channel: a copy of it, a little late and never in tune for long, is added
  // on one side and taken away on the other, which makes it wide and cancels where there is only one speaker.
  const sway = ctx.createStereoPanner();
  const swaying = ctx.createOscillator();
  swaying.frequency.value = 1 / beat;
  swaying.connect(gain(0.28)).connect(sway.pan);
  swaying.start();
  running.push(swaying);
  const keysOut = gain(0.84, stage.master);
  keysOut.connect(gain(0.35, stage.room));
  sway.connect(keysOut);
  const keysAmp = eq("highshelf", 1800, 0.7, 6);
  const wide = ctx.createChannelMerger(2);
  keysAmp.connect(wide, 0, 0);
  keysAmp.connect(wide, 0, 1);
  const copy = ctx.createDelay(0.05);
  copy.delayTime.value = 0.014;
  const drift = ctx.createOscillator();
  drift.frequency.value = 0.45;
  drift.connect(gain(0.0006)).connect(copy.delayTime);
  drift.start();
  running.push(drift);
  keysAmp.connect(copy);
  copy.connect(gain(0.4)).connect(wide, 0, 0);
  copy.connect(gain(-0.4)).connect(wide, 0, 1);
  wide.connect(sway);
  const keysIn = into("keys", chain(eq("highpass", 90), eq("peaking", 320, 0.9, -2.5), keysAmp));

  // The picked guitar: a clean amp in a small room on the left, and its echo on the right.
  const pickedOut = gain(1, pan(-0.45, stage.master));
  pickedOut.connect(gain(0.3, stage.room));
  const speaker = eq("lowpass", 5200);
  speaker.connect(pickedOut);
  const small = ctx.createConvolver();
  const impulse = roomImpulse(ctx.sampleRate);
  const smallBuffer = ctx.createBuffer(1, impulse.length, ctx.sampleRate);
  smallBuffer.copyToChannel(impulse, 0);
  small.buffer = smallBuffer;
  chain(speaker, small, gain(0.2), pickedOut);
  const echo = ctx.createDelay(2);
  echo.delayTime.value = Math.min(2, 0.75 * beat);
  chain(pickedOut, eq("highpass", 300), echo, eq("lowpass", 2800), gain(0.42), pan(0.55, stage.master));
  chain(echo, gain(0.34), echo);
  const pickedIn = into("guitars", chain(eq("highpass", 130), shape((x) => Math.tanh(1.8 * x) / 1.6), eq("peaking", 400, 0.8, -3), eq("peaking", 2400, 0.9, 4), speaker));

  // The loud guitar, one on each side. The strings meet before they are distorted, as in an amp.
  const loud = ([side, cents]: readonly [number, number]): { input: AudioNode; cents: number } => {
    const end = gain(0.101, pan(side, stage.master));
    end.connect(gain(0.35, stage.room));
    const amp = chain(
      gain(1.5),
      eq("highpass", 130),
      eq("peaking", 750, 0.7, 5),
      shape((x) => Math.tanh(5 * x + 0.25) - Math.tanh(0.25)),
      eq("highpass", 90),
      eq("lowpass", 6500),
      shape((x) => Math.tanh(3.2 * x)),
      // The speaker: a thump, a dip, a bite, and nothing over 5 kHz.
      eq("highpass", 85),
      eq("peaking", 130, 1.1, 2.5),
      eq("peaking", 420, 0.9, -4),
      eq("peaking", 2300, 1.1, 4),
      eq("lowpass", 4700, 0.9),
      eq("lowpass", 5000, 0.7),
      end,
    );
    return { input: into("guitars", amp), cents };
  };
  const amps = ([[-0.85, -3], [0.85, 4]] as const).map(loud);

  // A soft chord that is held under the full rounds, made in code.
  const padTone = eq("lowpass", 1100, 0.5);
  chain(padTone, eq("highpass", 240), gain(0.085), stage.master);
  padTone.connect(gain(0.05, stage.room));
  const padIn = into("keys", padTone);
  const padSides = [[-9, -0.7], [0, 0], [8, 0.7]].map(([cents = 0, at = 0]) => ({ cents, to: pan(at, padIn) }));

  const turns = new Map<string, number>();
  const turn = <T>(key: string, list: readonly T[]): T | undefined => {
    const n = turns.get(key) ?? 0;
    turns.set(key, n + 1);
    return list[n % list.length];
  };
  let openHat: { level: GainNode; at: number } | undefined;

  /** A source through a level of its own, which goes when it has ended. */
  const voice = (buffer: AudioBuffer, rate: number, to: AudioNode): { source: AudioBufferSourceNode; level: GainNode } => {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const level = gain(0, to);
    source.connect(level);
    source.onended = () => level.disconnect();
    return { source, level };
  };

  function drum({ piece: wanted, velocity, late = 0 }: Extract<BandNote, { player: "drums" }>, at: number): void {
    const piece = set.kit[wanted] === undefined ? (wanted === "kick" || wanted === "snare" ? wanted : wanted.startsWith("tom") ? "snare" : "hat-closed") : wanted;
    const v = Math.min(1, Math.max(0.05, velocity * (1 + 0.07 * loose())));
    const { layer, takes } = drumTakes(set, piece, v);
    const take = turn(`${piece} ${layer}`, takes);
    if (take === undefined) return;
    const { source, level } = voice(take, 1 + 0.004 * loose(), kit[wanted]);
    level.gain.value = v * KIT_LEVELS[wanted];
    const t = at + late + 0.003 * loose() + AHEAD;
    source.start(Math.max(0, t));
    // A closed hat ends an open one.
    if (wanted === "hat-closed" && openHat !== undefined && openHat.at < t) {
      openHat.level.gain.setTargetAtTime(0, t, 0.02);
      openHat = undefined;
    }
    if (wanted === "hat-open") openHat = { level, at: t };
  }

  function plucked(key: string, samples: readonly PitchedSample[], midi: number, at: number, seconds: number, loudness: number, to: AudioNode, { soft = false, cents = 0, release = 0.06 }: { soft?: boolean; cents?: number; release?: number } = {}): void {
    const { sampleMidi, shift } = nearestSampleMidi(midi, samples.map((s) => s.midi));
    const sample = samples.find((s) => s.midi === sampleMidi);
    if (sample === undefined) return;
    const take = turn(`${key} ${String(sampleMidi)}`, (soft ? sample.soft : undefined) ?? sample.loud ?? [sample.buffer]);
    if (take === undefined) return;
    const { source, level } = voice(take, 2 ** ((shift + cents / 100) / 12), to);
    const t = Math.max(0, at);
    level.gain.setValueAtTime(0, t);
    level.gain.linearRampToValueAtTime(loudness, t + 0.002);
    level.gain.setValueAtTime(loudness, t + Math.max(0.01, seconds));
    level.gain.linearRampToValueAtTime(0, t + Math.max(0.01, seconds) + release);
    source.start(t);
    source.stop(t + Math.max(0.01, seconds) + release + 0.01);
  }

  function key({ midi, beats, velocity, late = 0 }: Extract<BandNote, { player: "keys" }>, at: number): void {
    const hard = Math.max(20, Math.min(127, velocity + 5 * loose()));
    const sample = keysSample(piano, midi, hard);
    if (sample === undefined) return;
    const { source, level } = voice(sample.buffer, 2 ** ((midi - sample.midi) / 12), keysIn);
    source.loop = true;
    [source.loopStart, source.loopEnd] = sample.loop;
    const loudness = (hard / 127) ** 1.3 * 0.42;
    const t = Math.max(0, at + late + AHEAD + 0.006 * loose());
    const seconds = beats * beat;
    level.gain.setValueAtTime(loudness, t);
    // The loop does not die away by itself.
    if (seconds > 0.8) level.gain.setTargetAtTime(loudness * 0.35, t + 0.8, 2.2);
    level.gain.setTargetAtTime(0, t + seconds, 0.09);
    source.start(t);
    source.stop(t + seconds + 0.6);
  }

  function held(midi: number, at: number, seconds: number): void {
    for (const { cents, to } of padSides) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = 440 * 2 ** ((midi - 69) / 12);
      o.detune.value = cents;
      const level = gain(0, to);
      level.gain.setTargetAtTime(0.3, at, 0.35);
      level.gain.setTargetAtTime(0, at + seconds - 0.1, 0.18);
      o.connect(level);
      o.onended = () => level.disconnect();
      o.start(at);
      o.stop(at + seconds + 1.2);
    }
  }

  function crunch({ midis, beats, level }: Extract<BandNote, { player: "crunch" }>, at: number): void {
    amps.forEach(({ input, cents }, side) => {
      const t = at + AHEAD + side * 0.007 + 0.006 * loose();
      midis.forEach((midi, i) => plucked(`crunch ${String(side)}`, set.guitar, midi, t + i * 0.009, beats * beat, level * (i === 0 ? 1 : 0.85), input, { cents: cents + loose(), release: 0.05 }));
    });
  }

  let ended = false;
  return {
    play(notes, origin) {
      if (ended) return;
      for (const note of notes) {
        // A part that is off takes no work: turned on again, it comes in with its next note.
        if (!on[PART_OF[note.player]]) continue;
        const at = origin + note.at * beat;
        switch (note.player) {
          case "drums":
            drum(note, at);
            break;
          case "bass":
            plucked("bass", set.bass, note.midi, at + AHEAD + 0.004 * loose(), note.beats * beat * 0.95, note.level * (1 + 0.05 * loose()), bassIn);
            break;
          case "keys":
            key(note, at);
            break;
          case "picked":
            plucked("picked", set.guitar, note.midi, at + 0.005 + 0.005 * loose(), note.beats * beat, note.level * (1 + 0.1 * loose()), pickedIn, { soft: true, release: 0.15 });
            break;
          case "crunch":
            crunch(note, at);
            break;
          case "pad":
            held(note.midi, Math.max(0, at), note.beats * beat);
            break;
        }
      }
    },
    setPart(part, sounds) {
      on[part] = sounds;
      for (const g of switches[part]) g.gain.setTargetAtTime(sounds ? 1 : 0, ctx.currentTime, 0.02);
    },
    setTempo(bpm) {
      beat = 60 / bpm;
      swaying.frequency.setTargetAtTime(1 / beat, ctx.currentTime, 0.1);
      echo.delayTime.setTargetAtTime(Math.min(2, 0.75 * beat), ctx.currentTime, 0.1);
    },
    end() {
      if (ended) return;
      ended = true;
      stage.out.gain.setTargetAtTime(0, ctx.currentTime, END_SECONDS);
      globalThis.setTimeout(() => {
        for (const node of running) node.stop();
        stage.out.disconnect();
      }, TAKEN_DOWN_MS);
    },
  };
}
