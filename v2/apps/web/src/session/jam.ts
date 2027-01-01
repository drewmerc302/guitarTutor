/**
 * The band to play over: its style, the key, the chords and the tempo, where it is in them, and what the neck shows
 * meanwhile. It plans what sounds a little ahead on the clock of the audio, and says where it is by what is heard.
 */

import type { ChordSymbol, Instrument, Key, NoteName, PitchClass } from "@gt/contracts";
import { neckVM } from "@gt/viewmodels";
import { MAX_LATE_SECONDS, visualAudioTime, type Band, type BandNote } from "../audio";
import { HIDDEN_LOOKAHEAD_SECONDS, LOOKAHEAD_SECONDS, SCHEDULER_TICK_MS, START_LEAD_SECONDS } from "../transport";
import type { Core } from "./core";
import type { MakeBand } from "./deps";
import { BALLAD, BALLAD_AGAIN, BEATS_TO_A_BAR, balladRound } from "./jamBallad";
import { FUNK, FUNK_AGAIN, funkRound } from "./jamFunk";
import { ROCK, ROCK_AGAIN, rockRound } from "./jamRock";
import { SHUFFLE, SHUFFLE_AGAIN, shuffleRound } from "./jamShuffle";
import { soloOf, TRADES, type SoloNote } from "./jamSolo";
import { JAM_FRETS, isMinorKey, jamBoxes, jamBoxNear, jamBridge, jamPicture, jamProgressions, jamSong, type JamBox, type JamChord, type JamSong } from "./jamSong";
import { FIRST_KEY, readJson, readKey } from "./keys";
import { LICK_BEATS, lickById, lickNotes, placesFor, type Lick } from "./lickBook";
import { noteText, rootRow, usualRoot } from "./music";
import { fretsOf, guitarFor, inSwing, leadOf, type RiffNote } from "./riff";
import { createMemo, createView, type View } from "./store";
import type { JamCommands, JamFacade, JamNeckState, JamPart, JamSpot, JamState, JamStyle, JamWho } from "./types";
import { pc } from "@gt/theory";

/** The tempos the band can play at. */
export const SLOWEST_JAM = 40;
export const FASTEST_JAM = 200;
interface Style {
  name: string;
  /** The tempo it opens on. */
  tempo: number;
  form: JamState["form"];
  /** The round it goes on from after the last one. */
  again: number;
  /** What the band plays in a round. */
  round(chords: readonly ChordSymbol[], key: Key, round: number): readonly BandNote[];
}
const STYLES: Readonly<Record<JamStyle, Style>> = {
  ballad: { name: "Ballad", tempo: 73, form: BALLAD, again: BALLAD_AGAIN, round: balladRound },
  rock: { name: "Pop rock", tempo: 112, form: ROCK, again: ROCK_AGAIN, round: rockRound },
  shuffle: { name: "Blues shuffle", tempo: 92, form: SHUFFLE, again: SHUFFLE_AGAIN, round: shuffleRound },
  funk: { name: "Funk", tempo: 98, form: FUNK, again: FUNK_AGAIN, round: funkRound },
};
const STYLE_IDS: readonly JamStyle[] = ["ballad", "rock", "shuffle", "funk"];
const STYLE_ROW = STYLE_IDS.map((value) => ({ value, label: STYLES[value].name }));
/** Beats a position may be short of a beat and still be on it: sums of seconds are never exact. */
const NEARLY = 1e-6;
const NO_SOUND = "The band's sounds could not be loaded. Check the connection and press Start again.";

/** More bars than one chord ever has in a row, from a round into the next one. */
const MOST_BARS = 24;
/** Said in the last two bars before a round with another scale. */
const SOON_BEATS = 8;
/** How loud the guitar plays its solo, and the first note of a bar of it. */
const SOLO_LEVELS = [0.82, 0.95] as const;
/** The lowest note it is heard at: the open fifth string. */
const SOLO_LOWEST = 45;

