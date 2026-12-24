/**
 * Explore: one lens on a still neck. What the player chose is kept as a
 * {@link LensChoice} and a place on the neck; the engine's `Lens` is made from
 * it to draw, save, share and practice.
 */

import type {
  AppState,
  ArpeggioShape,
  ChordSymbol,
  ContextMarker,
  DegreeLabel,
  FretWindow,
  FretboardFrame,
  Instrument,
  Key,
  Lens,
  LensBase,
  LensDetailVM,
  MarkerVM,
  NeckVM,
  NoteName,
  OverlayMembership,
  Position,
  ScaleId,
  Point,
  StringSet,
  TriadInversion,
  TriadVoicing,
  Voicing,
} from "@gt/contracts";
import { arpeggioShapes, assignFingers, describeVoicing, noteAt, noteMap, positions, triadVoicings, voicings } from "@gt/fretboard";
import { lensTitle, resolveLens } from "@gt/lens";
import { SCALES, CHORDS, nameChord, pc, spell, spellChord } from "@gt/theory";
import { PROFILE_LIMITS, decodeState, encodeState } from "@gt/persistence";
import { chordDiagramVM, lensDetailVM, lensPickerVM, markerVMs, neckVM, positionVM, stringVMs } from "@gt/viewmodels";
import { chartOf, shapesOf } from "./chart";
import { OK, refuse, type Core } from "./core";
import { FIRST_KEY, keyChoice } from "./keys";
import { copyLink, readLink } from "./link";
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
  noteText,
  parentScaleOf,
  parseIntervals,
  ROOT_ROW,
  chordTypes,
  rootsOf,
  scaleTypes,
  scaleWords,
  scaleHolding,
  semitonesOf,
  wholeNeck,
  without,
} from "./music";
import { silence as silenceAll, sound, type Cell } from "./sound";
import { createEmitter, createMemo, createView } from "./store";
import { LENSES_FULL, typed } from "./typed";
import type {
  ChartChord,
  ChordView,
  DesignerState,
  ExploreCommands,
  ExploreFacade,
  ExploreState,
  LensChoice,
  NeckLine,
  Option,
  Outcome,
  OverlayChoice,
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
  { value: "whole", label: "Whole neck" },
];

export interface Explorer extends ExploreFacade {
  refresh(): void;
  onStale(listener: () => void): () => void;
  /** Called when the lens was sent to Practice, once it is known that there is an exercise to start. */
  onSent(listener: () => void): () => void;
  /** The lens as the engine takes it, `null` for a set of intervals that no scale holds. */
  lens(): Lens | null;
  /** The lens an exercise can run over, or why there is none. */
  exerciseLens(): { ok: true; lens: Lens } | Extract<Outcome, { ok: false }>;
  /** Shows a lens; its key comes along. */
  showLens(lens: Lens): void;
  title(): string;
  /** What is chosen and the key it is in, without building the whole state. */
  current(): { choice: LensChoice; key: Key };
  /** Stops the lens that is heard: the screen is left (spec 04 section 3.2, "Hear it stops"). */
  silence(): void;
}

/** A place on the neck: a scale position, or the shape of an arpeggio. */
interface Place {
  position: Position;
  /** Set for an arpeggio: its notes carry fingers. */
  shape?: ArpeggioShape;
}

/** The chart when there is none: one array, so that the state does not change for nothing. */
const NO_CHART: readonly ChartChord[] = [];

const cellKey = (c: Cell): string => `${String(c.string)}/${String(c.fret)}`;

/**
 * One view of the neck with a key of its own. Explore is one of these; the drill in Practice is another, so that
 * nothing set on one screen changes the other (UX-03a). `subject` names where each keeps itself on the device.
 */
