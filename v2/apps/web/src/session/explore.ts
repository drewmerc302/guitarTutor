/**
 * Explore: one lens on a still neck. What the player chose is kept as a
 * {@link LensChoice} and a place on the neck; the engine's `Lens` is made from
 * it to draw, save, share and practice.
 */

import type {
  AppState,
  ArpeggioShape,
  ChordQualityId,
  ChordSymbol,
  ContextMarker,
  DegreeLabel,
  FretWindow,
  FretboardFrame,
  Finger,
  Instrument,
  Key,
  LabelMode,
  Lens,
  LensBase,
  SavedLens,
  LensDetailVM,
  NeckVM,
  NoteName,
  Position,
  ScaleId,
  Point,
  StringSet,
  TriadInversion,
  TriadVoicing,
  Voicing,
} from "@gt/contracts";
import { arpeggioShapes, describeVoicing, noteAt, noteMap, positions, triadVoicings, voicings } from "@gt/fretboard";
import { lensTitle, resolveLens } from "@gt/lens";
import { SCALES, CHORDS, nameChord, pc, spell, spellChord, spellingKey } from "@gt/theory";
import { PROFILE_LIMITS, decodeState, encodeState } from "@gt/persistence";
import { chordDiagramVM, lensDetailVM, lensPickerVM, markerVMs, neckVM, positionVM, stringVMs } from "@gt/viewmodels";
import { visualAudioTime } from "../audio";
import { START_LEAD_SECONDS } from "../transport";
import { fingerless, labelsIn } from "./defaults";
import { inHand } from "./fingers";
import { chartOf, chordWords, shapesOf } from "./chart";
import { OK, refuse, type Core } from "./core";
import { intervalWords, oneInterval, pairDiagram, pairsOf, pairWords, setOf, withArticle, type Pair } from "./intervals";
import { FIRST_KEY, keyChoice } from "./keys";
import { shapeOf } from "./make";
import {
  ARPEGGIOS,
  INTERVALS,
  chordOf,
  QUALITIES,
  TRIADS,
  chordDegrees,
  chordText,
  isArpeggio,
  isTriad,
  noteAtDegree,
  minorChord,
  minorScale,
  noteText,
  parentScaleOf,
  plainLens,
  rootRow,
  chordTypes,
  rootsOf,
  scaleTypes,
  scaleWords,
  scaleHolding,
  semitonesOf,
  usualRoot,
  wholeNeck,
  without,
} from "./music";
import { silence as silenceAll, sound, type Cell } from "./sound";
import { createEmitter, createMemo, createView } from "./store";
import { presetName, sameInstrument } from "./tuning";
import { LENSES_FULL, typed } from "./typed";
import { oneText } from "./oneText";
import type { NeckSetup } from "./storage/types";
import type {
  ChartChord,
  ChordView,
  DesignerState,
  ExploreCommands,
  ExploreFacade,
  ExploreState,
  IntervalsState,
  LensChoice,
  NeckLine,
  MapBox,
  NextPosition,
  Option,
  Outcome,
  PickStep,
  PositionChoice,
  TriadStrings,
} from "./types";

/** Frets in view around a chord shape. */
const CHORD_VIEW_FRETS = 12;
/** Frets the screen has room for from which the neck shows more than the position and a fret on each side. */
const WIDE_FROM = 8;
/** Seconds between the notes of an auditioned scale, and between its chords. */
const NOTE_EVERY = 0.24;
const CHORD_EVERY = 0.7;
/** An interval: the root, the note, and then both, which ring for two of these. */
const PAIR_EVERY = 0.6;
/** What another lens has: one array each, so that the state does not change for nothing. */
const NO_PAIRS: readonly Pair[] = [];
const NO_CELLS: readonly Cell[] = [];

const INVERSION_WORDS = ["root position", "first inversion", "second inversion"] as const;
const ACCIDENTAL_WORDS: Readonly<Record<string, string>> = { "#": " sharp", "##": " double sharp", b: " flat", bb: " double flat" };

/** A note name as speech: "Bb" reads "B flat". */
const spokenNote = (n: NoteName): string => {
  const text = noteText(n);
  return `${text.slice(0, 1)}${ACCIDENTAL_WORDS[text.slice(1)] ?? ""}`;
};

const SYSTEMS: Option<PositionChoice>[] = [
  { value: "caged", label: "CAGED" },
  { value: "3nps", label: "Three notes per string" },
  { value: "box", label: "Boxes" },
  { value: "diagonal", label: "Diagonal" },
  { value: "blues", label: "Blues boxes" },
  { value: "whole", label: "Whole neck" },
];

/** The system a lens starts in: boxes where it has them, then CAGED. The rest are for the player to choose. */
const firstSystem = (systems: readonly PositionChoice[]): PositionChoice => (["box", "caged", "3nps"] as const).find((x) => systems.includes(x)) ?? "whole";

/** The blues boxes one after another, which is a drill and not a place to look at. */
export const ALL_BOXES = "blues-all";

export interface Explorer extends ExploreFacade {
  refresh(): void;
  onStale(listener: () => void): () => void;
  /** Called when a saved view was opened: it is a lens to look at, whatever drill was on the page. */
  onOpened(listener: () => void): () => void;
  /** The lens as the engine takes it, `null` for a set of intervals that no scale holds. */
  lens(): Lens | null;
  /** The lens an exercise can run over, or why there is none; with `connect` the blues boxes run together, not the one on view. */
  exerciseLens(connect?: boolean): { ok: true; lens: Lens } | Extract<Outcome, { ok: false }>;
  /** Shows a lens; its key comes along, and with `neck` the very shape or strings it was kept with. */
  showLens(lens: Lens, neck?: NeckSetup): void;
  /** What the neck is set to beyond the lens. */
  setup(): NeckSetup;
  /** Whether the view is among the saved views as it is now. */
  viewSaved(): boolean;
  /** Keeps the view as it is, where no drill can be made of it. Says nothing. */
  saveView(): Outcome;
  /** Tunes the guitar as something was saved, and says so when that is another tuning or capo. */
  tuneAs(saved: { tuning?: readonly number[] | undefined; capo?: number | undefined }): void;
  /** The name of what is on view; with `connect`, of the blues boxes run together. */
  title(connect?: boolean): string;
  /** How many frets the neck has room for, 0 until the screen has said. */
  room(): number;
  /** The frets on view. */
  viewport(): FretWindow;
  /** True when the last visit left a view that could be read. */
  readonly restored: boolean;
  /** What is chosen and the key it is in, without building the whole state. */
  current(): { choice: LensChoice; key: Key };
  /** The triads on view, up the neck; none for another lens. */
  triadShapes(): readonly TriadShape[];
  /** Those of them that are practiced: all, or the two that one change is looped between, the first of them at `from`. */
  triadsPlayed(): { from: number; shapes: readonly TriadShape[] };
  /** The colors on the neck tell the inversions of the triads apart. */
  triadsCompared(): boolean;
  /** The notes on the neck have fingers to name. */
  fingered(): boolean;
  /** The chord on view in the shape that is picked; `null` for another lens. */
  chordShape(): { chord: ChordSymbol; voicing: Voicing } | null;
  /** Shows all of the triads again, where one was shown alone. */
  showTriads(): void;
  /** Stops the lens that is heard: the screen is left (spec 04 section 3.2, "Hear it stops"). */
  silence(): void;
}

/** What a neck for a first lesson is kept to: a few frets that stay where they are, and the few shapes and places that are taught. */
export interface NeckLimits {
  /** The frets in view, whatever is on them. */
  frets(type: LensChoice["type"]): FretWindow;
  /** The shapes of a chord, in place of all there are. */
  shapes(chord: ChordSymbol, instrument: Instrument): readonly Voicing[];
  /** The one place each scale is shown at; with `rootToRoot` without the notes under its lowest root and over its highest. */
  place(scale: ScaleId): { system: PositionChoice; id: string; rootToRoot?: boolean } | undefined;
}

/** A place on the neck: a scale position, or the shape of an arpeggio. */
interface Place {
  position: Position;
  /** Set for an arpeggio: its notes carry fingers. */
  shape?: ArpeggioShape;
}

/** A triad as a hand holds it, and what tells it from the others. */
export interface TriadShape {
  chord: ChordSymbol;
  voicing: Voicing;
  label: string;
}

/** What another lens has: one array, so that the drill made from it does not change for nothing. */
const NO_TRIADS: readonly TriadShape[] = [];

/** The chart when there is none: one array, so that the state does not change for nothing. */
const NO_CHART: readonly ChartChord[] = [];

const cellKey = (c: Cell): string => `${String(c.string)}/${String(c.fret)}`;

/**
 * The view of the neck in Practice, with a key of its own. The drill is made from it, so what is chosen here is what is
 * practiced. `busy` says that a drill sounds: a chord is then shown and not strummed over it.
 */