const NO_SOLO: readonly SoloNote[] = [];
const NO_SOLOS: readonly (readonly SoloNote[])[] = [];

const PARTS: readonly JamPart[] = ["drums", "bass", "keys", "guitars"];

/** What is kept of the page between two visits. */
interface Choice {
  style: JamStyle;
  key: Key;
  progression: string;
  solos: boolean;
  /** The lick of the band's guitar; `null` for solos of its own. */
  lick: string | null;
  tempo: number;
  parts: Readonly<Record<JamPart, boolean>>;
  show: JamState["show"];
  land: JamState["land"];
  names: JamState["names"];
  box: number;
  boxMoves: boolean;
}

const clampTempo = (bpm: number): number => Math.min(FASTEST_JAM, Math.max(SLOWEST_JAM, Math.round(bpm)));
const keyOf = (tonic: NoteName, minor: boolean): Key => ({ tonic, mode: minor ? "aeolian" : "ionian" });

/** A kept choice, whatever the text is: what makes no sense is as on a first visit. */
function readChoice(text: string | null): Choice {
  const read = readJson(text);
  const had = (typeof read === "object" && read !== null ? read : {}) as Partial<Record<keyof Choice, unknown>>;
  const one = <T extends string>(value: unknown, of: readonly T[]): T => of.find((x) => x === value) ?? (of[0] as T);
  const key = readKey(had.key) ?? FIRST_KEY;
  const parts = (typeof had.parts === "object" && had.parts !== null ? had.parts : {}) as Partial<Record<JamPart, unknown>>;
  const minor = isMinorKey(key);
  const style = one(had.style, STYLE_IDS);
  return {
    style,
    key: keyOf(key.tonic, minor),
    progression: one(had.progression, jamProgressions(style, minor).map((p) => p.value)),
    solos: had.solos === true,
    lick: lickById(had.lick)?.id ?? null,
    tempo: typeof had.tempo === "number" && Number.isFinite(had.tempo) ? clampTempo(had.tempo) : STYLES[style].tempo,
    parts: { drums: parts.drums !== false, bass: parts.bass !== false, keys: parts.keys !== false, guitars: parts.guitars !== false },
    show: one(had.show, ["scale", "triads"]),
    land: one(had.land, ["root", "third", "closest"]),
    names: one(had.names, ["notes", "steps"]),
    box: typeof had.box === "number" && Number.isInteger(had.box) && had.box >= 1 && had.box <= 5 ? had.box : 1,
    boxMoves: had.boxMoves === true,
  };
}

/** A round of what is played, from the top. */
interface Round {
  name: string;
  full: number;
  /** The round of the style that the band plays. */
  as: number;
  /** Its chords and its scale. */
  song: JamSong;
  /** The beat it starts at and how many it has. */
  start: number;
  beats: number;
  /** Whose turn it is, in parts of the same length; empty where solos are not traded. */
  turns: readonly JamWho[];
  /** How many turns the guitar of the band had before this round. */
  solosBefore: number;
}

/** A note of the lick the guitar of the band plays in place of a solo. */
type LickNote = RiffNote & { slid: false; lands: boolean; lick: true };

/** The band while it plays. All beats are counted from the top, on and on. */
interface Run {
  band: Band;
  /** The audio's time of beat `from`. */
  origin: number;
  from: number;
  /** The beat it was started at: nothing is before that. */
  first: number;
  /** Up to here the notes are with the band. */
  cursor: number;
  timer: unknown;
  unhide: (() => void) | undefined;
  /** When it began to count, for the history. */
  since: number;
}

export type Jam = View<JamState, JamCommands> &
  JamFacade & {
    /** Trades a blues in a key, with a lick for the guitar of the band. */
    withLick(id: string, tonic: NoteName): void;
  };

export interface JamDeps {
  /** Stops whatever else sounds. */
  quiet(): void;
  /** Counts minutes into the history. */
  log(title: string, minutes: number, bpm: number): void;
}

