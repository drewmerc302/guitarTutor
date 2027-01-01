/** The Licks page: one lick in any key, with the guitar or in turns with it, and a blues with a lick or the player in each of its parts. */

import type { Key, NoteName } from "@gt/contracts";
import { pc } from "@gt/theory";
import type { BandNote } from "../audio";
import { refuse, type Core } from "./core";
import { BEATS_TO_A_BAR } from "./jamBallad";
import { shuffleRound } from "./jamShuffle";
import { jamSong } from "./jamSong";
import { readJson, readNote } from "./keys";
import { FIRST_SOLO, LICK_BARS, LICK_BEATS, LICK_LEVELS, LICKS, homeFret, lickById, lickNotes, placesFor, type Lick } from "./lickBook";
import { clampRiff, createLoop, NEARLY, type LoopPiece } from "./loop";
import { INTERVALS, noteAtDegree, noteText, rootRow } from "./music";
import { fretsOf, guitarFor, inSwing, leadOf, riffNeck, riffTab, soundingAt, unswung, type RiffNote } from "./riff";
import { createMemo, createView, type View } from "./store";
import type { LicksRecipe, MadeItem } from "./storage/types";
import type { JamWho, LicksCommands, LicksFacade, LicksPage, LicksState, LickPlace, Outcome } from "./types";

/** The tempo a solo opens at. */
const SOLO_TEMPO = 84;
/** The chords of the blues, two bars to a part, and the round of the shuffle that is played under it. */
const BLUES = "twelve-bar-blues";
const FULL_BAND = 2;
/** How loud the click is under a lick, next to the guitar. */
const CLICK = 0.5;
/** The notes of the scale that the licks are made of, in half steps over the root. */
const SCALE = [0, 3, 5, 7, 10];
const BOX_REACH = 3;
const LEVEL_NAMES = { easy: "Easy", medium: "Medium", hard: "Hard" } as const;
const PLACE_NAMES: Readonly<Record<LickPlace, string>> = { 1: "Box 1", 3: "Box 3", 4: "Box 4" };
const LEVELS: LicksState["levels"] = LICK_LEVELS.map((value) => ({ value, label: LEVEL_NAMES[value] }));

/** What is kept of the page between two visits. */
interface Choice {
  page: LicksPage;
  tonic: NoteName;
  lick: string;
  place: LickPlace;
  after: LicksState["after"];
  names: LicksState["names"];
  /** The tempo of each lick that was given another than its own. */
  tempos: Readonly<Record<string, number>>;
  level: LicksState["level"];
  parts: readonly (string | null)[];
  part: number;
  soloTempo: number;
  band: boolean;
}

function readChoice(text: string | null): Choice {
  const read = readJson(text);
  const had = (typeof read === "object" && read !== null ? read : {}) as Partial<Record<keyof Choice, unknown>>;
  const lick = lickById(had.lick) ?? (LICKS[0] as Lick);
  const tempos = typeof had.tempos === "object" && had.tempos !== null ? Object.entries(had.tempos) : [];
  return {
    page: had.page === "solo" ? "solo" : "one",
    tonic: readNote(had.tonic) ?? { letter: "A", accidental: 0 },
    lick: lick.id,
    place: placesFor(lick).find((p) => p === had.place) ?? 1,
    after: had.after === "turns" ? "turns" : "along",
    names: had.names === "steps" ? "steps" : "notes",
    tempos: Object.fromEntries(tempos.filter((t): t is [string, number] => lickById(t[0]) !== undefined && Number.isFinite(t[1])).map(([id, bpm]) => [id, clampRiff(bpm)])),
    level: LICK_LEVELS.find((l) => l === had.level) ?? lick.level,
    parts: Array.isArray(had.parts) && had.parts.length === FIRST_SOLO.length ? had.parts.map((p) => lickById(p)?.id ?? null) : FIRST_SOLO,
    part: typeof had.part === "number" && Number.isInteger(had.part) && had.part >= 0 && had.part < FIRST_SOLO.length ? had.part : 0,
    soloTempo: typeof had.soloTempo === "number" && Number.isFinite(had.soloTempo) ? clampRiff(had.soloTempo) : SOLO_TEMPO,
    band: had.band !== false,
  };
}

export interface LicksDeps {
  quiet(): void;
  log(title: string, minutes: number, bpm: number): void;
  /** Puts something with the saved practice; the name of the one that is there already, or `null`. */
  add(item: MadeItem): string | null;
  savedAs(item: MadeItem): string | undefined;
  /** Opens the band in a minor key, or for a lick with the major third in a major one, with the lick for its guitar. */
  jam(lick: string, tonic: NoteName): void;
}

