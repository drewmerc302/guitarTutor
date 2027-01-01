import type { ChordDiagramVM } from "@gt/contracts";
import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { Choice, useLists } from "../../design";
import { ChordDiagram } from "../../parts";
import { useCommands, usePractice, usePracticeBeat, useShell, type PracticeState } from "../../session";
import { useSay } from "./Status";

export type StrumProgression = NonNullable<PracticeState["strumming"]["progression"]>;
type StrumChordState = StrumProgression["chords"][number];

/** The chord that sounds: the one thing of a progression that moves with the clicks. `null` when the preview is quiet. */
const useSoundingChord = (): number | null => usePracticeBeat((b) => b.strumChord);

/** Where the chords are with a shape pinned: none of the parts of the neck, but near that shape. */
const NEAR = "near";

/** How and where the chords of a progression or a song are played, and why it cannot be played. What the chords are is in the middle of the page. */
export function ProgressionLane({ progression }: { readonly progression: StrumProgression }): ReactNode {
  const { practice } = useCommands();
  const { shapes, pinned } = progression;
  const lists = useLists();
  return (
    <div className="practice-prog" data-part="progression">
      <Choice
        legend="Play it as"
        chips
        options={[
          { value: "full", label: "Full chords" },
          { value: "triads", label: "Triads" },
        ]}
        value={shapes.as}
        onChange={(as) => practice.setProgressionShapes({ as })}
      />
      {shapes.as === "full" ? null : (
        <Choice
          legend="Strings"
          chips
          options={shapes.stringSets.map((s, i) => ({ value: i, label: s.label }))}
          value={shapes.stringSets.findIndex((s) => String(s.value) === String(shapes.strings))}
          onChange={(i) => {
            const strings = shapes.stringSets[i]?.value;
            if (strings !== undefined) practice.setProgressionShapes({ strings });
          }}
        />
      )}
      <Choice<(typeof shapes.areas)[number]["value"] | typeof NEAR>
        legend="Where on the neck"
        chips
        options={[...(pinned === null ? [] : [{ value: NEAR as typeof NEAR, label: lists ? `Near the ${pinned}` : `Near the pinned ${pinned}` }]), ...shapes.areas]}
        value={pinned === null ? shapes.area : NEAR}
        onChange={(area) => {
          if (area !== NEAR) practice.setProgressionShapes({ area });
        }}
      />
      {progression.error === null || (progression.presetId === "own" && progression.chords.length === 0) ? null : (
        <p className="op-field-error" data-part="progression-error">
          {progression.error}
        </p>
      )}
    </div>
  );
}

/** Where the progression is: the chord to play, how many bars it still lasts (this one counted), and the chord after it, `null` when all of them are one chord. */
export interface ProgressionPlace {
  now: StrumChordState;
  left: number;
  /** The beats from the beginning of the chord to the end of it and of the same chords after it; `null` where bars are counted. */
  beats: number | null;
  next: { at: number; chord: StrumChordState } | null;
}

/** The place at chord `at`. The same chord in a row is one chord that lasts longer, round the end of the progression too, for it is played round and round. */
export function placeAt(chords: readonly StrumChordState[], at: number): ProgressionPlace | null {
  const now = chords[at];
  if (now === undefined) return null;
  let left = now.bars;
  let { beats } = now;
  for (let i = 1; i < chords.length; i++) {
    const next = (at + i) % chords.length;
    const chord = chords[next];
    if (chord === undefined) break;
    if (chord.name !== now.name) return { now, left, beats, next: { at: next, chord } };
    left += chord.bars;
    if (beats !== null) beats += chord.beats ?? 0;
  }
  return { now, left, beats, next: null };
}

/** From this many beats on a chord lasts long enough to be warned of its end, and this many before it the next one flashes. */
const LONG_BEATS = 8;
const WARN_BEATS = 4;