export function createExplorer(core: Core, busy: () => boolean = () => false, limits?: NeckLimits): Explorer {
  const { deps } = core;
  const kept = core.kept("explore");
  const memo = createMemo();
  const opened = createEmitter();
  let key: Key = FIRST_KEY;
  let choice: LensChoice = { type: "scale", scale: "minor-pentatonic" };
  let system: PositionChoice = "box";
  /** 0-based place among the positions, shapes or voicings; brought into range when read. */
  let index = 0;
  /** The view a scale or a key without it took away: it is back with the next one that has it. */
  let waiting: { system: PositionChoice; index: number } | null = null;
  /** Degrees hidden, as semitones above the lens's own root. */
  let hidden: readonly number[] = [];
  let viewLo: number | null = null;
  /** How many frets the neck has room for at the width it is drawn; 0 until the screen has said. */
  let room = 0;
  let stringSet: TriadStrings = [1, 2, 3];
  let compare = true;
  /** The triad shown alone, by its place up the neck; `null` for all of them. */
  let picked: number | null = null;
  /** The first of the two triads next to each other that are practiced alone, by its place up the neck. */
  let pair: number | null = null;
  /** The inversion shown while the triads are on all strings. */
  let inversion: TriadInversion = 0;
  /** Arpeggio: the notes of the shape are numbered in pick order. */
  let pickOrder = false;
  /** Scale positions: the next one is shown too. */
  let showNext = false;
  /** Chord: the number of the tone that is lowest in the shapes on offer, 1 the root. */
  let lowest: number | "any" = 1;
  let designing = false;
  /** How the chord lens is shown; the other lenses have the neck only. */
  let chordMode: ChordView = "neck";
  let designed: readonly Cell[] = [];
  let message: string | null = null;
  /** While the lens sounds after Hear it: the timers that light its notes and the one that says it has rung out, and whether intervals go on from string to string; `null` when it does not. */
  let hearing: { timers: unknown[]; all: boolean } | null = null;
  /** The cells that sound now. */
  let sounding: readonly Cell[] = NO_CELLS;

  function endHearing(): void {
    for (const timer of hearing?.timers ?? []) deps.clearTimeout(timer);
    hearing = null;
    sounding = NO_CELLS;
  }

  /** The lens is over: by itself, or cut. Says so when it was sounding. */
  function heardOut(): void {
    if (hearing === null) return;
    endHearing();
    view.refresh();
  }

  /** Stops the lens that sounds after Hear it, at once; nothing when none does. */
  function stopHearing(): void {
    if (hearing === null) return;
    silenceAll(deps);
    heardOut();
  }

  /** Sounds the lens from its beginning, lights each group as it is heard, and says it sounds until its last note has rung. */
  function hear(groups: readonly (readonly Cell[])[], every: number, { all = false, onGroup }: { all?: boolean; onGroup?: (group: number) => void } = {}): void {
    endHearing();
    const seconds = sound(deps, core.instrument(), groups, every, true);
    if (seconds > 0) {
      // Heard as late as the speakers and the player's own setting make it, as on every neck that plays.
      const late = START_LEAD_SECONDS - visualAudioTime(0, deps.audio().runtime.clock.outputLatency(), core.settings().latencyMs);
      const lights = groups.flatMap((group, g) =>
        // A group with nothing in it is a rest: what was struck rings on.
        group.length === 0
          ? []
          : [
              deps.setTimeout(() => {
                sounding = group;
                onGroup?.(g);
                view.refresh();
              }, Math.max(0, Math.round((late + g * every) * 1000))),
            ],
      );
      hearing = { all, timers: [...lights, deps.setTimeout(heardOut, Math.ceil(seconds * 1000))] };
    }
    view.refresh();
  }

  /** The interval on the neck, in semitones, the octave as 0; `null` for another lens or several at once. */
  const intervalNow = (): number | null => (choice.type === "intervals" ? oneInterval(choice.degrees.map((d) => semitonesOf(d) ?? 0)) : null);

  function pairs(): readonly Pair[] {
    const semitones = intervalNow();
    if (semitones === null) return NO_PAIRS;
    const inst = core.instrument();
    const root = pc(key.tonic);
    return memo("pairs", [inst, root, semitones], () => pairsOf(inst, root, semitones));
  }

  /** Sounds the interval from the string of box `from`: the root, the note, then both; with `all`, from every string after it too. */
  function hearPairs(from: number, all: boolean): void {
    const some = all ? pairs().slice(from) : pairs().slice(from, from + 1);
    // Two notes of one string cannot ring together: back to the root.
    const groups = some.flatMap(({ root, note }) => [[root], [note], root.string === note.string ? [root] : [root, note], []]);
    hear(groups, PAIR_EVERY, {
      all,
      onGroup: (g) => {
        if (g % 4 !== 0) return;
        index = from + g / 4;
        // On a neck shown in pages, the page the root is on.
        const { loFret, hiFret } = viewport();
        const fret = some[g / 4]?.root.fret ?? 0;
        if (fret < loFret || fret > hiFret) viewLo = 0;
      },
    });
  }

  /** What sounds goes on with the interval or the key that is now on the neck. */
  function hearOn(): void {
    if (hearing === null || pairs().length === 0) return;
    index = at(pairs().length);
    hearPairs(index, hearing.all);
  }

  // -------------------------------------------------------------------------
  // The lens

  const chordIn = (c: { root?: ChordSymbol["root"]; quality: ChordSymbol["quality"] }): ChordSymbol => ({
    root: c.root ?? key.tonic,
    quality: c.quality,
  });

  const systemsFor = (c: LensChoice, inst: Instrument, key: Key): PositionChoice[] => {
    if (c.type === "arpeggio") return ["caged"];
    if (c.type !== "scale") return ["whole"];
    const only = limits?.place(c.scale);
    if (only !== undefined) return [only.system];
    return SYSTEMS.map((s) => s.value).filter((s) => s === "whole" || positions(inst, key.tonic, c.scale, s).ok);
  };

  /** The places the current system offers; empty for the whole neck. */
  function places(): readonly Place[] {
    const inst = core.instrument();
    return memo("places", [choice, system, inst, key], (): Place[] => {
      if (choice.type === "scale" && system !== "whole") {
        const r = positions(inst, key.tonic, choice.scale, system);
        // The boxes run together are for the drill; the neck has them all on its map.
        const only = limits?.place(choice.scale)?.id;
        return r.ok ? r.value.filter((position) => position.id !== ALL_BOXES && (only === undefined || position.id === only)).map((position) => ({ position })) : [];
      }
      if (choice.type !== "arpeggio" || !isArpeggio(choice.quality)) return [];
      const r = arpeggioShapes(inst, chordIn(choice).root, choice.quality);
      if (!r.ok) return [];
      return r.value
        .filter((shape) => shape.notes.length > 0)
        .map((shape) => {
          const frets = shape.notes.map((n) => n.fret);
          const position: Position = {
            system: "caged",
            id: shape.form,
            label: `${shape.form} shape`,
            loFret: Math.min(...frets),
            hiFret: Math.max(...frets),
            notes: shape.notes.map(({ string, fret }) => ({ string, fret })),
            shape: shape.form,
          };
          return { position, shape };
        })
        .sort((a, b) => a.position.loFret - b.position.loFret);
    });
  }

  /** `index` brought into a list of `n`. */
  const at = (n: number): number => (n === 0 ? 0 : ((index % n) + n) % n);
  const place = (): Place | undefined => places()[at(places().length)];

  /** The blues boxes as one run; nothing where the boxes are not on view. */
  function allBoxes(): Position | undefined {
    if (choice.type !== "scale" || system !== "blues") return undefined;
    const r = positions(core.instrument(), key.tonic, choice.scale, "blues");
    return r.ok ? r.value.find((p) => p.id === ALL_BOXES) : undefined;
  }

  /** The shapes of the chord on offer, by the lowest note asked for; each with the name it goes by ("A/C#"). */
  function chordVoicings(): { list: readonly Shape[]; groups: { label: string; from: number; count: number }[] } | null {
    if (choice.type !== "chord") return null;
    const c = choice;
    const inst = core.instrument();
    return memo("voicings", [c, key, inst, lowest], () => {
      const chord = chordIn(c);
      const list: Shape[] = [];
      const groups: { label: string; from: number; count: number }[] = [];
      const spelled = spellChord(chord.root, CHORDS[chord.quality]);
      for (const [i, tone] of tonesOf(chord.quality).entries()) {
        if (lowest !== "any" && lowest !== tone) continue;
        const bass = i === 0 || !spelled.ok ? undefined : spelled.value[i];
        const named: ChordSymbol = bass === undefined ? chord : { ...chord, bass };
        const r = limits === undefined ? voicings(inst, named) : null;
        const found = r === null ? (limits?.shapes(named, inst) ?? []) : r.ok ? r.value : [];
        // The root's shapes are as they always were, the open ones first; the others easiest first.
        const sorted = i === 0 ? found : [...found].sort((a, b) => a.difficulty - b.difficulty);
        groups.push({ label: toneWord(tone), from: list.length, count: sorted.length });
        list.push(...sorted.map((voicing) => ({ chord: named, voicing })));
      }
      return { list, groups: groups.filter((g) => g.count > 0) };
    });
  }

  const chordShape = (): Shape | null => {
    const v = chordVoicings();
    return v?.list[at(v.list.length)] ?? null;
  };
  const shapeNow = (): Voicing | undefined => chordShape()?.voicing;

  /** The position after the one on the neck (see `nextPosition`), where the switch for it is offered; `undefined` where it is not. */
  function next(): Position | null | undefined {
    if (choice.type !== "scale" || system === "whole" || system === "diagonal" || system === "blues") return undefined;
    const all = places().map((p) => p.position);
    if (all.length < 2) return undefined;
    const c = choice;
    const inst = core.instrument();
    return memo("next position", [all, at(all.length), inst], () => {
      // A CAGED shape at the nut has lost what would lie below it, which it has again an octave up: it is read six frets higher and brought back.
      const higher = system === "caged" ? positions(inst, ((pc(key.tonic) + 6) % 12) as ReturnType<typeof pc>, c.scale, "caged") : null;
      const full = all.map((p): Position => {
        const up = p.loFret > 0 || higher?.ok !== true ? undefined : higher.value.find((x) => x.id === p.id);
        return up === undefined ? p : { ...p, loFret: up.loFret - 6, hiFret: up.hiFret - 6, notes: up.notes.map((n) => ({ string: n.string, fret: n.fret - 6 })) };
      });
      return nextPosition(full, at(all.length), inst.frets);
    });
  }

  /** The chart of the chord lens when it is shown as one: every chord type of the root, the chosen shape marked. */
  function chart(): readonly ChartChord[] {
    if (choice.type !== "chord" || chordMode !== "chart") return NO_CHART;
    const inst = core.instrument();
    const root = chordIn(choice).root;
    const text = noteText(root);
    const all = memo("chart", [text, inst], () => chartOf(inst, root));
    const v = chordVoicings();
    // The chart's boxes are the root's shapes, which come first under "any": another lowest note marks none of them.
    const now = v === null ? 0 : at(v.list.length);
    const place = lowest === 1 || (lowest === "any" && now < (v?.groups[0]?.count ?? 0)) ? now : -1;
    const { quality } = choice;
    return memo("chart on the neck", [all, quality, place], () =>
      all.map((c) => {
        const found = c.shapes.findIndex((x) => x.place === place);
        return c.quality === quality && found >= 0 ? { ...c, current: found } : c;
      }),
    );
  }

  function triads(): readonly TriadVoicing[] {
    if (choice.type !== "triads" || !isTriad(choice.quality)) return [];
    const { quality } = choice;
    const { root } = chordIn(choice);
    const inst = core.instrument();
    const set = stringSet === "all" || stringSet.every((s) => s <= inst.tuning.length) ? stringSet : ([1, 2, 3] as StringSet);
    return memo("triads", [choice, key, inst, set, inversion], () => {
      // Every triad of one string set up to the last fret, up the neck.
      const on = ([high, middle, low]: StringSet): TriadVoicing[] => {
        const r = triadVoicings(inst, root, quality, [low, middle, high], inst.frets);
        return r.ok ? [...r.value].sort((a, b) => a.notes[0].fret - b.notes[0].fret) : [];
      };
      // One set: the three inversions and the first one again, an octave up.
      if (set !== "all") return on(set).slice(0, 4);
      // All strings: every repeat of the chosen inversion on every set, from the lowest to the highest.
      const pitch = (t: TriadVoicing): number => {
        const midi = noteAt(inst, t.notes[0].string, t.notes[0].fret);
        return midi.ok ? midi.value : 0;
      };
      return setsOf(inst)
        .flatMap(on)
        .filter((t) => t.inversion === inversion)
        .sort((a, b) => pitch(a) - pitch(b));
    });
  }

  /** The triads as a hand holds them, each with what tells it from the others. One that no hand can hold is left out. */
  function triadShapes(): readonly TriadShape[] {
    const inst = core.instrument();
    if (choice.type !== "triads") return NO_TRIADS;
    const chord = chordIn(choice);
    return memo("triad shapes", [triads(), inst], () =>
      triads().flatMap((t) => {
        const frets = inst.tuning.map((_, i) => t.notes.find((n) => n.string === i + 1)?.fret ?? null);
        const voicing = shapeOf(inst, chord, frets);
        const words = stringSet === "all" ? setLabel([t.notes[2].string, t.notes[1].string, t.notes[0].string] as StringSet) : INVERSION_WORDS[t.inversion];
        return voicing === null ? [] : [{ chord, voicing, label: `${words.slice(0, 1).toUpperCase()}${words.slice(1)}` }];
      }),
    );
  }

  function triadsPlayed(): { from: number; shapes: readonly TriadShape[] } {
    const all = triadShapes();
    return memo("triads played", [all, pair], () => (pair === null ? { from: 0, shapes: all } : { from: pair, shapes: all.slice(pair, pair + 2) }));
  }

  function baseOf(c: LensChoice): LensBase | null {
    const shared = { key: key, labels: labelsNow(), colorBy: "role", ghosts: false } as const;
    const hide = hidden.length === 0 ? {} : { hiddenDegrees: [...hidden] };
    switch (c.type) {
      case "scale":
        return { ...shared, scale: c.scale, degreesRelativeTo: "key", ...hide };
      case "intervals": {
        const on = c.degrees.map((d) => semitonesOf(d) ?? 0);
        const scale = scaleHolding(on);
        // Measured from the root "of the chord", with no chord: that is what marks a set of intervals.
        return scale === undefined
          ? null
          : { ...shared, scale, degreesRelativeTo: "chord", hiddenDegrees: SCALES[scale].intervals.filter((i) => !on.includes(i)) };
      }
      default:
        return { ...shared, chord: chordIn(c), degreesRelativeTo: "chord", ...(c.type === "triads" ? { colorBy: "inversion" as const } : {}), ...hide };
    }
  }

  /** A title with the words a person reads for a major or natural minor scale (UX-12e): "A natural minor", not "A aeolian". */
  function readable(l: { key: Key; scale?: ScaleId; chord?: unknown }, text: string): string {
    const id = l.scale ?? l.key.mode;
    if (l.chord !== undefined && l.scale === undefined) return text;
    const said = scaleWords(id);
    return said === SCALES[id].name ? text : text.replace(`${noteText(l.key.tonic)} ${SCALES[id].name.toLowerCase()}`, `${noteText(l.key.tonic)} ${said.toLowerCase()}`);
  }

  function lensAt(p: Position | undefined): Lens | null {
    const base = baseOf(choice);
    if (base === null) return null;
    const position =
      p === undefined
        ? {}
        : { position: choice.type === "arpeggio" ? { system: "window" as const, loFret: p.loFret, hiFret: p.hiFret } : { system: p.system, id: p.id } };
    return { ...base, ...position };
  }

  function lens(): Lens | null {
    const p = place()?.position;
    return memo("lens", [choice, hidden, key, core.instrument(), labelsNow(), p, system], () => lensAt(p));
  }

  /** The words over the neck, for the place on view or for another one of the same system. */
  function title(p = place()): string {
    const inst = core.instrument();
    if (choice.type === "intervals") {
      const one = intervalNow();
      const root = noteText(key.tonic);
      if (one === null) return `${root}: ${choice.degrees.join(", ") || "no intervals"}`;
      return `${root} up to ${noteText(noteAtDegree(key, INTERVALS[one] ?? "1"))}: ${withArticle(intervalWords(one).name)}`;
    }
    if (choice.type === "arpeggio") {
      return `${chordText(chordIn(choice))} arpeggio${p === undefined ? "" : `, ${p.position.label}`}`;
    }
    if (choice.type === "triads") {
      const where = stringSet === "all" ? `${INVERSION_WORDS[inversion]}, all strings` : setLabel(stringSet);
      return `${chordText(chordIn(choice))} triads, ${where}`;
    }
    const base = lensAt(p?.position);
    if (base === null) return "";
    return readable(base, lensTitle(base, inst));
  }

  // -------------------------------------------------------------------------
  // What is on the neck

  /** Markers of any set of intervals from the key's note, also one no scale holds. */
  function intervalMarkers(degrees: readonly DegreeLabel[]): ContextMarker[] {
    const root = pc(key.tonic);
    const byPc = new Map(degrees.map((d) => [(root + (semitonesOf(d) ?? 0)) % 12, d]));
    const r = noteMap(core.instrument(), [...byPc.keys()] as Parameters<typeof noteMap>[1]);
    return (r.ok ? r.value : []).map((n) => ({
      string: n.string,
      fret: n.fret,
      role: n.pc === root ? "root" : "scaleTone",
      tier: "current",
      labels: { degree: byPc.get(n.pc) ?? "1", note: noteText(noteAtDegree(key, byPc.get(n.pc) ?? "1")) },
    }));
  }

  /** The cells the lens is limited to beyond what the engine's lens says, with what a cell adds to its marker. */
  function form(): Map<string, Partial<ContextMarker>> | null {
    if (choice.type === "arpeggio") return new Map(place()?.shape?.notes.map((n) => [cellKey(n), { finger: n.finger }]) ?? []);
    if (choice.type === "triads") {
      // Each triad is fingered by itself: it is what a hand holds.
      return new Map(
        triads().flatMap((t) => {
          const fingers = fingersOf(t.notes, core.instrument());
          return t.notes.map((n) => {
            const finger = fingers[n.string - 1];
            return [cellKey(n), { inversion: t.inversion, ...(finger === null || finger === undefined ? {} : { finger }) }] as const;
          });
        }),
      );
    }
    return null;
  }

  /**
   * What the faint notes round the position are outside of (its name), or `null`
   * where there are none: a scale or an arpeggio with a position. The map of
   * the blues boxes has none: its boxes mix two scales, and the other boxes are
   * what is round them.
   */
  function faintWord(): string | null {
    if (choice.type !== "scale" && choice.type !== "arpeggio") return null;
    const p = place()?.position;
    return p === undefined || (choice.type === "scale" && (system === "whole" || system === "blues")) ? null : p.label;
  }

  /** Blues boxes: the notes beside the box that are borrowed for color. */
  function colorMarkers(): ContextMarker[] {
    const p = place()?.position;
    if (choice.type !== "scale" || p?.color === undefined) return [];
    const { scale } = choice;
    const inst = core.instrument();
    const root = pc(key.tonic);
    return p.color.flatMap((c): ContextMarker[] => {
      const midi = noteAt(inst, c.string, c.fret);
      if (!midi.ok) return [];
      const interval = (midi.value - root + 120) % 12;
      if (hidden.includes(interval)) return [];
      return [{ ...c, role: "scaleTone", tier: "dimmed", labels: { degree: INTERVALS[interval] ?? "1", note: noteText(spell(spellingKey(key, scale), (midi.value % 12) as ReturnType<typeof pc>)) } }];
    });
  }

  function markersOnNeck(): ContextMarker[] {
    const inst = core.instrument();
    if (choice.type === "intervals") return intervalMarkers(choice.degrees);
    const l = lens();
    // An arpeggio's window is only for sharing: its cells decide here.
    const wide = l === null ? null : choice.type === "arpeggio" ? without(l, "position") : l;
    const r = wide === null ? undefined : resolveLens(inst, wide);
    if (r?.ok !== true) return [];
    const cells = form();
    const few = picked !== null ? triadShapes().slice(picked, picked + 1) : pair !== null ? triadsPlayed().shapes : [];
    const alone = few.length === 0 ? null : new Set(few.flatMap((t) => cellsOf(t.voicing).map(cellKey)));
    if (cells !== null) {
      return r.value.flatMap((m): ContextMarker[] => {
        const extra = cells.get(cellKey(m));
        if (extra !== undefined) return [{ ...m, ...extra, ...(alone === null || alone.has(cellKey(m)) ? {} : { tier: "dimmed" as const }) }];
        // Outside the shape the arpeggio's other notes are faint.
        return faintWord() === null ? [] : [{ ...m, tier: "dimmed" }];
      });
    }
    if (choice.type === "scale" && l !== null && l.position !== undefined && faintWord() !== null) {
      // The rest of the scale, beyond the position, faint: the same lens with no position and no hidden degree brought back.
      const whole = resolveLens(inst, without(l, "position"));
      const have = new Set(r.value.map(cellKey));
      return [...r.value, ...(whole.ok ? whole.value.filter((m) => !have.has(cellKey(m))).map((m): ContextMarker => ({ ...m, tier: "dimmed" })) : [])];
    }
    const colors = colorMarkers();
    if (colors.length > 0) {
      const have = new Set(r.value.map(cellKey));
      return [...r.value, ...colors.filter((m) => !have.has(cellKey(m)))];
    }
    const voicing = shapeNow();
    if (voicing === undefined) return r.value;
    // Each note of the chosen shape carries its finger (0 for an open string).
    const chosen = new Map(cellsOf(voicing).map((c) => [cellKey(c), voicing.fingers[c.string - 1]]));
    return r.value.map((m): ContextMarker => {
      const k = cellKey(m);
      if (!chosen.has(k)) return { ...m, tier: "dimmed" };
      const finger = chosen.get(k);
      return { ...m, tier: "current", ...(finger === null || finger === undefined ? {} : { finger }) };
    });
  }

  /** What a first lesson shows of it: what is played, with the finger for it, a finger to a fret, and nothing round it. */
  function taught(all: readonly ContextMarker[]): ContextMarker[] {
    const shown = all.filter((m) => m.tier !== "dimmed");
    if (choice.type !== "scale") return shown;
    const first = Math.min(...shown.map((m) => m.fret));
    const { tuning } = core.instrument();
    const height = (m: Cell): number => (tuning[m.string - 1] ?? 0) + m.fret;
    const roots = shown.filter((m) => m.role === "root").map(height);
    const [lo, hi] = limits?.place(choice.scale)?.rootToRoot === true ? [Math.min(...roots), Math.max(...roots)] : [0, Infinity];
    return shown.filter((m) => height(m) >= lo && height(m) <= hi).map((m) => ({ ...m, finger: Math.min(4, m.fret - first + 1) as Finger }));
  }

  // -------------------------------------------------------------------------
  // Names and decoration

  /** A frame that holds these markers only, for the view-models. */
  function frameOf(context: ContextMarker[], dimmed: ContextMarker[]): FretboardFrame {
    const inst = core.instrument();
    return {
      tick: 0, seconds: 0, segment: 0, title: title(), context, dimmed, suppressed: [], visiting: [], active: [], upcoming: [],
      bar: { index: 0, beat: 1 }, camera: { loFret: 0, hiFret: inst.frets },
    };
  }

  /** What the degrees of a lens are counted from, as a marker's name ends: "A major chord", "A minor pentatonic", or "A". */
  function heardAs(c: LensChoice): string {
    if (c.type === "scale") return `${spokenNote(key.tonic)} ${c === choice && system === "blues" ? "blues" : scaleWords(c.scale).toLowerCase()}`;
    if (c.type === "intervals") return spokenNote(key.tonic);
    const chord = chordIn(c);
    return `${chordWords(chord, spokenNote(chord.root))} chord`;
  }

  /** Where these cells are drawn, in the unit box of the neck, by cell; a cell outside the frets in view is left out. */
  function centersOf(cells: readonly Cell[], neck: NeckVM): Map<string, Point> {
    const dummy = cells.map(({ string, fret }): ContextMarker => ({ string, fret, role: "root", tier: "current", labels: { degree: "1", note: "A" } }));
    const vms = markerVMs(frameOf(dummy, []), neck, { depiction: "across", labels: "none", colorBy: "role" }, { key, instrument: core.instrument() });
    return new Map(vms.map((m) => [cellKey(m), m.rest]));
  }

  /** Arpeggio with pick order on: the number of each note of the shape that is shown, low string to high and low fret to high. */
  function pickNumbers(all: readonly ContextMarker[]): ReadonlyMap<string, number> | null {
    if (choice.type !== "arpeggio" || !pickOrder) return null;
    const shape = new Set(place()?.shape?.notes.map(cellKey));
    const notes = all
      .filter((m) => m.tier === "current" && shape.has(cellKey(m)))
      .sort((a, b) => b.string - a.string || a.fret - b.fret);
    return new Map(notes.map((m, i) => [cellKey(m), i + 1]));
  }

  function viewport(): FretWindow {
    if (limits !== undefined) return limits.frets(choice.type);
    const inst = core.instrument();
    const { hiFret: end } = wholeNeck(inst);
    let lo = 0;
    let hi = end;
    const p = place()?.position;
    if (p !== undefined) {
      lo = p.loFret <= 2 ? 0 : p.loFret - 1;
      hi = Math.min(end, p.hiFret + 1);
    } else if (choice.type === "chord") {
      const frets = cellsOf(shapeNow()).map((c) => c.fret).filter((f) => f > 0);
      const top = Math.max(0, ...frets);
      lo = top <= CHORD_VIEW_FRETS ? 0 : Math.max(0, Math.min(end - CHORD_VIEW_FRETS, Math.min(...frets) - 3));
      hi = Math.min(end, lo + CHORD_VIEW_FRETS);
    } else if (choice.type === "triads") {
      hi = Math.min(end, Math.max(CHORD_VIEW_FRETS, ...triads().flatMap((t) => t.notes.map((n) => n.fret + 1))));
    }
    // The next position is in view to its end where the frame has room.
    const after = showNext ? next() : undefined;
    if (after !== undefined && after !== null) hi = Math.min(end, Math.max(hi, after.hiFret + 1));
    // A wide neck shows more frets, not wider ones: round the position, the nut in view when it is near, up to the whole neck.
    if (room >= WIDE_FROM && room > hi - lo) {
      const want = Math.min(end, room);
      if (want >= end) {
        lo = 0;
        hi = end;
      } else {
        const start = Math.round((lo + hi) / 2 - want / 2);
        lo = start <= 2 ? 0 : Math.min(start, end - want);
        hi = lo + want;
      }
    }
    // Room for fewer frets than the lens spans, short of the whole neck: the frame has that many and the screen pages along the neck (DX-06).
    // Under WIDE_FROM the room is too small to be a frame: the position is framed as it always was.
    if (room >= WIDE_FROM && room < end && hi - lo > room) hi = Math.min(end, lo + room);
    if (viewLo === null) return { loFret: lo, hiFret: hi };
    const width = hi - lo;
    const start = Math.min(end - width, Math.max(0, viewLo));
    return { loFret: start, hiFret: start + width };
  }

  // -------------------------------------------------------------------------
  // State

  /** Blues boxes: the notes of the box on view, in semitones above the key's note; `null` elsewhere, where the scale says which there are. */
  function boxDegrees(): readonly number[] | null {
    const p = place()?.position;
    if (choice.type !== "scale" || p?.system !== "blues") return null;
    const root = pc(key.tonic);
    const found = p.notes.flatMap((c) => {
      const midi = noteAt(core.instrument(), c.string, c.fret);
      return midi.ok ? [(midi.value - root + 120) % 12] : [];
    });
    return [...new Set(found)].sort((a, b) => a - b);
  }

  function detail(): LensDetailVM {
    if (choice.type === "scale") {
      const vm = lensDetailVM({ ...plainLens(key), scale: choice.scale });
      const box = boxDegrees();
      if (box !== null) {
        const root = pc(key.tonic);
        const named = spellingKey(key, choice.scale);
        return {
          ...vm,
          title: `${noteText(key.tonic)} blues`,
          degrees: box.map((i) => INTERVALS[i] ?? "1"),
          notes: box.map((i) => noteText(spell(named, ((root + i) % 12) as ReturnType<typeof pc>))),
          characteristic: [],
        };
      }
      return { ...vm, title: readable({ key, scale: choice.scale }, vm.title) };
    }
    if (choice.type === "intervals") {
      return {
        title: title(),
        degrees: [...choice.degrees],
        notes: choice.degrees.map((d) => noteText(noteAtDegree(key, d))),
        characteristic: [],
        mood: null,
        fitsChords: [],
      };
    }
    const chord = chordIn(choice);
    const spelled = spellChord(chord.root, CHORDS[chord.quality]);
    return {
      title: title(),
      degrees: chordDegrees(chord.quality),
      notes: spelled.ok ? spelled.value.map(noteText) : [],
      characteristic: [],
      mood: null,
      fitsChords: [],
    };
  }

  function designer(): DesignerState {
    const inst = core.instrument();
    const base = { active: designing, notes: designed, name: null, alternatives: [], diagram: null };
    const notes = designed.flatMap((c) => {
      const midi = noteAt(inst, c.string, c.fret);
      return midi.ok ? [{ ...c, midi: midi.value }] : [];
    });
    if (notes.length === 0) return base;
    const pcOf = (midi: number): ReturnType<typeof pc> => (midi % 12) as ReturnType<typeof pc>;
    const lowest = notes.reduce((a, b) => (b.midi < a.midi ? b : a));
    const named = nameChord(new Set(notes.map((n) => pcOf(n.midi))), { bass: pcOf(lowest.midi), key: key });
    if (!named.ok) return base;
    const { chord } = named.value.best;
    const frets = inst.tuning.map((_, i) => notes.find((n) => n.string === i + 1)?.fret ?? null);
    const fretted = frets.filter((f): f is number => f !== null && f > 0);
    const bare: Voicing = {
      frets,
      fingers: frets.map(() => null),
      barres: [],
      baseFret: Math.max(...fretted, 0) <= 4 ? 1 : Math.min(...fretted),
      toneRoles: frets.map(() => null),
      omitted: [],
      source: "generated",
      difficulty: 0,
    };
    const voicing = { ...bare, toneRoles: describeVoicing(bare, chord, inst).roles };
    return {
      ...base,
      name: chordText(chord),
      alternatives: named.value.alternatives.map((a) => chordText(a.chord)),
      diagram: chordDiagramVM(chord, inHand(voicing) ?? voicing),
    };
  }

  function intervalsState(): IntervalsState {
    const semitones = intervalNow();
    const on = pairs();
    const place = at(on.length);
    return memo("intervals", [semitones, on, place], () => {
      const words = semitones === null ? null : intervalWords(semitones);
      const now = on[place];
      return {
        list: [...INTERVALS.slice(1), ...INTERVALS.slice(0, 1)].map((degree) => {
          const by = semitonesOf(degree) ?? 0;
          const { number, name } = intervalWords(by);
          return { degree, number, name, on: by === semitones };
        }),
        picked: words === null ? null : { number: words.number, name: words.name },
        shapes: on.map((pair, i) => ({ diagram: pairDiagram(pair, core.instrument().tuning.length, words?.name ?? "", i + 1, on.length), label: `Root on string ${String(pair.root.string)}` })),
        at: place,
        line: semitones === null || words === null || now === undefined ? "" : `${pairWords(now, semitones)} ${words.use}`,
      };
    });
  }

  const labelsNow = (): LabelMode => fingerless(labelsIn(core.settings(), held() ? "chords" : "scales"), fingered());
  /** The notes on the neck are played from one place, so that each has a finger. */
  const fingered = (): boolean => held() || (choice.type !== "intervals" && system !== "whole");
  /** A shape the hand holds, not a run of notes. */
  const held = (): boolean => choice.type === "chord" || choice.type === "triads";
  /** The colors tell the inversions of the triads apart. */
  const triadsCompared = (): boolean => choice.type === "triads" && compare && stringSet !== "all";

  function build(): ExploreState {
    const settings = core.settings();
    const labels = labelsNow();
    const inst = core.instrument();
    const inputs = [choice, system, index, hidden, stringSet, compare, inversion, picked, pair, lowest, inst, key, labels] as const;
    const window = viewport();
    const orientation = settings.orientation;
    const neck = memo("neck", [inst, window.loFret, window.hiFret, orientation, settings.handedness], () =>
      neckVM({ instrument: inst, viewport: window, orientation, handedness: settings.handedness }),
    );
    const onNeck = memo("on neck", inputs, () => {
      const all = limits === undefined ? markersOnNeck() : taught(markersOnNeck());
      const of = (tier: ContextMarker["tier"]): ContextMarker[] => all.filter((m) => m.tier === tier);
      const frame = frameOf(of("current"), of("dimmed"));
      return { all, frame };
    });
    const look = memo("look", [labels, choice.type, compare, stringSet, pickOrder], () => ({
      depiction: "across" as const,
      labels,
      // Where the numbers are fingers the colors are too, at rest as while it sounds.
      colorBy: triadsCompared() ? ("inversion" as const) : labels === "finger" && !(choice.type === "arpeggio" && pickOrder) ? ("finger" as const) : ("role" as const),
    }));
    const outside = faintWord();
    const p = place()?.position;
    const picks = memo("picks", [onNeck, pickOrder, choice, p], () => pickNumbers(onNeck.all));
    const after = next();
    const word: NextPosition["word"] = system === "box" ? "box" : system === "caged" ? "shape" : "position";
    const shown = showNext ? (after ?? null) : null;
    const nextCells = memo("next cells", [shown], () => new Set(shown?.notes.map(cellKey)));
    const markers = memo("markers", [onNeck, neck, look, outside, picks, choice, system, key, nextCells, word], () => {
      const drawn = markerVMs(onNeck.frame, neck, look, { key, instrument: inst });
      return drawn.map((m) => {
        const k = cellKey(m);
        // "E, string 1, fret 5, fifth of ...": the fourth part is named for what is on the neck.
        const parts = m.a11yLabel.split(", ");
        parts[3] = `${parts[3]?.split(" of ")[0] ?? ""} of ${heardAs(choice)}`;
        // A faint note says so, as the grid and the neck name it.
        if (outside !== null && m.tier === "dimmed") parts.push(nextCells.has(k) ? `in the next ${word}` : `outside ${outside}`);
        else if (m.tier === "dimmed" && system === "blues") parts.push("color note");
        const pick = picks?.get(k);
        if (pick !== undefined) parts.push(`pick ${String(pick)}`);
        return { ...m, a11yLabel: parts.join(", "), ...(picks === null ? {} : { label: pick === undefined ? null : String(pick) }) };
      });
    });
    const v = chordVoicings();
    const systems = memo("systems", [choice, inst, key], () => {
      const own = systemsFor(choice, inst, key);
      return SYSTEMS.filter((s) => own.includes(s.value));
    });
    const count = places().length;
    const current = p === undefined ? null : memo("position", [p, neck], () => positionVM(p, neck));
    const onMap = choice.type === "scale" && system === "blues";
    const boxMap = memo("box map", [onMap, onMap ? places() : null, p, neck], (): MapBox[] =>
      onMap
        ? places()
            .map((x) => x.position)
            .map((x, i) => ({ number: i + 1, label: x.label, current: x === p, outline: positionVM(x, neck).outline }))
        : [],
    );
    const colorNotes = memo("color notes", [onMap, markers], () => (onMap ? markers.filter((m) => m.tier === "dimmed").map((m) => m.key) : []));
    const pickLens = lens();
    const fingers = labels === "finger";
    const bars = memo("bars", [v, index, neck, fingers, designing], (): NeckLine[] => {
      const voicing = fingers && !designing ? v?.list[at(v.list.length)]?.voicing : undefined;
      if (voicing === undefined) return [];
      const ends = voicing.barres.map((b) => [{ string: b.fromString, fret: b.fret }, { string: b.toString, fret: b.fret }] as const);
      const where = centersOf(ends.flat(), neck);
      return ends.flatMap(([a, b]) => {
        const from = where.get(cellKey(a));
        const to = where.get(cellKey(b));
        return from === undefined || to === undefined ? [] : [{ from, to }];
      });
    });
    const pickPath = memo("pick path", [picks, neck], (): PickStep[] => {
      // The map keeps the order the notes were numbered in.
      const cells = [...(picks?.keys() ?? [])].map((k): Cell => {
        const [string, fret] = k.split("/").map(Number) as [number, number];
        return { string, fret };
      });
      const where = centersOf(cells, neck);
      return cells.slice(1).flatMap((cell, i) => {
        const from = where.get(cellKey(cells[i] ?? cell));
        const to = where.get(cellKey(cell));
        return from === undefined || to === undefined ? [] : [{ from, to, last: i === cells.length - 2 }];
      });
    });
    const nextVM = memo("next", [after === undefined, showNext, word, shown, neck, markers], (): NextPosition | null =>
      after === undefined
        ? null
        : {
            on: showNext,
            word,
            none: showNext && after === null,
            outline: shown === null ? [] : positionVM(shown, neck).outline,
            keys: markers.filter((m) => m.tier === "dimmed" && nextCells.has(cellKey(m))).map((m) => m.key),
          },
    );
    return {
      message: message ?? core.borrowedNote(),
      type: choice.type,
      key: memo("key", [key], () => keyChoice(key)),
      choice,
      picker: memo("picker", [pickLens, inst, key], () => {
        const vm = lensPickerVM(pickLens ?? plainLens(key), inst);
        return { ...vm, scales: vm.scales.map((x) => ({ ...x, name: scaleWords(x.id as ScaleId) })) };
      }),
      roots: memo("roots", [key], () => rootsOf(key)),
      qualities: choice.type === "triads" ? TRIADS : choice.type === "arpeggio" ? ARPEGGIOS : QUALITIES,
      title: title(),
      titles: memo("titles", [choice, key, inst, places()], () => places().map((x) => title(x))),
      neck,
      markers,
      strings: memo("strings", [onNeck, neck, look], () => stringVMs(onNeck.frame, neck, look)),
      position: memo("place", [system, systems, current, places(), at(count)], () => ({
        system,
        systems,
        current,
        index: count === 0 ? 0 : at(count) + 1,
        count,
        labels: places().map((x) => x.position.label),
      })),
      boxMap,
      colorNotes,
      detail: memo("detail", [choice, key, inst, p, stringSet, inversion], detail),
      hiddenDegrees: memo("hidden degrees", [hidden, choice], () => {
        const own = detail().degrees;
        return own.filter((d) => hidden.includes((semitonesOf(d) ?? -1) % 12));
      }),
      parentScale: choice.type === "scale" ? parentScaleOf(key, choice.scale) : null,
      voicings: memo("diagrams", [v], () => (v === null ? [] : v.list.map((x, i) => chordDiagramVM(x.chord, x.voicing, i + 1, v.list.length)))),
      lowestNote: memo("lowest note", [choice, v], () =>
        choice.type !== "chord" || v === null
          ? null
          : {
              value: String(lowest),
              options: [{ value: "any", label: "Any" }, ...tonesOf(choice.quality).map((t) => ({ value: String(t), label: toneWord(t) }))],
              groups: lowest === "any" ? v.groups : null,
            },
      ),
      nextPosition: nextVM,
      voicingIndex: v === null ? 0 : at(v.list.length),
      rootRow: memo("root row", [key, choice], () => {
        if (choice.type === "scale") return rootRow(key.tonic, minorScale(choice.scale));
        if (choice.type === "intervals") return rootRow(key.tonic, minorScale(key.mode));
        return rootRow(choice.root ?? key.tonic, minorChord(choice.quality));
      }),
      types: memo("types", [choice], () => {
        switch (choice.type) {
          case "scale":
            return scaleTypes(choice.scale);
          case "intervals":
            return null;
          case "chord":
            return chordTypes(QUALITIES, choice.quality, "chart");
          case "arpeggio":
            return chordTypes(ARPEGGIOS, choice.quality, "list");
          case "triads":
            return chordTypes(TRIADS, choice.quality, "list");
        }
      }),
      chordView: choice.type === "chord" ? chordMode : "neck",
      chart: chart(),
      designer: memo("designer", [designing, designed, inst, key], designer),
      triads: memo("triad sets", [choice.type, stringSet, compare, inversion, inst, picked, pair, triadShapes()], () =>
        choice.type !== "triads"
          ? null
          : {
              stringSet,
              compareInversions: compare,
              inversion,
              picked,
              pair,
              shapes: triadShapes().map((t, i, all) => ({ diagram: chordDiagramVM(t.chord, t.voicing, i + 1, all.length), label: t.label })),
              stringSets: [{ value: "all" as const, label: "All strings" }, ...setsOf(inst).map((value) => ({ value, label: setLabel(value) }))],
            },
      ),
      bars,
      pickOrder: choice.type === "arpeggio" ? pickOrder : null,
      pickPath,
      fingerKey: fingers && picks === null && onNeck.all.some((m) => m.finger !== undefined),
      intervals: intervalsState(),
      sounding,
      hearing: hearing !== null,
      savedLenses: memo("saved", [core.profile().savedLenses, inst], () =>
        core.profile().savedLenses.map((s) => ({ id: s.id, name: s.name, title: readable(s.lens, lensTitle(s.lens, inst)) })).reverse(),
      ),
    };
  }

  // -------------------------------------------------------------------------
  // Commands

  /** What is on the neck, kept on the device as the code of a link: the key comes with the lens. */
  function keep(): void {
    const l = lens() ?? plainLens(key);
    const code = encodeState(appState(l));
    if (code.ok) kept.write(code.value);
  }

  function done(): { ok: true } {
    message = null;
    keep();
    view.refresh();
    return OK;
  }

  function refused(reason: string, text: string): Extract<Outcome, { ok: false }> {
    message = text;
    view.refresh();
    return refuse(reason, text);
  }

  /** Keeps to the view that was chosen as far as these systems have it. */
  function keepSystem(systems: readonly PositionChoice[]): void {
    if (waiting !== null && systems.includes(waiting.system)) {
      ({ system, index } = waiting);
      waiting = null;
    } else if (!systems.includes(system)) {
      waiting ??= { system, index };
      system = firstSystem(systems);
      index = 0;
    }
  }

  /** Puts a new lens on the neck at its first place, or the same place when the system still fits. */
  function put(next: LensChoice): void {
    // The choice of lowest note stays with another root or type, as long as the type has such a tone.
    if (next.type === "chord" && lowest !== "any" && !tonesOf(next.quality).includes(lowest)) lowest = 1;
    const systems = systemsFor(next, core.instrument(), key);
    if (next.type !== choice.type) {
      waiting = null;
      system = firstSystem(systems);
      index = 0;
    } else if (next.type === "scale") keepSystem(systems);
    else {
      if (!systems.includes(system)) system = firstSystem(systems);
      // Another interval is shown from the string the last one was.
      if (next.type !== "intervals") index = 0;
    }
    choice = next;
    picked = null;
    pair = null;
    // The builder belongs to chords, and so does the toggle that turns it off; what was put down stays for later.
    if (next.type !== "chord") designing = false;
    hidden = [];
    viewLo = null;
  }

  function fits(c: LensChoice): Extract<Outcome, { ok: false }> | null {
    if (c.type === "arpeggio" && !isArpeggio(c.quality)) return refuse("no-shape", `There are no arpeggio shapes for ${chordText(chordIn(c))} yet.`);
    if (c.type === "triads" && !isTriad(c.quality)) return refuse("not-a-triad", `${chordText(chordIn(c))} has more than three notes, so it is not a triad.`);
    return null;
  }

  /** Works out the choice behind a lens and shows it. */
  function showLens(l: Lens): void {
    key = l.key;
    // A saved view or a link stands for the root's shapes, whatever was chosen last.
    lowest = 1;
    const base = choiceOf(l);
    put(base);
    waiting = null;
    hidden = base.type === "intervals" ? [] : (l.hiddenDegrees ?? []);
    const pos = l.position;
    if (base.type === "scale") {
      const wanted: PositionChoice = pos === undefined || pos.system === "window" ? "whole" : pos.system;
      system = systemsFor(base, core.instrument(), l.key).includes(wanted) ? wanted : "whole";
      index = Math.max(0, places().findIndex((p) => p.position.id === pos?.id));
    } else if (base.type === "arpeggio") {
      const distance = (p: Place): number => Math.abs(p.position.loFret - (pos?.loFret ?? 0)) + Math.abs(p.position.hiFret - (pos?.hiFret ?? 0));
      const all = places();
      index = all.reduce((best, p, i) => (distance(p) < distance(all[best] ?? p) ? i : best), 0);
    }
    compare = true;
    done();
  }

  /** The place of a triad that has another after it on the same strings. */
  const pairOf = (first: number | null | undefined): number | null => (typeof first === "number" && stringSet !== "all" && triadShapes()[first] !== undefined && triadShapes()[first + 1] !== undefined ? first : null);

  /** What another lens than the one on view uses is left as it comes: it is no part of this one. */
  function setup(): NeckSetup {
    const plain: NeckSetup = { index: 0, strings: [1, 2, 3], inversion: 0, compare: true, lowest: 1, chart: false };
    if (choice.type === "chord") return { ...plain, index: at(chordVoicings()?.list.length ?? 0), lowest, chart: chordMode === "chart" };
    if (choice.type === "triads") return { ...plain, strings: stringSet, inversion: stringSet === "all" ? inversion : 0, compare, ...(pair === null ? {} : { pair }) };
    return plain;
  }

  function showKept(l: Lens, neck?: NeckSetup): void {
    showLens(l);
    if (neck === undefined) return;
    if (choice.type === "triads") {
      const strings = neck.strings;
      if (strings === "all" || setsOf(core.instrument()).some((s) => s.join() === strings.join())) stringSet = strings === "all" ? strings : [strings[0], strings[1], strings[2]] as StringSet;
      ({ inversion, compare } = neck);
      pair = pairOf(neck.pair);
    }
    if (choice.type === "chord") {
      if (neck.lowest === "any" || tonesOf(choice.quality).includes(neck.lowest)) lowest = neck.lowest;
      chordMode = neck.chart ? "chart" : "neck";
      // Fewer shapes than there were: brought into range as any place is.
      index = neck.index;
    }
    done();
  }

  function tuneAs(saved: { tuning?: readonly number[] | undefined; capo?: number | undefined }): void {
    const now = core.instrument();
    const kept = { ...now, tuning: [...(saved.tuning ?? now.tuning)], capo: saved.capo ?? now.capo };
    if (sameInstrument(kept, now)) return;
    core.updateSettings({ tuning: kept.tuning, capo: kept.capo });
    core.showToast(`Now in ${presetName(kept.tuning) ?? "your own tuning"}${kept.capo > 0 ? `, capo ${String(kept.capo)}` : ""}, as it was saved`);
  }

  /** The saved view that is just what is on the neck; how the dots are labeled is a setting and not part of it. */
  function savedAs(l: Lens): SavedLens | undefined {
    const { tuning, capo } = core.instrument();
    const text = (lens: Lens, t: readonly number[], c: number): string => oneText([lens, t, c]);
    const here = text(l, tuning, capo);
    return core.profile().savedLenses.find((s) => text(s.lens, s.tuning ?? tuning, s.capo ?? capo) === here);
  }

  function saveView(name: string | undefined, say: boolean): Outcome {
    const l = lens();
    if (l === null) return noLens();
    const there = name === undefined ? savedAs(l) : undefined;
    if (there !== undefined) {
      if (say) core.showToast(`Already saved: ${there.name}`);
      return done();
    }
    if (core.profile().savedLenses.length >= PROFILE_LIMITS.savedLenses) return refused("library-full", LENSES_FULL);
    const { tuning, capo } = core.instrument();
    const saved = { id: deps.newId(), name: typed(name ?? "", PROFILE_LIMITS.nameChars) || typed(title(), PROFILE_LIMITS.nameChars), lens: l, tuning: [...tuning], capo };
    core.updateProfile((p) => ({ ...p, savedLenses: [...p.savedLenses, saved] }));
    if (say) core.showToast(`Saved ${saved.name}`);
    return done();
  }

  const appState = (l: Lens): AppState => {
    const { tuning, capo } = core.settings();
    return { screen: "explore", key: key, tuning, capo, lens: l };
  };

  const noLens = (): Extract<Outcome, { ok: false }> =>
    refused("no-scale", "No scale holds all of these intervals, so this set can be shown but not kept or shared. Take one away.");

  const commands: ExploreCommands = {
    setRoot(note) {
      if (choice.type === "scale" || choice.type === "intervals") return commands.setKey(note, key.mode);
      put({ type: choice.type, root: note, quality: choice.quality });
      done();
    },
    setType(type) {
      switch (choice.type) {
        case "scale":
          if (!Object.hasOwn(SCALES, type)) return refused("no-such-scale", "That is not a scale.");
          // Db major, but C# minor: the key goes by its usual name with the scale.
          if (minorScale(type as ScaleId) !== minorScale(choice.scale)) key = { ...key, tonic: usualRoot(pc(key.tonic), minorScale(type as ScaleId)).note };
          return commands.setLens({ type: "scale", scale: type as ScaleId });
        case "intervals":
          return refused("no-types", "A set of intervals has no types. Show a scale or a chord first.");
        default: {
          const quality = QUALITIES.find((o) => o.value === type)?.value;
          if (quality === undefined) return refused("no-such-chord", "That is not a chord type.");
          const { root } = choice;
          return commands.setLens({ type: choice.type, ...(root === undefined ? {} : { root: minorChord(quality) === minorChord(choice.quality) ? root : usualRoot(pc(root), minorChord(quality)).note }), quality });
        }
      }
    },
    setKey(tonic, mode) {
      key = { tonic, mode };
      // The place the neck was at may not exist in the new key: it goes to the first one that does.
      keepSystem(systemsFor(choice, core.instrument(), key));
      viewLo = null;
      hearOn();
      done();
    },
    showChord(name) {
      const chord = chordOf(name);
      if (chord === undefined) return refused("not-a-chord", `${name.slice(0, 20)} is not a chord.`);
      return commands.setLens({ type: "chord", root: chord.root, quality: chord.quality });
    },
    setLens(next) {
      const wrong = fits(next);
      if (wrong !== null) return refused(wrong.reason, wrong.message);
      put(next);
      return done();
    },
    setPositionSystem(next) {
      if (!systemsFor(choice, core.instrument(), key).includes(next)) {
        return refused("no-such-positions", `The choice ${SYSTEMS.find((s) => s.value === next)?.label ?? "of positions"} does not fit this view.`);
      }
      system = next;
      waiting = null;
      index = 0;
      viewLo = null;
      return done();
    },
    stepPosition(direction) {
      const n = places().length;
      if (n === 0) return;
      index = (at(n) + direction + n) % n;
      viewLo = null;
      done();
    },
    setRoom(frets) {
      const next = Number.isFinite(frets) ? Math.max(0, Math.floor(frets)) : room;
      if (next === room) return;
      room = next;
      view.refresh();
    },
    dragViewport(loFret) {
      if (!Number.isFinite(loFret)) return;
      viewLo = Math.round(loFret);
      done();
    },
    toggleDegree(degree) {
      const semitones = semitonesOf(degree);
      if (choice.type === "intervals") {
        const label = INTERVALS[semitones ?? -1];
        if (label === undefined) return refused("not-an-interval", `${degree} is not an interval.`);
        const on = choice.degrees.includes(label);
        put({ type: "intervals", degrees: INTERVALS.filter((d) => (d === label ? !on : (choice as { degrees: readonly DegreeLabel[] }).degrees.includes(d))) });
        return done();
      }
      const own = boxDegrees() ?? (choice.type === "scale" ? SCALES[choice.scale] : CHORDS[choice.quality]).intervals.map((i) => i % 12);
      if (semitones === undefined || !own.includes(semitones)) return refused("not-in-lens", `${degree} is not part of ${title()}.`);
      hidden = hidden.includes(semitones) ? hidden.filter((s) => s !== semitones) : [...hidden, semitones].sort((a, b) => a - b);
      return done();
    },
    showAllDegrees() {
      hidden = [];
      done();
    },
    auditionNote(string, fret) {
      const inst = core.instrument();
      const midi = noteAt(inst, string, fret);
      if (!midi.ok) return false;
      // Another sound stops the lens that is heard (spec 04 section 3.2).
      stopHearing();
      sound(deps, inst, [[{ string, fret }]]);
      if (!designing) return showShapeOn({ string, fret }, midi.value);
      const others = designed.filter((n) => n.string !== string);
      const was = designed.some((n) => n.string === string && n.fret === fret);
      designed = was ? others : [...others, { string, fret }].sort((a, b) => a.string - b.string);
      done();
      return false;
    },
    auditionLens() {
      const inst = core.instrument();
      if (choice.type === "chord") {
        hear([cellsOf(shapeNow())], 0);
      } else if (choice.type === "triads") {
        hear(triads().map((t) => t.notes), CHORD_EVERY);
      } else if (pairs().length > 0) {
        index = 0;
        hearPairs(0, true);
      } else {
        const { loFret, hiFret } = viewport();
        const byPitch = new Map<number, Cell>();
        for (const m of markersOnNeck()) {
          const midi = noteAt(inst, m.string, m.fret);
          if (m.tier === "current" && m.fret >= loFret && m.fret <= hiFret && midi.ok && !byPitch.has(midi.value)) byPitch.set(midi.value, m);
        }
        const run = [...byPitch].sort((a, b) => a[0] - b[0]).map(([, cell]) => [cell]);
        hear(run, NOTE_EVERY);
      }
    },
    stopLens: stopHearing,
    stepVoicing(direction) {
      const n = chordVoicings()?.list.length ?? 0;
      if (n === 0) return;
      index = (at(n) + direction + n) % n;
      viewLo = null;
      done();
    },
    setChordView(view) {
      chordMode = view;
      if (view === "chart") designing = false;
      done();
    },
    showVoicing(quality, place) {
      if (choice.type !== "chord") return refused("not-chord", "Shapes are for a chord. Show a chord first.");
      if (!QUALITIES.some((o) => o.value === quality)) return refused("no-such-chord", "That is not a chord type.");
      const inst = core.instrument();
      const shape = shapesOf(inst, { root: chordIn(choice).root, quality }).find((x) => x.place === place);
      if (shape === undefined) return refused("no-such-shape", "That chord has no such shape.");
      // The chart's boxes are the root's shapes.
      lowest = 1;
      put({ type: "chord", ...(choice.root === undefined ? {} : { root: choice.root }), quality });
      index = place;
      strum();
      return done();
    },
    pickVoicing(place) {
      const n = chordVoicings()?.list.length ?? 0;
      if (!Number.isInteger(place) || place < 0 || place >= n) return;
      index = place;
      viewLo = null;
      strum();
      done();
    },
    setLowestNote(value) {
      if (choice.type !== "chord") return refused("not-chord", "Shapes are for a chord. Show a chord first.");
      const tone = value === "any" ? "any" : tonesOf(choice.quality).find((t) => String(t) === value);
      if (tone === undefined) return refused("no-such-tone", "That chord has no such note.");
      lowest = tone;
      index = 0;
      viewLo = null;
      return done();
    },
    setShowNext(on) {
      showNext = on;
      viewLo = null;
      done();
    },
    setDesigner(on) {
      designing = on;
      done();
    },
    clearDesigner() {
      designed = [];
      done();
    },
    setStringSet(strings) {
      if (choice.type !== "triads") return refused("not-triads", "String sets are for triads. Show triads first.");
      if (strings !== "all" && !setsOf(core.instrument()).some((s) => s.every((x, i) => x === strings[i]))) return refused("no-such-strings", "Triads sit on three strings next to each other.");
      stringSet = strings;
      picked = null;
      pair = null;
      viewLo = null;
      return done();
    },
    pickTriad(place) {
      const shape = triadShapes()[place];
      if (shape === undefined) return;
      picked = picked === place ? null : place;
      // One that is not of the change that is looped: that is over.
      if (pair !== null && place !== pair && place !== pair + 1) pair = null;
      if (!busy()) {
        heardOut();
        sound(deps, core.instrument(), [cellsOf(shape.voicing)], 0, true);
      }
      done();
    },
    pairTriads(first) {
      picked = null;
      pair = first === pair ? null : pairOf(first);
      done();
    },
    setInversion(next) {
      if (choice.type !== "triads") return refused("not-triads", "Inversions are chosen for triads. Show triads first.");
      inversion = next;
      picked = null;
      pair = null;
      viewLo = null;
      return done();
    },
    setCompareInversions(on) {
      compare = on;
      done();
    },
    setPickOrder(on) {
      pickOrder = on;
      done();
    },
    pickInterval(degree) {
      const label = INTERVALS[semitonesOf(degree) ?? -1];
      if (label === undefined) return refused("not-an-interval", `${degree} is not an interval.`);
      put({ type: "intervals", degrees: setOf(label) });
      index = at(pairs().length);
      hearPairs(index, hearing?.all ?? false);
      return done();
    },
    playInterval(place) {
      if (pairs()[place] === undefined) return;
      index = place;
      hearPairs(place, hearing?.all ?? false);
    },
    saveLens: (name) => saveView(name, true),
    openSavedLens(id) {
      const saved = core.profile().savedLenses.find((s) => s.id === id);
      if (saved === undefined) return refused("not-found", "That saved view is no longer here.");
      tuneAs(saved);
      showLens(saved.lens);
      opened.emit();
      return OK;
    },
  };

  /** Sounds the shape on the neck as a strum. */
  function strum(): void {
    if (busy()) return;
    // The strum cuts the lens that is heard: it is not heard any more.
    heardOut();
    sound(deps, core.instrument(), [cellsOf(shapeNow())], 0, true);
  }

  /**
   * A press on a root of the chord on the neck shows the shape built on it, from the shapes on offer: the one whose lowest
   * note it is; else one that holds it, unless the shape in view already does; else nothing but the note. Among several,
   * the nearest in the list. True when the shape changed.
   */
  function showShapeOn(cell: Cell, midi: number): boolean {
    if (choice.type !== "chord" || chordMode !== "neck" || hidden.includes(0) || midi % 12 !== pc(chordIn(choice).root)) return false;
    const list = chordVoicings()?.list ?? [];
    if (list.length === 0) return false;
    const now = at(list.length);
    const to = shapeForRoot(core.instrument(), list.map((x) => x.voicing), now, cell);
    if (to === now) return false;
    index = to;
    viewLo = null;
    // The frets in view keep the pressed note: where the screen shows pages of 12, the page that has it.
    const { loFret, hiFret } = viewport();
    if (room > 0 && hiFret - loFret === 12) {
      const page = (loFret + hiFret) / 2 > 12 ? 12 : 0;
      if (page === 0 ? cell.fret > 12 : cell.fret <= 12) viewLo = 12 - page;
    } else if (cell.fret < loFret || cell.fret > hiFret) viewLo = cell.fret < loFret ? cell.fret - 1 : cell.fret - (hiFret - loFret);
    done();
    return true;
  }

  function exerciseLens(connect = false): ReturnType<Explorer["exerciseLens"]> {
    const all = connect ? allBoxes() : undefined;
    const l = all === undefined ? lens() : memo("every box", [lens()], () => lensAt(all));
    // The generator reads the scale or chord of a lens and not its hidden degrees, so a bare set of intervals would come out as a scale.
    if (l === null || choice.type === "intervals") return refuse("intervals", "Exercises run over a scale, chord or arpeggio. Choose one under Show.");
    return { ok: true, lens: l };
  }

  const view = createView(build, commands);
  core.onChange(() => view.refresh());

  // What the last visit left on this screen, if it left anything that can be read.
  const left = kept.read();
  let restored = false;
  if (left !== null) {
    const plain = plainLens(key);
    const { state, warnings } = decodeState(left, appState(plain));
    if (left !== "" && warnings.every((w) => w.code === "invalid-field")) {
      showLens(state.lens);
      restored = true;
    }
  }

  const titleOf = (connect = false): string => {
    const all = connect ? allBoxes() : undefined;
    return all === undefined ? title() : title({ position: all });
  };

  return { ...view, onOpened: opened.subscribe, lens, exerciseLens, showLens: showKept, setup, tuneAs, saveView: () => saveView(undefined, false), viewSaved: () => {
    const l = lens();
    return l !== null && savedAs(l) !== undefined;
  }, title: titleOf, room: () => (limits === undefined ? room : core.instrument().frets), viewport, restored, current: () => ({ choice, key }), triadShapes, triadsPlayed, triadsCompared, fingered, chordShape, showTriads: () => {
    if (picked === null) return;
    picked = null;
    view.refresh();
  }, silence: stopHearing };
}