export type Licks = View<LicksState, LicksCommands> &
  LicksFacade & {
    /** Puts a saved lick or solo back on the page. */
    open(recipe: LicksRecipe): Outcome;
    /** What was saved may be another thing now. */
    refresh(): void;
  };

const clicks = (beats: number, level = CLICK): BandNote[] => Array.from({ length: beats }, (_, at) => ({ player: "click", at, accent: at % BEATS_TO_A_BAR === 0, level }));
const inOrder = (notes: readonly BandNote[]): BandNote[] => [...notes].sort((a, b) => a.at - b.at);

export function createLicks(core: Core, { quiet, log, add, savedAs, jam }: LicksDeps): Licks {
  const { deps } = core;
  const memo = createMemo();
  const kept = core.kept("licks");
  let choice = readChoice(kept.read());

  const keep = (next: Partial<Choice>): void => {
    choice = { ...choice, ...next };
    kept.write(JSON.stringify(choice));
  };
  const guitar = (): ReturnType<typeof guitarFor> => memo("guitar", [core.instrument()], () => guitarFor(core.instrument()));
  const solo = (): boolean => choice.page === "solo";
  const chosen = (): Lick => lickById(choice.lick) ?? (LICKS[0] as Lick);
  const tempo = (): number => (solo() ? choice.soloTempo : (choice.tempos[choice.lick] ?? chosen().bpm));
  const title = (): string => `${solo() ? "Solo" : chosen().name} in ${noteText(choice.tonic)}`;
  /** A blues is in a major key, and the licks over it are minor: that is what makes it one. */
  const blues = (): ReturnType<typeof jamSong> => memo("blues", [choice.tonic], () => jamSong("shuffle", { tonic: choice.tonic, mode: "ionian" }, BLUES));
  const notesOf = (lick: Lick, place: LickPlace): readonly RiffNote[] => memo(`lick ${lick.id}`, [guitar().guitar, choice.tonic, place], () => lickNotes(guitar().guitar, lick, choice.tonic, place));

  /** How long the piece is, how often it comes round for each of the player's turns, and what sounds. */
  function piece(): LoopPiece {
    const shared = { bpm: tempo(), title: title() };
    if (!solo()) {
      const lick = chosen();
      const notes = notesOf(lick, choice.place);
      const guitars = memo("one", [notes], () => inOrder([...clicks(LICK_BEATS), ...notes.map((n) => leadOf(n))]));
      const alone = memo("alone", [], () => clicks(LICK_BEATS));
      return { ...shared, beats: LICK_BEATS, notes: (n) => (choice.after === "turns" && n % 2 === 1 ? alone : guitars) };
    }
    const { parts, band } = choice;
    const all = memo("solo", [parts, band, blues(), guitar().guitar], () => {
      const { chords, key } = blues();
      const lead = parts.flatMap((id, i) => {
        const lick = lickById(id);
        return lick === undefined ? [] : inSwing(notesOf(lick, 1)).map((n) => leadOf({ ...n, at: n.at + i * LICK_BEATS }, { level: 0.9 }));
      });
      const under = band ? shuffleRound(chords.map((c) => c.symbol), key, FULL_BAND) : clicks(parts.length * LICK_BEATS);
      return inOrder([...under, ...lead]);
    });
    return { ...shared, beats: parts.length * LICK_BEATS, notes: () => all };
  }

  const loop = createLoop(core, { piece, quiet, log, changed: () => view.refresh() });
  const plays = (): boolean => loop.playing() === "yes";

  /** Where it is in the piece, in beats of this time through. */
  const within = (): { beat: number; n: number } => {
    const { beats } = piece();
    const beat = Math.max(0, loop.beat());
    const n = Math.floor(beat / beats + NEARLY);
    return { beat: Math.max(0, beat - n * beats), n };
  };
  /** The part of the solo that is shown: the one that sounds, or the one that was chosen. */
  const partNow = (): number => (plays() ? Math.min(choice.parts.length - 1, Math.floor((within().beat + NEARLY) / LICK_BEATS)) : choice.part);
  /** The lick that is shown, `null` where the player has the part. */
  const shownLick = (): Lick | null => (solo() ? (lickById(choice.parts[partNow()]) ?? null) : chosen());

  const recipe = (): LicksRecipe => {
    const { tuning, capo } = core.instrument();
    return { kind: "licks", tonic: choice.tonic, bpm: tempo(), parts: solo() ? [...choice.parts] : [choice.lick], place: solo() ? 1 : choice.place, tuning: [...tuning], capo };
  };
  const item = (id = ""): MadeItem => ({ kind: "exercise", id, title: title(), addedOn: core.today(), recipe: recipe() });

  const known = (id: string): Lick | undefined => lickById(id);
  const commands: LicksCommands = {
    start: async () => {
      // A solo begins with the part that was chosen, and a lick with its first note.
      if (loop.playing() === "no") loop.seek(solo() && choice.part > 0 ? choice.part * LICK_BEATS : 0);
      await loop.start();
    },
    pause() {
      if (solo() && plays()) keep({ part: partNow() });
      loop.pause();
    },
    setPage(page) {
      if (page === choice.page) return;
      loop.pause();
      loop.change(() => keep({ page }));
    },
    setLevel(level) {
      keep({ level });
      view.refresh();
    },
    setLick(id) {
      const lick = known(id);
      if (lick === undefined) return;
      if (solo()) {
        // The rest of the solo goes on as it is.
        keep({ parts: choice.parts.map((p, i) => (i === choice.part ? id : p)) });
        view.refresh();
      } else if (id !== choice.lick) loop.change(() => keep({ lick: id, place: placesFor(lick).includes(choice.place) ? choice.place : 1 }));
    },
    setKey(tonic) {
      if (pc(tonic) === pc(choice.tonic)) return;
      if (solo()) {
        keep({ tonic });
        view.refresh();
      } else loop.change(() => keep({ tonic }));
    },
    setPlace(place) {
      if (place !== choice.place && placesFor(chosen()).includes(place)) loop.change(() => keep({ place }));
    },
    setAfter(after) {
      if (after !== choice.after) loop.change(() => keep({ after }));
    },
    setNames(names) {
      keep({ names });
      view.refresh();
    },
    setTempo(bpm) {
      const next = clampRiff(bpm);
      if (!Number.isFinite(next) || next === tempo()) return;
      loop.setTempo(next, () => keep(solo() ? { soloTempo: next } : { tempos: { ...choice.tempos, [choice.lick]: next } }));
    },
    setBand(band) {
      if (band === choice.band) return;
      const at = within().beat;
      keep({ band });
      // What the band has already would go on under the click.
      if (plays() && loop.counts() === null) loop.seek(at);
      else view.refresh();
    },
    toPart(index) {
      if (!Number.isInteger(index) || index < 0 || index >= choice.parts.length) return;
      keep({ part: index });
      if (plays()) loop.seek(index * LICK_BEATS);
      else view.refresh();
    },
    leavePart() {
      keep({ parts: choice.parts.map((p, i) => (i === choice.part ? null : p)) });
      view.refresh();
    },
    jamWithIt() {
      const lick = shownLick();
      if (lick === null) return;
      loop.pause();
      jam(lick.id, choice.tonic);
    },
    save() {
      const there = add(item(deps.newId()));
      view.refresh();
      return there === null ? { ok: true } : refuse("there-already", `It is there already, as ${there}.`);
    },
  };

  /** A note as the neck names it. */
  const labelOf = (key: Key, midi: number): string => {
    const degree = INTERVALS[(((midi - pc(key.tonic)) % 12) + 12) % 12] ?? "1";
    return choice.names === "notes" ? noteText(noteAtDegree(key, degree)) : degree === "1" ? "R" : degree.replace("b", "\u266d");
  };

  function neckNow(): LicksState["neck"] {
    const { guitar: inst } = guitar();
    const lick = shownLick();
    const { handedness } = core.settings();
    const place = solo() ? 1 : choice.place;
    const notes = lick === null ? [] : notesOf(lick, place);
    return memo("neck", [inst, notes.length === 0 ? "none" : notes, choice.tonic, choice.names, handedness], () => {
      const key: Key = { tonic: choice.tonic, mode: "aeolian" };
      const root = pc(choice.tonic);
      const stepOf = (midi: number): number => (((midi - root) % 12) + 12) % 12;
      const home = homeFret(inst, choice.tonic);
      const played = notes.length === 0 ? { from: home, to: home + BOX_REACH } : fretsOf(notes);
      // The hand covers four frets, also where a lick uses fewer.
      const from = played.to - played.from >= BOX_REACH ? played.from : Math.max(0, Math.min(played.from, place === 1 ? home : played.to - BOX_REACH));
      const to = Math.max(played.to, from + BOX_REACH);
      return riffNeck(inst, notes, {
        handedness,
        from,
        to,
        markOf: ({ string, fret, midi }) => ({ string, fret, is: stepOf(midi) === 0 ? "root" : "note", label: labelOf(key, midi) }),
        scaleAt: (midi) => (SCALE.includes(stepOf(midi)) ? { label: labelOf(key, midi), root: stepOf(midi) === 0 } : undefined),
        words:
          notes.length === 0
            ? `Your own two bars. ${noteText(choice.tonic)} minor pentatonic is on frets ${String(from)} to ${String(to)}.`
            : `The lick: ${notes.map((n) => `string ${String(n.string)}, fret ${String(n.fret)}`).join("; ")}.`,
      });
    });
  }

  function build(): LicksState {
    const lick = shownLick();
    const neck = neckNow();
    const count = loop.counts();
    const { beat: inRound, n } = within();
    const on = partNow();
    /** Whose each part of the solo is, or each time through a lick. */
    const turns = solo() ? choice.parts.map((id): JamWho => (id === null ? "you" : "band")) : (["band", "you"] as const);
    const turn = solo() ? on : n % 2;
    const who = turns[turn] ?? "band";
    const same = [...turns.slice(turn), ...turns.slice(0, turn)].findIndex((w) => w !== who);
    const left = Math.max(1, same) * LICK_BEATS - (Math.floor(inRound + NEARLY) % LICK_BEATS);
    const takesTurns = plays() && count === null && same > 0 && (solo() || choice.after === "turns");
    const { chords } = blues();
    /** In a solo the cards are for the part that was chosen, also while another one sounds. */
    const picked = solo() ? choice.parts[choice.part] : choice.lick;
    const tab = lick === null ? null : memo("tab", [notesOf(lick, solo() ? 1 : choice.place)], () => riffTab(notesOf(lick, solo() ? 1 : choice.place), 6, LICK_BARS));
    return {
      playing: loop.playing(),
      problem: loop.problem(),
      page: choice.page,
      title: title(),
      tonic: choice.tonic,
      tonics: memo("tonics", [choice.tonic], () => rootRow(choice.tonic, true)),
      levels: LEVELS,
      level: choice.level,
      cards: memo("cards", [choice.level, picked], () => LICKS.filter((l) => l.level === choice.level).map(({ id, name, why, notes }) => ({ id, name, why, dots: notes.map(([at, , string, , ]) => ({ x: at / LICK_BEATS, string })), on: id === picked }))),
      lick: memo("shown", [lick], () => (lick === null ? null : { id: lick.id, name: lick.name, why: lick.why })),
      places: memo("places", [lick], () => (lick === null ? [] : placesFor(lick).map((value) => ({ value, label: PLACE_NAMES[value] })))),
      place: choice.place,
      after: choice.after,
      names: choice.names,
      tempo: tempo(),
      count,
      turn: memo("turn", [takesTurns, who, left], () => (takesTurns ? { who, beats: left } : null)),
      parts: memo("parts", [choice.parts, choice.part, plays() ? on : -1, chords], () =>
        choice.parts.map((id, i) => {
          const names = chords.slice(i * LICK_BARS, (i + 1) * LICK_BARS).map((c) => c.name);
          return { bars: `${String(i * LICK_BARS + 1)}-${String((i + 1) * LICK_BARS)}`, chords: [...new Set(names)].join(" "), lick: lickById(id)?.name ?? null, chosen: i === choice.part, now: plays() && i === on };
        }),
      ),
      band: choice.band,
      heading: `${lick === null ? `Yours: ${noteText(choice.tonic)} minor pentatonic` : lick.name}, frets ${String(neck.from)} to ${String(neck.to)}`,
      neck,
      tab,
      otherGuitar: !guitar().own,
      saved: savedAs(item()) !== undefined,
    };
  }

  const view = createView(build, commands);
  core.onChange(view.refresh);

  return {
    ...view,
    now() {
      const lick = shownLick();
      if (lick === null) return { x: 0, now: [], next: [] };
      const notes = notesOf(lick, solo() ? 1 : choice.place);
      const { places } = neckNow();
      if (!plays() || loop.counts() !== null) return { x: 0, now: [], next: soundingAt(notes, places, -1, false).next };
      const heard = within().beat % LICK_BEATS;
      // The tab of a shuffle is written straight.
      const beat = solo() ? unswung(heard, notes) : heard;
      return { x: beat / LICK_BEATS, ...soundingAt(notes, places, beat, !solo()) };
    },
    open(from) {
      const licks = from.parts.map((id) => (id === null ? null : lickById(id)?.id));
      if (licks.some((id) => id === undefined)) return refuse("no-such-lick", "A lick in this is no longer in the app.");
      const parts = licks as (string | null)[];
      const [first] = parts;
      const bpm = clampRiff(from.bpm);
      loop.pause();
      if (parts.length === 1 && typeof first === "string") {
        const lick = lickById(first) as Lick;
        loop.change(() => keep({ page: "one", tonic: from.tonic, lick: first, level: lick.level, place: placesFor(lick).includes(from.place) ? from.place : 1, tempos: { ...choice.tempos, [first]: bpm } }));
      } else if (parts.length === FIRST_SOLO.length) loop.change(() => keep({ page: "solo", tonic: from.tonic, parts, part: 0, soloTempo: bpm }));
      else return refuse("no-such-solo", "This solo cannot be read.");
      return { ok: true };
    },
  };
}