export function createJam(core: Core, { quiet, log }: JamDeps): Jam {
  const { deps } = core;
  const memo = createMemo();
  const kept = core.kept("jam");
  let choice = readChoice(kept.read());
  /** Where it stands while it does not play, in beats from the top. */
  let stands = 0;
  let run: Run | undefined;
  let make: MakeBand | undefined;
  /** Counts the presses on Start and Pause: what was being loaded for one before the last is let go. */
  let visit = 0;
  let loading = false;
  let problem: string | null = null;
  /** The round the boxes began to move at. */
  let movesFrom = 0;
  /** The box that was chosen in a bridge, for as long as it is not chosen anew elsewhere. */
  let inBridge: number | undefined;
  /** Seconds that sounded and are not in the history yet. */
  let heard = 0;
  /** What the state was last made for: a new beat is a new state. */
  let shown = -1;

  const runtime = (): ReturnType<typeof deps.audio>["runtime"] => deps.audio().runtime;
  const song = (): ReturnType<typeof jamSong> => memo("song", [choice.style, choice.key, choice.progression], () => jamSong(choice.style, choice.key, choice.progression));
  const bridge = (): JamSong => memo("bridge", [choice.style, choice.key], () => jamBridge(choice.style, choice.key));
  /** All the rounds, each with its place. */
  const rounds = (): readonly Round[] =>
    memo("rounds", [choice.style, choice.solos, song(), bridge()], () => {
      const { form } = STYLES[choice.style];
      const list = choice.solos ? TRADES[choice.style] : form.map(({ name }, as) => ({ name, as, turns: [] as readonly JamWho[] }));
      let start = 0;
      let solosBefore = 0;
      return list.map(({ name, as, turns }): Round => {
        const own = form[as]?.name === "Bridge" ? bridge() : song();
        const round = { name, full: form[as]?.full ?? 0, as, song: own, start, beats: own.chords.length * BEATS_TO_A_BAR, turns, solosBefore };
        start += round.beats;
        solosBefore += turns.filter((who) => who === "band").length;
        return round;
      });
    });
  /** The round it goes on from after the last one. */
  const again = (): number => (choice.solos ? 0 : STYLES[choice.style].again);
  /** The round that sounds as the n-th: after the last one it goes on from an earlier one, a ballad without its intro. */
  const roundOf = (n: number): number => {
    const { length } = rounds();
    return n < length ? n : again() + ((n - length) % (length - again()));
  };
  const roundAt = (n: number): Round => rounds()[roundOf(n)] as Round;
  const endOfAll = (): number => rounds().reduce((sum, r) => sum + r.beats, 0);
  /** The beat the n-th round starts at, counted on and on. */
  const startOf = (n: number): number => {
    const all = rounds();
    if (n < all.length) return (all[n] as Round).start;
    const loops = Math.floor((n - all.length) / (all.length - again()));
    const from = (all[again()] as Round).start;
    return endOfAll() + loops * (endOfAll() - from) + roundAt(n).start - from;
  };
  /** The round a beat is in: the how manieth. */
  const passedAt = (beat: number): number => {
    const all = rounds();
    const at = beat + NEARLY;
    const end = endOfAll();
    const from = (all[again()] as Round).start;
    const loops = at < end ? 0 : Math.floor((at - end) / (end - from)) + 1;
    const inFirst = at - loops * (end - from);
    const round = all.filter((r) => r.start <= inFirst).length - 1;
    return Math.max(0, round) + loops * (all.length - again());
  };
  const title = (): string => `${STYLES[choice.style].name} in ${noteText(choice.key.tonic)} ${isMinorKey(choice.key) ? "minor" : "major"}`;

  /** The beat that is heard now. */
  function beatNow(): number {
    if (run === undefined) return stands;
    const { clock } = runtime();
    const t = visualAudioTime(clock.now(), clock.outputLatency(), core.settings().latencyMs);
    return Math.max(run.first, run.from + ((t - run.origin) * choice.tempo) / 60);
  }

  /** The boxes of a song on an instrument, and the one the hand is in during the n-th round. In a bridge it is the nearest to the one of the song, so that the hand stays. */
  const boxesOf = (inst: Instrument, of: JamSong): readonly JamBox[] => memo(of === song() ? "boxes" : "boxes of the bridge", [inst, of], () => jamBoxes(inst, of));
  function handAt(inst: Instrument, n: number): { number: number; box: JamBox } | undefined {
    const own = roundAt(n).song;
    const home = boxesOf(inst, song());
    const number = choice.boxMoves && home.length > 0 ? ((choice.box - 1 + Math.max(0, n - movesFrom)) % home.length) + 1 : Math.min(choice.box, home.length);
    const box = home[number - 1];
    // The blues keeps its scale in the bridge, and the box with it.
    if (own.scale.name === song().scale.name) return box === undefined ? undefined : { number, box };
    const boxes = boxesOf(inst, own);
    const chosen = inBridge === undefined ? undefined : boxes[inBridge - 1];
    if (inBridge !== undefined && chosen !== undefined) return { number: inBridge, box: chosen };
    return box === undefined ? undefined : memo("hand in the bridge", [inst, boxes, box], () => jamBoxNear(inst, boxes, box));
  }

  /** The lick of the band's guitar, where the strings have its shapes. */
  function lickNow(): Lick | undefined {
    const inst = core.instrument();
    return choice.solos && inst.capo === 0 && guitarFor(inst).own ? lickById(choice.lick) : undefined;
  }

  /** That lick over and over in a turn, in the place that is nearest to the hand. */
  function lickIn(lick: Lick, inst: Instrument, { key, scale }: JamSong, box: JamBox, beats: number): LickNote[] {
    // The licks are minor: in a major scale they start from the minor key with the same notes.
    const root = scale.id === "minor-pentatonic" ? key.tonic : usualRoot(((pc(key.tonic) + 9) % 12) as PitchClass, true).note;
    const middle = (x: { from: number; to: number }): number => (x.from + x.to) / 2;
    const near = placesFor(lick)
      .map((place) => lickNotes(inst, lick, root, place))
      .sort((a, b) => Math.abs(middle(fretsOf(a)) - middle(box)) - Math.abs(middle(fretsOf(b)) - middle(box)))[0];
    const notes = choice.style === "shuffle" ? inSwing(near ?? []) : (near ?? []);
    return Array.from({ length: Math.floor(beats / LICK_BEATS) }, (_, i) => notes.map((note) => ({ ...note, at: note.at + i * LICK_BEATS, slid: false as const, lands: note.at === 0, lick: true as const }))).flat();
  }

  /** What the guitar of the band plays in each of its turns of the n-th round, in beats of the round. */
  function solosOf(n: number): readonly (readonly (SoloNote | LickNote)[])[] {
    const round = roundAt(n);
    if (!round.turns.includes("band")) return NO_SOLOS;
    const inst = core.instrument();
    const hand = handAt(inst, n);
    if (hand === undefined) return NO_SOLOS;
    const { box } = hand;
    const lick = lickNow();
    return memo(`solo ${String(roundOf(n))}`, [round, inst, box.from, box.to, choice.land, lick], () => {
      const bars = round.song.chords.length / round.turns.length;
      let phrase = round.solosBefore;
      return round.turns.map((who, i) => {
        const chords = round.song.chords.slice(i * bars, (i + 1) * bars);
        if (who === "band" && lick !== undefined) return lickIn(lick, inst, round.song, box, bars * BEATS_TO_A_BAR).map((s) => ({ ...s, at: s.at + i * bars * BEATS_TO_A_BAR }));
        return who === "you" ? [] : soloOf(choice.style, phrase++, inst, box, chords, choice.land).map((s) => ({ ...s, at: s.at + i * bars * BEATS_TO_A_BAR }));
      });
    });
  }

  /** What the band plays in the n-th round. */
  function notesOf(n: number): readonly BandNote[] {
    const round = roundAt(n);
    const solos = solosOf(n);
    return memo(`round ${String(roundOf(n))}`, [round, solos], () => {
      const { chords, key } = round.song;
      const band = STYLES[choice.style].round(chords.map((c) => c.symbol), key, round.as);
      if (solos.length === 0) return band;
      const all = solos.flat();
      // On the strings of a bass it is played where they are, and heard as high as a guitar.
      const up = 12 * Math.max(0, Math.ceil((SOLO_LOWEST - Math.min(...all.map((s) => s.midi))) / 12));
      const lead = all.map((s): BandNote =>
        "lick" in s ? leadOf(s, { level: SOLO_LEVELS[1] }) : { player: "lead", at: s.at, midi: s.midi + up, beats: s.beats, slid: s.slid, level: SOLO_LEVELS[s.lands ? 1 : 0] },
      );
      return [...band, ...lead].sort((a, b) => a.at - b.at);
    });
  }

  /** Hands the band the notes up to a little ahead of the clock. What a late tick has missed is left out. */
  function plan(): void {
    if (run === undefined) return;
    const { clock, isHidden } = runtime();
    const beat = 60 / choice.tempo;
    const passed = clock.now() - run.origin;
    const from = Math.max(run.cursor, run.from + (passed - MAX_LATE_SECONDS) / beat);
    const to = run.from + (passed + (isHidden() ? HIDDEN_LOOKAHEAD_SECONDS : LOOKAHEAD_SECONDS)) / beat;
    if (to <= from) return;
    for (let n = passedAt(from); startOf(n) < to; n++) {
      const start = startOf(n);
      const notes = notesOf(n).filter(({ at }) => start + at >= from - NEARLY && start + at < to - NEARLY);
      if (notes.length > 0) run.band.play(notes, run.origin + (start - run.from) * beat);
    }
    run.cursor = to;
  }

  function tick(): void {
    plan();
    count();
    const beat = Math.floor(beatNow() + NEARLY);
    if (beat !== shown) view.refresh();
  }

  /** What sounded goes into the history by whole minutes; the rest waits. */
  function count(): void {
    if (run === undefined) return;
    const now = deps.clock.perfNow() / 1000;
    heard += now - run.since;
    run.since = now;
    const minutes = Math.floor(heard / 60);
    if (minutes === 0) return;
    heard -= minutes * 60;
    log(title(), minutes, choice.tempo);
  }

  function begin(band: MakeBand): void {
    const { clock, setInterval, onVisibilityChange, isHidden } = runtime();
    run = {
      band: band({ bpm: choice.tempo, parts: choice.parts }),
      origin: clock.now() + START_LEAD_SECONDS,
      from: stands,
      first: stands,
      cursor: stands,
      timer: undefined,
      unhide: undefined,
      since: deps.clock.perfNow() / 1000,
    };
    run.timer = setInterval(tick, SCHEDULER_TICK_MS);
    // The timer of a hidden page is slow: as much as it needs until then is planned at once.
    run.unhide = onVisibilityChange?.(() => {
      if (isHidden()) plan();
    });
    plan();
  }

  /** Stops the band where it is. */
  function halt(): void {
    if (run === undefined) return;
    count();
    stands = wrapped(beatNow());
    const { band, timer, unhide } = run;
    runtime().clearInterval(timer);
    unhide?.();
    band.end();
    run = undefined;
  }

  /** The same place in the first time through: that is how the rounds are numbered. */
  function wrapped(beat: number): number {
    const n = passedAt(beat);
    return Math.max(0, startOf(roundOf(n)) + beat - startOf(n));
  }

  /** Changes what is played or where; a band that plays goes on from there. */
  function over(change: () => void): void {
    const band = run === undefined ? undefined : make;
    halt();
    change();
    if (band !== undefined) begin(band);
    view.refresh();
  }

  function keep(next: Partial<Choice>): void {
    choice = { ...choice, ...next };
    kept.write(JSON.stringify(choice));
  }

  /** The same for new chords: on from the same bar of the same round, as far as there is one. */
  function resing(next: Partial<Choice>): void {
    over(() => {
      const round = passedAt(stands);
      const bar = Math.floor((stands - startOf(round)) / BEATS_TO_A_BAR + NEARLY);
      keep(next);
      stands = startOf(round) + Math.min(bar, roundAt(round).song.chords.length - 1) * BEATS_TO_A_BAR;
    });
  }

  function stop(): void {
    visit++;
    loading = false;
    const played = run !== undefined;
    halt();
    if (played) deps.keepAwake(false);
    view.refresh();
  }

  const commands: JamCommands = {
    async start() {
      if (run !== undefined || loading) return;
      quiet();
      const asked = ++visit;
      problem = null;
      // Inside the press: the browser wakes the sound for nothing else.
      void deps.audio().resume()?.catch(() => undefined);
      if (make === undefined) {
        loading = true;
        view.refresh();
        try {
          if (deps.band === undefined) throw new Error("no band");
          make = await deps.band();
        } catch (error) {
          console.warn("jam: the band could not be loaded", error);
          if (asked === visit) [loading, problem] = [false, NO_SOUND];
          view.refresh();
          return;
        }
        if (asked !== visit) return;
        loading = false;
      }
      begin(make);
      deps.keepAwake(true);
      view.refresh();
    },
    pause: stop,
    backToStart() {
      movesFrom = 0;
      over(() => void (stands = 0));
    },
    setStyle(style) {
      if (style === choice.style || !STYLE_IDS.includes(style)) return;
      movesFrom = 0;
      over(() => {
        stands = 0;
        keep({ style, tempo: STYLES[style].tempo, progression: jamProgressions(style, isMinorKey(choice.key))[0]?.value ?? "" });
      });
    },
    setSolos(on) {
      if (on === choice.solos) return;
      movesFrom = 0;
      over(() => {
        stands = 0;
        keep({ solos: on });
      });
    },
    dropLick() {
      over(() => keep({ lick: null }));
    },
    setKey(tonic, minor) {
      const was = isMinorKey(choice.key);
      // From minor to major the key stays on its note, by the name it has there.
      const key = keyOf(was === minor ? tonic : usualRoot(pc(tonic), minor).note, minor);
      resing({ key, ...(was === minor ? {} : { progression: jamProgressions(choice.style, minor)[0]?.value ?? "" }) });
    },
    setProgression(id) {
      if (jamProgressions(choice.style, isMinorKey(choice.key)).some((p) => p.value === id)) resing({ progression: id });
    },
    setTempo(bpm) {
      const tempo = clampTempo(bpm);
      if (!Number.isFinite(tempo) || tempo === choice.tempo) return;
      if (run !== undefined) {
        // What the band has already is played as it was: the new tempo begins right after it.
        run.origin += ((run.cursor - run.from) * 60) / choice.tempo;
        run.from = run.cursor;
        run.first = Math.min(run.cursor, Math.max(run.first, beatNow()));
        run.band.setTempo(tempo);
      }
      keep({ tempo });
      view.refresh();
    },
    setPart(part, on) {
      keep({ parts: { ...choice.parts, [part]: on } });
      run?.band.setPart(part, on);
      view.refresh();
    },
    toChord(index) {
      if (!Number.isInteger(index) || index < 0 || index >= roundAt(passedAt(beatNow())).song.chords.length) return;
      over(() => void (stands = startOf(passedAt(stands)) + index * BEATS_TO_A_BAR));
    },
    toRound(index) {
      if (!Number.isInteger(index) || index < 0 || index >= rounds().length) return;
      over(() => void (stands = startOf(index)));
    },
    setShow(show) {
      keep({ show });
      view.refresh();
    },
    setLand(land) {
      keep({ land });
      view.refresh();
    },
    setNames(names) {
      keep({ names });
      view.refresh();
    },
    setBox(box) {
      if (!Number.isInteger(box) || box < 1 || box > 5) return;
      const inst = core.instrument();
      const own = roundAt(passedAt(beatNow())).song;
      if (own.scale.name === song().scale.name) {
        inBridge = undefined;
        keep({ box, boxMoves: false });
      } else {
        // Chosen in a bridge: back in the song the hand stays there too.
        const chosen = boxesOf(inst, own)[box - 1];
        if (chosen === undefined) return;
        inBridge = box;
        keep({ box: jamBoxNear(inst, boxesOf(inst, song()), chosen)?.number ?? choice.box, boxMoves: false });
      }
      view.refresh();
    },
    setBoxMoves(on) {
      // It moves on from the box that is shown, and stops at it.
      const passed = passedAt(beatNow());
      const count = boxesOf(core.instrument(), song()).length;
      const box = choice.boxMoves && count > 0 ? ((choice.box - 1 + Math.max(0, passed - movesFrom)) % count) + 1 : choice.box;
      inBridge = undefined;
      keep({ box, boxMoves: on });
      movesFrom = passed;
      view.refresh();
    },
  };

  /** The places of a turn of the guitar, each once. */
  const placesOf = (notes: readonly SoloNote[]): readonly JamSpot[] =>
    memo("places", [notes], () => notes.filter((n, i) => notes.findIndex((m) => m.string === n.string && m.fret === n.fret) === i).map(({ string, fret }) => ({ string, fret })));

  /** What the neck shows over a chord, and the words for it. */
  function neckOf(inst: Instrument, now: JamSong, area: JamBox | undefined, at: number, next: JamChord | null, solo: readonly JamSpot[]): JamNeckState | null {
    const { handedness } = core.settings();
    const { show, land, names } = choice;
    return memo("neck", [inst, handedness, now, show, land, names, area, at, next, solo], () => {
      const chord = now.chords[at];
      if (area === undefined || chord === undefined) return null;
      const picture = jamPicture(inst, now, area, chord, next, { show, land, names });
      const places = picture.goals.map((g) => `string ${String(g.string)}, fret ${String(g.fret)}`).join("; ");
      return {
        neck: memo("whole neck", [inst, handedness], () => neckVM({ instrument: inst, viewport: { loFret: 0, hiFret: Math.min(JAM_FRETS, inst.frets) }, orientation: "horizontal", handedness })),
        from: area.from,
        to: area.to,
        ...picture,
        solo,
        words: `${chord.name}: ${chord.tones.map((t) => t.name).join(", ")}.${next === null || places === "" ? "" : ` Land on ${next.name} at ${places}.`}`,
      };
    });
  }

  function build(): JamState {
    const beat = beatNow();
    shown = Math.floor(beat + NEARLY);
    const passed = passedAt(shown);
    const round = roundAt(passed);
    const now = round.song;
    const { tonic } = choice.key;
    const minor = isMinorKey(choice.key);
    const inRound = shown - startOf(passed);
    const chord = Math.floor(inRound / BEATS_TO_A_BAR);
    const inBar = inRound % BEATS_TO_A_BAR;
    const sings = now.chords[chord];
    // Two bars of a chord are one change, also from one round to the next.
    let [goal, bars, ahead] = [chord + 1, 1, passed];
    for (; bars < MOST_BARS; goal++, bars++) {
      if (goal === roundAt(ahead).song.chords.length) [goal, ahead] = [0, ahead + 1];
      if (roundAt(ahead).song.chords[goal]?.name !== sings?.name) break;
    }
    const then = roundAt(ahead).song;
    const coming = then.chords[goal] ?? null;
    const after = roundAt(passed + 1).song.scale.name;
    const inst = core.instrument();
    const boxes = boxesOf(inst, now).length;
    const hand = boxes === 0 ? undefined : handAt(inst, passed);
    const box = hand?.number ?? 0;
    const { turns } = round;
    const turnBeats = round.beats / Math.max(1, turns.length);
    const inTurns = Math.floor(inRound / turnBeats);
    const who = turns[inTurns];
    const solo = hand === undefined ? NO_SOLO : (solosOf(passed)[inTurns] ?? NO_SOLO);
    const neck = neckOf(inst, now, hand?.box, chord, bars === 1 ? coming : null, placesOf(solo));
    const label = `${noteText(tonic)} ${minor ? "minor" : "major"}`;
    return {
      playing: run !== undefined ? "yes" : loading ? "loading" : "no",
      problem,
      style: choice.style,
      styles: STYLE_ROW,
      title: title(),
      tonic,
      minor,
      tonics: memo("tonics", [tonic, minor], () => rootRow(tonic, minor)),
      keyLabel: label,
      progressions: memo("progressions", [choice.style, minor], () => jamProgressions(choice.style, minor)),
      progression: choice.progression,
      solos: choice.solos,
      lick: lickNow()?.name ?? null,
      turn: memo("turn", [who, inRound], () => (who === undefined ? null : { who, beats: turnBeats - (inRound % turnBeats) })),
      tempo: choice.tempo,
      parts: choice.parts,
      chords: memo("chords", [now], () => now.chords.map(({ name, numeral, tones }) => ({ name, numeral, notes: tones.map((t) => t.name).join(" ") }))),
      form: memo("form", [rounds()], () => rounds().map(({ name, full }) => ({ name, full }))),
      at: memo("at", [roundOf(passed), chord, inBar], () => ({ round: roundOf(passed), chord, beat: inBar })),
      next: memo("next", [then === now ? goal : null, coming, bars, inBar], () => ({ chord: then === now ? goal : null, name: coming?.name ?? "", beats: bars * BEATS_TO_A_BAR - inBar })),
      soon: after !== now.scale.name && round.beats - inRound <= SOON_BEATS ? after : null,
      show: choice.show,
      land: choice.land,
      names: choice.names,
      box,
      boxes,
      boxMoves: choice.boxMoves,
      heading:
        choice.show === "triads" && sings !== undefined
          ? `${sings.name}: ${sings.tones.slice(0, 3).map((t) => t.name).join(" ")}, strings 1 to 3`
          : neck === null
            ? now.scale.name
            : `${now.scale.name}, box ${String(box)}, frets ${String(neck.from)} to ${String(neck.to)}`,
      neck,
    };
  }

  const view = createView(build, commands);
  core.onChange(view.refresh);

  return {
    ...view,
    withLick(lick, tonic) {
      movesFrom = 0;
      inBridge = undefined;
      over(() => {
        stands = 0;
        keep({ style: "shuffle", solos: true, lick, key: keyOf(tonic, false), progression: jamProgressions("shuffle", false)[0]?.value ?? "", ...(choice.style === "shuffle" ? {} : { tempo: STYLES.shuffle.tempo }) });
      });
    },
    now() {
      const { next, neck, turn, at } = view.getState();
      const beat = beatNow();
      // The state is a beat old at most: what is left is counted from the beat it was made for.
      const since = Math.max(0, beat - shown);
      const passed = passedAt(beat);
      const inRound = Math.max(0, beat - startOf(passed));
      const places = neck?.solo ?? [];
      const plays = run === undefined || turn?.who !== "band" || at.round !== roundOf(passed) ? undefined : solosOf(passed).flat().find((s) => inRound >= s.at && inRound < s.at + s.beats);
      const solo = plays === undefined ? -1 : places.findIndex((p) => p.string === plays.string && p.fret === plays.fret);
      return { round: inRound, left: Math.max(0, next.beats - since), solo: solo < 0 ? null : solo };
    },
  };
}

export const JAM_PARTS = PARTS;