/** The two cards: the chord to play now, large, with the bars it still lasts (the beats in a song that was tapped), and the one that comes next. `counts` is false where nothing is known of that; `waits` is what the first card is called while nothing sounds. */
export function Turn({ chords, place, sounding, counts = true, waits = "First" }: { readonly chords: readonly StrumChordState[]; readonly place: ProgressionPlace | null; readonly sounding: number | null; readonly counts?: boolean; readonly waits?: string }): ReactNode {
  const running = usePractice((s) => s.playing !== null);
  const inChord = usePracticeBeat((b) => b.strumLeft);
  const now = useRef<HTMLElement>(null);
  const next = useRef<HTMLElement>(null);
  useSlide(now, next, sounding === null ? null : (place?.next?.at ?? null));
  if (place === null) return null;
  // A chord that lasts one bar has no countdown and no flash: with a change in every bar they would never stop.
  const before = sounding === null ? undefined : chords[(sounding + chords.length - 1) % chords.length];
  const inBeats = place.beats !== null;
  // The beats left of the chord that sounds, and those of the same chords after it.
  const left = place.beats === null ? place.left : place.beats - (inChord === null ? 0 : (place.now.beats ?? 0) - inChord);
  const last = counts && (place.beats === null ? left === 1 && before?.name === place.now.name : left <= WARN_BEATS && (place.beats >= LONG_BEATS || before?.name === place.now.name));
  const counted = counts && (inBeats || left > 1 || last);
  const unit = inBeats ? "beat" : "bar";
  return (
    <div className="practice-turn" data-part="turn">
      <section ref={now} className="practice-card" data-at="now" data-sounding={sounding === null ? undefined : ""} aria-label="Chord to play now">
        <Head at={sounding === null ? waits : "Now"} chord={place.now}>
          {counted ? (
            <p className="practice-card-left" data-part="left">
              <span>{Math.ceil(left)}</span> <span>{`${left === 1 ? unit : `${unit}s`}${running ? " left" : ""}`}</span>
            </p>
          ) : null}
        </Head>
        <Shape name={place.now.name} diagram={place.now.diagram} />
      </section>
      {place.next === null ? null : (
        <section ref={next} className="practice-card" data-at="next" aria-label="Chord up next">
          {last ? <Flash /> : null}
          <Head at="Up next" chord={place.next.chord} />
          <Shape name={place.next.chord.name} diagram={place.next.chord.diagram} />
        </section>
      )}
    </div>
  );
}

/** What a card says of its chord: its place, its name and its step in the key. */
function Head({ at, chord, children }: { readonly at: string; readonly chord: StrumChordState; readonly children?: ReactNode }): ReactNode {
  return (
    <div className="practice-card-head">
      <p className="practice-card-at" data-part="at">
        {at}
      </p>
      <p className="practice-chord-name" data-part="name">
        {chord.name}
      </p>
      <p className="practice-card-numeral" data-part="numeral">
        {chord.triad === null ? chord.numeral : `${chord.numeral}, played as ${chord.triad}`}
      </p>
      {children}
    </div>
  );
}

/** The shortest time from one flash to the next, in seconds: never more than two and a half in a second, however fast the tempo. */
const FLASH_LEAST = 0.4;

/** The ground of the card flashing with the beat: it comes with the first beat of the bar, so it keeps time from there. */
function Flash(): ReactNode {
  const tempo = usePracticeBeat((b) => b.tempo);
  let every = 60 / tempo;
  while (every < FLASH_LEAST) every *= 2;
  return <span className="practice-card-flash" data-part="flash" style={{ animationDuration: `${every.toFixed(3)}s` }} />;
}

const SLIDE: KeyframeAnimationOptions = { duration: 240, easing: "cubic-bezier(0.2, 0, 0, 1)" };

/** When the chord changes, the card of the next one is seen to go to the large place, and a new one comes in from the right. `change` is what is up next, `null` when nothing sounds. */
function useSlide(now: RefObject<HTMLElement | null>, next: RefObject<HTMLElement | null>, change: number | null): void {
  const before = useRef(change);
  useLayoutEffect(() => {
    const [was, large, small] = [before.current, now.current, next.current];
    before.current = change;
    if (was === null || change === null || was === change || large === null || small === null) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const [to, from] = [large.getBoundingClientRect(), small.getBoundingClientRect()];
    const start = `translate(${String(from.left - to.left)}px, ${String(from.top - to.top)}px) scale(${String(from.width / Math.max(1, to.width))})`;
    large.animate([{ transform: start }, { transform: "none" }], SLIDE);
    small.animate([{ transform: "translateX(40%)", opacity: 0 }, { transform: "none", opacity: 1 }], SLIDE);
  }, [now, next, change]);
}

/** A chord's diagram as large as the room it is given, its name beside it; or that this tuning has no way to play it. */
export function Shape({ name, diagram }: { readonly name: string; readonly diagram: ChordDiagramVM | null }): ReactNode {
  const capo = useShell((s) => s.instrument.capo);
  return diagram === null ? (
    <p className="practice-shape-none">{`${name} cannot be played in this tuning.`}</p>
  ) : (
    <div className="practice-shape">
      <ChordDiagram vm={diagram} size="large" bare nameBeside placed capo={capo} />
    </div>
  );
}

/** Says the chord that comes, once for each change, when the player asked for it. Draws nothing. */
export function ChordSaid({ progression, on }: { readonly progression: StrumProgression; readonly on: boolean }): ReactNode {
  const at = useSoundingChord();
  const say = useSay();
  const wanted = useRef(on);
  const before = useRef<number | null>(null);
  wanted.current = on;
  useEffect(() => {
    const chord = at === null ? undefined : progression.chords[at];
    if (before.current !== at && chord !== undefined && wanted.current) say(`${chord.name}, ${chord.numeral}`);
    before.current = at;
  }, [at, progression, say]);
  return null;
}