// ---------------------------------------------------------------------------

/** The kind of lens a stored or shared one is. */
export function choiceOf(l: Lens): LensChoice {
  if (l.chord !== undefined && l.scale === undefined) {
    const { root, quality } = l.chord;
    if (l.colorBy === "inversion" && isTriad(quality)) return { type: "triads", root, quality };
    if (l.position?.system === "window" && isArpeggio(quality)) return { type: "arpeggio", root, quality };
    return { type: "chord", root, quality };
  }
  const scale = l.scale ?? l.key.mode;
  if (l.degreesRelativeTo !== "chord" || l.chord !== undefined) return { type: "scale", scale };
  return {
    type: "intervals",
    degrees: SCALES[scale].intervals.filter((i) => l.hiddenDegrees?.includes(i) !== true).map((i) => INTERVALS[i % 12] ?? "1"),
  };
}

const cellsOf = (v: Voicing | undefined): Cell[] => (v?.frets ?? []).flatMap((fret, i) => (fret === null ? [] : [{ string: i + 1, fret }]));

/** A shape of the chord on offer, and the chord it is named for: with a slash where its lowest note is not the root. */
interface Shape {
  chord: ChordSymbol;
  voicing: Voicing;
}

/** The numbers of a chord's first four tones, in the order of its formula: 1, 3, 5, 7. */
const tonesOf = (q: ChordQualityId): number[] => chordDegrees(q).slice(0, 4).map((d) => Number(d.replace(/\D/g, "")));