export function createExplorer(core: Core, subject = "explore"): Explorer {
  const { deps } = core;
  const kept = core.kept(subject);
  const memo = createMemo();
  const sent = createEmitter();
  let key: Key = FIRST_KEY;
  let choice: LensChoice = { type: "scale", scale: "minor-pentatonic" };
  let overlay: OverlayChoice | null = null;
  let system: PositionChoice = "box";
  /** 0-based place among the positions, shapes or voicings; brought into range when read. */
  let index = 0;
  /** Degrees hidden, as semitones above the lens's own root. */
  let hidden: readonly number[] = [];
  let viewLo: number | null = null;
  /** How many frets the neck has room for at the width it is drawn; 0 until the screen has said. */
  let room = 0;
  let stringSet: TriadStrings = [1, 2, 3];
  let compare = true;
  /** The inversion shown while the triads are on all strings. */
  let inversion: TriadInversion = 0;
  /** Arpeggio: the notes of the shape are numbered in pick order. */
  let pickOrder = false;
  let designing = false;
  /** How the chord lens is shown; the other lenses have the neck only. */
  let chordMode: ChordView = "neck";
  let designed: readonly Cell[] = [];
  let filter: { text: string; error: string | null } = { text: "", error: null };
  let message: string | null = null;
  /** The timer that says the lens has rung out, while it sounds after Hear it; `null` when it does not. */
  let hearing: { timer: unknown } | null = null;

  /** The lens is over: by itself, or cut. Says so when it was sounding. */
  function heardOut(): void {
    if (hearing === null) return;
    deps.clearTimeout(hearing.timer);
    hearing = null;
    view.refresh();
  }

  /** Stops the lens that sounds after Hear it, at once; nothing when none does. */
  function stopHearing(): void {
    if (hearing === null) return;
    silenceAll(deps);
    heardOut();
  }

  /** Sounds the lens from its beginning and says it sounds until its last note has rung. */
  function hear(groups: readonly (readonly Cell[])[], every: number): void {
    if (hearing !== null) deps.clearTimeout(hearing.timer);
    hearing = null;
    const seconds = sound(deps, core.instrument(), groups, every, true);
    if (seconds > 0) {
      const timer = deps.setTimeout(() => {
        if (hearing?.timer === timer) heardOut();
      }, Math.ceil(seconds * 1000));
      hearing = { timer };
    }
    view.refresh();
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
    return SYSTEMS.map((s) => s.value).filter((s) => s === "whole" || positions(inst, key.tonic, c.scale, s).ok);
  };

  /** The places the current system offers; empty for the whole neck. */
  function places(): readonly Place[] {
    const inst = core.instrument();
    return memo("places", [choice, system, inst, key], (): Place[] => {
      if (choice.type === "scale" && system !== "whole") {
        const r = positions(inst, key.tonic, choice.scale, system);
        return r.ok ? r.value.map((position) => ({ position })) : [];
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

  function chordVoicings(): { chord: ChordSymbol; list: readonly Voicing[] } | null {
    if (choice.type !== "chord") return null;
    const c = choice;
    const inst = core.instrument();
    return memo("voicings", [c, key, inst], () => {
      const chord = chordIn(c);
      const r = voicings(inst, chord);
      return { chord, list: r.ok ? r.value : [] };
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
    const place = v === null ? 0 : at(v.list.length);
    const { quality } = choice;
    return memo("chart on the neck", [all, quality, place], () =>
      all.map((c) => (c.quality === quality ? { ...c, current: Math.max(0, c.shapes.findIndex((x) => x.place === place)) } : c)),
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

  function baseOf(c: LensChoice): LensBase | null {
    const shared = { key: key, labels: core.settings().labels, colorBy: "role", ghosts: false } as const;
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

  function overlayBase(c: OverlayChoice): LensBase {
    const shared = { key: key, labels: core.settings().labels, colorBy: "role", ghosts: false } as const;
    return c.type === "scale"
      ? { ...shared, scale: c.scale, degreesRelativeTo: "key" }
      : { ...shared, chord: chordIn(c), degreesRelativeTo: "chord" };
  }

  /** A title with the words a person reads for a major or natural minor scale (UX-12e): "A natural minor", not "A aeolian". */
  function readable(l: { key: Key; scale?: ScaleId; chord?: unknown }, text: string): string {
    const id = l.scale ?? l.key.mode;
    if (l.chord !== undefined && l.scale === undefined) return text;
    const said = scaleWords(id);
    return said === SCALES[id].name ? text : text.replace(`${noteText(l.key.tonic)} ${SCALES[id].name.toLowerCase()}`, `${noteText(l.key.tonic)} ${said.toLowerCase()}`);
  }

  function lens(): Lens | null {
    const p = place()?.position;
    return memo("lens", [choice, overlay, hidden, key, core.instrument(), core.settings().labels, p, system], () => {
      const base = baseOf(choice);
      if (base === null) return null;
      const position =
        p === undefined
          ? {}
          : { position: choice.type === "arpeggio" ? { system: "window" as const, loFret: p.loFret, hiFret: p.hiFret } : { system: p.system, id: p.id } };
      return { ...base, ...position, ...(overlay === null ? {} : { overlay: overlayBase(overlay) }) };
    });
  }

  function title(): string {
    const inst = core.instrument();
    if (choice.type === "intervals") return `${noteText(key.tonic)}: ${choice.degrees.join(", ") || "no intervals"}`;
    if (choice.type === "arpeggio") {
      const p = place();
      return `${chordText(chordIn(choice))} arpeggio${p === undefined ? "" : `, ${p.position.label}`}`;
    }
    if (choice.type === "triads") {
      const where = stringSet === "all" ? `${INVERSION_WORDS[inversion]}, all strings` : setLabel(stringSet);
      return `${chordText(chordIn(choice))} triads, ${where}`;
    }
    const base = lens();
    if (base === null) return "";
    return readable(base, lensTitle(without(base, "overlay"), inst));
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
      labels: { degree: byPc.get(n.pc) ?? "1", note: noteText(spell(key, n.pc)) },
    }));
  }

  /** The cells the lens is limited to beyond what the engine's lens says, with what a cell adds to its marker. */
  function form(): Map<string, Partial<ContextMarker>> | null {
    if (choice.type === "arpeggio") return new Map(place()?.shape?.notes.map((n) => [cellKey(n), { finger: n.finger }]) ?? []);
    if (choice.type === "triads") return new Map(triads().flatMap((t) => t.notes.map((n) => [cellKey(n), { inversion: t.inversion }] as const)));
    return null;
  }

  /**
   * What the faint notes round the position are outside of (its name), or `null`
   * where there are none: a scale or an arpeggio with a position. With an
   * overlay they are those of the first pattern only; they are gray and dotted
   * and do not muddy the overlay's inks.
   */
  function faintWord(): string | null {
    if (choice.type !== "scale" && choice.type !== "arpeggio") return null;
    const p = place()?.position;
    return p === undefined || (choice.type === "scale" && system === "whole") ? null : p.label;
  }

  function markersOnNeck(): ContextMarker[] {
    const inst = core.instrument();
    if (choice.type === "intervals") {
      const own = intervalMarkers(choice.degrees);
      if (overlay === null) return own;
      const over = resolveLens(inst, overlayBase(overlay));
      const mine = new Map(own.map((m) => [cellKey(m), m]));
      const others = (over.ok ? over.value : []).filter((m) => m.tier === "current");
      const shared = new Set(others.map(cellKey).filter((k) => mine.has(k)));
      return [
        ...own.map((m) => ({ ...m, inOverlay: shared.has(cellKey(m)) ? ("both" as const) : ("a" as const) })),
        ...others.filter((m) => !shared.has(cellKey(m))).map((m) => ({ ...m, inOverlay: "b" as const })),
      ];
    }
    const l = lens();
    // An arpeggio's window is only for sharing: its cells decide here.
    const wide = l === null ? null : choice.type === "arpeggio" ? without(l, "position") : l;
    const r = wide === null ? undefined : resolveLens(inst, wide);
    if (r?.ok !== true) return [];
    const cells = form();
    if (cells !== null) {
      return r.value.flatMap((m): ContextMarker[] => {
        const extra = cells.get(cellKey(m));
        if (extra !== undefined) return [{ ...m, ...extra }];
        // Outside the shape the overlay's own notes stay as they are, and the arpeggio's other notes are faint.
        if (m.inOverlay === "b" || m.inOverlay === "both") return [{ ...m, inOverlay: "b" }];
        return faintWord() === null ? [] : [{ ...m, tier: "dimmed" }];
      });
    }
    if (choice.type === "scale" && l !== null && l.position !== undefined && faintWord() !== null) {
      // The rest of the scale, beyond the position, faint: the same lens with no position and no hidden degree brought back.
      const whole = resolveLens(inst, without(l, "position", "overlay"));
      const have = new Set(r.value.map(cellKey));
      return [...r.value, ...(whole.ok ? whole.value.filter((m) => !have.has(cellKey(m))).map((m): ContextMarker => ({ ...m, tier: "dimmed" })) : [])];
    }
    const v = chordVoicings();
    const voicing = v?.list[at(v.list.length)];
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
    if (c.type === "scale") return `${spokenNote(key.tonic)} ${scaleWords(c.scale).toLowerCase()}`;
    if (c.type === "intervals") return spokenNote(key.tonic);
    const chord = chordIn(c);
    return `${spokenNote(chord.root)} ${CHORDS[chord.quality].family} chord`;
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
      .filter((m) => m.tier === "current" && m.inOverlay !== "b" && shape.has(cellKey(m)))
      .sort((a, b) => b.string - a.string || a.fret - b.fret);
    return new Map(notes.map((m, i) => [cellKey(m), i + 1]));
  }

  function viewport(): FretWindow {
    const inst = core.instrument();
    const { hiFret: end } = wholeNeck(inst);
    let lo = 0;
    let hi = end;
    const p = place()?.position;
    if (p !== undefined) {
      lo = p.loFret <= 2 ? 0 : p.loFret - 1;
      hi = Math.min(end, p.hiFret + 1);
    } else if (choice.type === "chord") {
      const v = chordVoicings();
      const frets = cellsOf(v?.list[at(v.list.length)]).map((c) => c.fret).filter((f) => f > 0);
      const top = Math.max(0, ...frets);
      lo = top <= CHORD_VIEW_FRETS ? 0 : Math.max(0, Math.min(end - CHORD_VIEW_FRETS, Math.min(...frets) - 3));
      hi = Math.min(end, lo + CHORD_VIEW_FRETS);
    } else if (choice.type === "triads") {
      hi = Math.min(end, Math.max(CHORD_VIEW_FRETS, ...triads().flatMap((t) => t.notes.map((n) => n.fret + 1))));
    }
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

  function detail(): LensDetailVM {
    if (choice.type === "scale") {
      const vm = lensDetailVM({ key, scale: choice.scale, degreesRelativeTo: "key", labels: "degree", colorBy: "role", ghosts: false });
      return { ...vm, title: readable({ key, scale: choice.scale }, vm.title) };
    }
    if (choice.type === "intervals") {
      const root = pc(key.tonic);
      return {
        title: title(),
        degrees: [...choice.degrees],
        notes: choice.degrees.map((d) => noteText(spell(key, ((root + (semitonesOf(d) ?? 0)) % 12) as ReturnType<typeof pc>))),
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
    const fingered = assignFingers(voicing);
    return {
      ...base,
      name: chordText(chord),
      alternatives: named.value.alternatives.map((a) => chordText(a.chord)),
      diagram: chordDiagramVM(chord, fingered.ok ? fingered.value : voicing),
    };
  }

  function build(): ExploreState {
    const settings = core.settings();
    const inst = core.instrument();
    const inputs = [choice, overlay, system, index, hidden, stringSet, compare, inversion, inst, key, settings.labels] as const;
    const window = viewport();
    const orientation = settings.orientation;
    const neck = memo("neck", [inst, window.loFret, window.hiFret, orientation, settings.handedness], () =>
      neckVM({ instrument: inst, viewport: window, orientation, handedness: settings.handedness }),
    );
    const onNeck = memo("on neck", inputs, () => {
      const all = markersOnNeck();
      const of = (tier: ContextMarker["tier"]): ContextMarker[] => all.filter((m) => m.tier === tier);
      const frame = frameOf(of("current"), of("dimmed"));
      return { all, frame, overlaid: new Map(all.flatMap((m) => (m.inOverlay === undefined ? [] : [[cellKey(m), m.inOverlay] as const]))) };
    });
    const look = memo("look", [settings.labels, choice.type, compare, stringSet], () => ({
      depiction: "across" as const,
      labels: settings.labels,
      colorBy: choice.type === "triads" && compare && stringSet !== "all" ? ("inversion" as const) : ("role" as const),
    }));
    const outside = faintWord();
    const p = place()?.position;
    const picks = memo("picks", [onNeck, pickOrder, choice, p], () => pickNumbers(onNeck.all));
    const markers = memo("markers", [onNeck, neck, look, outside, picks, choice, overlay, key], () => {
      const drawn = markerVMs(onNeck.frame, neck, look, { key, instrument: inst });
      // A note of the overlay only is counted from the overlay's own root, not the first lens's.
      const second = new Map<string, string>();
      const over = overlay === null ? null : resolveLens(inst, overlayBase(overlay));
      if (over?.ok === true) {
        for (const m of markerVMs(frameOf(over.value, []), neck, look, { key, instrument: inst })) second.set(cellKey(m), m.a11yLabel.split(", ")[3]?.split(" of ")[0] ?? "");
      }
      return drawn.map((m) => {
        const k = cellKey(m);
        // "E, string 1, fret 5, fifth of ...": the fourth part is named for what is on the neck.
        const parts = m.a11yLabel.split(", ");
        const other = overlay !== null && onNeck.overlaid.get(k) === "b" ? overlay : null;
        const degree = other === null ? parts[3]?.split(" of ")[0] : second.get(k);
        parts[3] = `${degree ?? ""} of ${heardAs(other ?? choice)}`;
        // A faint note says so, as the grid and the neck name it.
        if (outside !== null && m.tier === "dimmed") parts.push(`outside ${outside}`);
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
    const pickLens = lens();
    const fingers = settings.labels === "finger";
    const bars = memo("bars", [v, index, neck, fingers, designing], (): NeckLine[] => {
      const voicing = fingers && !designing ? v?.list[at(v.list.length)] : undefined;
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
    return {
      message: message ?? core.borrowedNote(),
      type: choice.type,
      key: memo("key", [key], () => keyChoice(key)),
      choice,
      picker: memo("picker", [pickLens, inst, key], () => {
        const vm = lensPickerVM(pickLens ?? { key, degreesRelativeTo: "key", labels: "degree", colorBy: "role", ghosts: false }, inst);
        return { ...vm, scales: vm.scales.map((x) => ({ ...x, name: scaleWords(x.id as ScaleId) })) };
      }),
      roots: memo("roots", [key], () => rootsOf(key)),
      qualities: choice.type === "triads" ? TRIADS : choice.type === "arpeggio" ? ARPEGGIOS : QUALITIES,
      title: title(),
      overlay: overlay === null ? null : memo("overlay", [overlay, key, inst], () => ({ choice: overlay as OverlayChoice, title: readable(overlayBase(overlay as OverlayChoice), lensTitle(overlayBase(overlay as OverlayChoice), inst)) })),
      neck,
      markers,
      membership: memo("membership", [markers], () => membershipOf(markers, onNeck.overlaid)),
      strings: memo("strings", [onNeck, neck, look], () => stringVMs(onNeck.frame, neck, look)),
      position: memo("place", [system, systems, current, count, at(count)], () => ({
        system,
        systems,
        current,
        index: count === 0 ? 0 : at(count) + 1,
        count,
      })),
      detail: memo("detail", [choice, key, inst, p, stringSet, inversion], detail),
      hiddenDegrees: memo("hidden degrees", [hidden, choice], () => {
        const own = detail().degrees;
        return own.filter((d) => hidden.includes((semitonesOf(d) ?? -1) % 12));
      }),
      parentScale: choice.type === "scale" ? parentScaleOf(key, choice.scale) : null,
      voicings: memo("diagrams", [v], () => (v === null ? [] : v.list.map((x, i) => chordDiagramVM(v.chord, x, i + 1, v.list.length)))),
      voicingIndex: v === null ? 0 : at(v.list.length),
      rootRow: memo("root row", [key, choice], () => {
        const root = pc(choice.type === "scale" || choice.type === "intervals" ? key.tonic : (choice.root ?? key.tonic));
        return ROOT_ROW.map((r) => ({ ...r, on: pc(r.note) === root }));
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
      triads: memo("triad sets", [choice.type, stringSet, compare, inversion, inst], () =>
        choice.type !== "triads"
          ? null
          : {
              stringSet,
              compareInversions: compare,
              inversion,
              stringSets: [{ value: "all" as const, label: "All strings" }, ...setsOf(inst).map((value) => ({ value, label: setLabel(value) }))],
            },
      ),
      bars,
      pickOrder: choice.type === "arpeggio" ? pickOrder : null,
      pickPath,
      fingerKey: fingers && picks === null && onNeck.all.some((m) => m.finger !== undefined),
      intervals: memo("intervals", [choice, filter], () => {
        const on = choice.type === "intervals" ? choice.degrees : [];
        return { chips: INTERVALS.map((degree) => ({ degree, on: on.includes(degree) })), ...filter };
      }),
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
    const l = lens() ?? { key, degreesRelativeTo: "key" as const, labels: "degree" as const, colorBy: "role" as const, ghosts: false };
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

  /** Puts a new lens on the neck at its first place, or the same place when the system still fits. */
  function put(next: LensChoice): void {
    const systems = systemsFor(next, core.instrument(), key);
    if (next.type !== choice.type || !systems.includes(system)) {
      system = systems.includes("box") ? "box" : (systems[0] ?? "whole");
      index = 0;
    } else if (next.type !== "scale") index = 0;
    choice = next;
    hidden = [];
    viewLo = null;
    if (next.type === "intervals") filter = { text: next.degrees.join(", "), error: null };
  }

  function fits(c: LensChoice): Extract<Outcome, { ok: false }> | null {
    if (c.type === "arpeggio" && !isArpeggio(c.quality)) return refuse("no-shape", `There are no arpeggio shapes for ${chordText(chordIn(c))} yet.`);
    if (c.type === "triads" && !isTriad(c.quality)) return refuse("not-a-triad", `${chordText(chordIn(c))} has more than three notes, so it is not a triad.`);
    return null;
  }

  /** Works out the choice behind a lens and shows it. */
  function showLens(l: Lens): void {
    key = l.key;
    const base = choiceOf(l);
    put(base);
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
    const over = l.overlay ?? (l.scale !== undefined && l.chord !== undefined ? without(l, "scale", "overlay") : undefined);
    const other = over === undefined ? null : choiceOf(over);
    overlay = other === null ? null : other.type === "scale" ? other : other.type === "intervals" ? null : { type: "chord", root: other.root ?? l.key.tonic, quality: other.quality };
    compare = true;
    done();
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
          return commands.setLens({ type: "scale", scale: type as ScaleId });
        case "intervals":
          return refused("no-types", "A set of intervals has no types. Show a scale or a chord first.");
        default: {
          const quality = QUALITIES.find((o) => o.value === type)?.value;
          if (quality === undefined) return refused("no-such-chord", "That is not a chord type.");
          return commands.setLens({ type: choice.type, ...(choice.root === undefined ? {} : { root: choice.root }), quality });
        }
      }
    },
    setKey(tonic, mode) {
      key = { tonic, mode };
      // The place the neck was at may not exist in the new key: it goes to the first one that does.
      const systems = systemsFor(choice, core.instrument(), key);
      if (!systems.includes(system)) system = systems.includes("box") ? "box" : (systems[0] ?? "whole");
      viewLo = null;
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
    setOverlay(next) {
      overlay = next;
      return done();
    },
    clearOverlay() {
      overlay = null;
      done();
    },
    setPositionSystem(next) {
      if (!systemsFor(choice, core.instrument(), key).includes(next)) {
        return refused("no-such-positions", `The choice ${SYSTEMS.find((s) => s.value === next)?.label ?? "of positions"} does not fit this view.`);
      }
      system = next;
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
      const own = (choice.type === "scale" ? SCALES[choice.scale] : CHORDS[choice.quality]).intervals.map((i) => i % 12);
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
      if (!noteAt(inst, string, fret).ok) return;
      // Another sound stops the lens that is heard (spec 04 section 3.2).
      stopHearing();
      sound(deps, inst, [[{ string, fret }]]);
      if (!designing) return;
      const others = designed.filter((n) => n.string !== string);
      const was = designed.some((n) => n.string === string && n.fret === fret);
      designed = was ? others : [...others, { string, fret }].sort((a, b) => a.string - b.string);
      done();
    },
    auditionLens() {
      const inst = core.instrument();
      if (choice.type === "chord") {
        const v = chordVoicings();
        hear([cellsOf(v?.list[at(v.list.length)])], 0);
      } else if (choice.type === "triads") {
        hear(triads().map((t) => t.notes), CHORD_EVERY);
      } else {
        const { loFret, hiFret } = viewport();
        const byPitch = new Map<number, Cell>();
        for (const m of markersOnNeck()) {
          const midi = noteAt(inst, m.string, m.fret);
          if (m.inOverlay !== "b" && m.tier === "current" && m.fret >= loFret && m.fret <= hiFret && midi.ok && !byPitch.has(midi.value)) byPitch.set(midi.value, m);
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
      put({ type: "chord", ...(choice.root === undefined ? {} : { root: choice.root }), quality });
      index = place;
      const v = chordVoicings();
      // The strum cuts the lens that is heard: it is not heard any more.
      heardOut();
      sound(deps, inst, [cellsOf(v?.list[at(v.list.length)])], 0, true);
      return done();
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
      viewLo = null;
      return done();
    },
    setInversion(next) {
      if (choice.type !== "triads") return refused("not-triads", "Inversions are chosen for triads. Show triads first.");
      inversion = next;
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
    setIntervalFilter(text) {
      const r = parseIntervals(text);
      if (!r.ok || r.semitones.length === 0) {
        const error = r.ok ? "Write at least one interval, for example b3, 5, root." : `"${r.word.slice(0, 20)}" is not an interval. Write them like b3, 5, root.`;
        filter = { text, error };
        return refused("not-an-interval", error);
      }
      put({ type: "intervals", degrees: r.semitones.map((s) => INTERVALS[s] ?? "1") });
      filter = { text, error: null };
      return done();
    },
    saveLens(name) {
      const l = lens();
      if (l === null) return noLens();
      if (core.profile().savedLenses.length >= PROFILE_LIMITS.savedLenses) return refused("library-full", LENSES_FULL);
      const saved = { id: deps.newId(), name: typed(name ?? "", PROFILE_LIMITS.nameChars) || typed(title(), PROFILE_LIMITS.nameChars), lens: l };
      core.updateProfile((p) => ({ ...p, savedLenses: [...p.savedLenses, saved] }));
      core.showToast(`Saved ${saved.name}`);
      return done();
    },
    openSavedLens(id) {
      const saved = core.profile().savedLenses.find((s) => s.id === id);
      if (saved === undefined) return refused("not-found", "That saved view is no longer in the Library.");
      showLens(saved.lens);
      return OK;
    },
    async copyLink() {
      const l = lens();
      if (l === null) return noLens();
      const r = await copyLink(core, "explore", appState(l));
      message = r.ok ? null : r.message;
      view.refresh();
      return r;
    },
    openLink(code) {
      const l = lens() ?? { key: key, degreesRelativeTo: "key", labels: "degree", colorBy: "role", ghosts: false };
      const r = readLink(core, code, appState(l));
      if (!r.ok) return refused(r.reason, r.message);
      showLens(r.state.lens);
      message = r.note;
      view.refresh();
      return OK;
    },
    sendToPractice() {
      const r = exerciseLens();
      if (!r.ok) return refused(r.reason, r.message);
      sent.emit();
      deps.navigate("practice");
      return done();
    },
  };

  function exerciseLens(): ReturnType<Explorer["exerciseLens"]> {
    const l = lens();
    // The generator reads the scale or chord of a lens and not its hidden degrees, so a bare set of intervals would come out as a scale.
    if (l === null || choice.type === "intervals") return refuse("intervals", "Exercises run over a scale, chord or arpeggio. Choose one in Explore.");
    return { ok: true, lens: without(l, "overlay") };
  }

  const view = createView(build, commands);
  core.onChange(() => view.refresh());

  // What the last visit left on this screen, if it left anything that can be read.
  const left = kept.read();
  if (left !== null) {
    const plain = { key, degreesRelativeTo: "key" as const, labels: "degree" as const, colorBy: "role" as const, ghosts: false };
    const { state, warnings } = decodeState(left, appState(plain));
    if (left !== "" && warnings.every((w) => w.code === "invalid-field")) showLens(state.lens);
  }

  return { ...view, onSent: sent.subscribe, lens, exerciseLens, showLens, title, current: () => ({ choice, key }), silence: stopHearing };
}

// ---------------------------------------------------------------------------

/** The kind of lens a stored or shared one is. */
function choiceOf(l: Lens): LensChoice {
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

const setsOf = (inst: Instrument): StringSet[] => Array.from({ length: Math.max(0, inst.tuning.length - 2) }, (_, i) => [i + 1, i + 2, i + 3]);
const setLabel = (s: StringSet): string => `strings ${String(s[0])} to ${String(s[2])}`;

function membershipOf(markers: readonly MarkerVM[], overlaid: ReadonlyMap<string, OverlayMembership>): Record<string, OverlayMembership> {
  const out: Record<string, OverlayMembership> = {};
  for (const m of markers) {
    const side = overlaid.get(cellKey(m));
    if (side !== undefined) out[m.key] = side;
  }
  return out;
}