const toneWord = (n: number): string => (n === 1 ? "Root" : `${String(n)}${n === 2 ? "nd" : n === 3 ? "rd" : "th"}`);

/** The fingers of notes held together, by string number less one; empty where no four fingers reach them. */
function fingersOf(cells: readonly Cell[], inst: Instrument): Voicing["fingers"] {
  const frets = inst.tuning.map((_, i) => cells.find((c) => c.string === i + 1)?.fret ?? null);
  return inHand({ frets, fingers: [], barres: [], baseFret: 1, toneRoles: [], omitted: [], source: "generated", difficulty: 0 })?.fingers ?? [];
}

/** The place in `list` a press on the root at `cell` goes to, `now` where nothing changes. */
export function shapeForRoot(inst: Instrument, list: readonly Voicing[], now: number, cell: Cell): number {
  const midiOf = (c: Cell): number => {
    const r = noteAt(inst, c.string, c.fret);
    return r.ok ? r.value : Number.POSITIVE_INFINITY;
  };
  const holds = (v: Voicing): boolean => v.frets[cell.string - 1] === cell.fret;
  const lowestIn = (v: Voicing): boolean => holds(v) && midiOf(cell) === Math.min(...cellsOf(v).map(midiOf));
  const nearest = (fits: (v: Voicing) => boolean): number | undefined =>
    list
      .map((v, i) => ({ v, i }))
      .filter(({ v }) => fits(v))
      .sort((a, b) => Math.abs(a.i - now) - Math.abs(b.i - now) || a.i - b.i)[0]?.i;
  const built = nearest(lowestIn);
  if (built !== undefined) return built;
  const current = list[now];
  if (current !== undefined && holds(current)) return now;
  return nearest(holds) ?? now;
}

/**
 * The position shown as the next one: the one after `at` in the stepper's order, moved by whole octaves so that it is the
 * nearest one starting higher up the neck than the one at `at`; `null` where it then runs past the last fret.
 */
export function nextPosition(all: readonly Position[], at: number, lastFret: number): Position | null {
  const now = all[at];
  const after = all[(at + 1) % all.length];
  if (now === undefined || after === undefined) return null;
  const up = 12 * (Math.floor((now.loFret - after.loFret) / 12) + 1);
  if (after.hiFret + up > lastFret) return null;
  return { ...after, loFret: after.loFret + up, hiFret: after.hiFret + up, notes: after.notes.map((n) => ({ string: n.string, fret: n.fret + up })) };
}

const setsOf = (inst: Instrument): StringSet[] => Array.from({ length: Math.max(0, inst.tuning.length - 2) }, (_, i) => [i + 1, i + 2, i + 3]);
const setLabel = (s: StringSet): string => `strings ${String(s[0])} to ${String(s[2])}`;
