import type { CountInBars } from "@gt/contracts";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Choice, FieldButton, Go, inertWhen, Toggle, useDensity } from "../../design";
import { safeText } from "../../design/text";
import { Sheet } from "../../parts";
import { chordOfBar, partsByBar, useCommands, usePractice, usePracticeBeat, useShell, type SongSheetState } from "../../session";
import { BarField, COUNT_IN, COUNT_IN_WORDS, mapHeight, mapRoom, MapView, namesRoom, SpeedField, Title, useDock, usePopup, useRestOfWindow, useRoomInRow, WordsOrTab, type BarPlace } from "../play";
import { PatternList } from "./HowToPlay";
import { Notes } from "./Notes";
import { ChordSaid, ProgressionLane, type StrumProgression } from "./Progression";
import { Song } from "./Song";
import { useSay } from "./Status";
import { Extras, FASTEST, SLOWEST, TapButton, Tempo } from "./Transport";
import { useShort } from "./useWidth";

interface SongProps {
  readonly progression: StrumProgression;
  readonly song: SongSheetState;
}

/** The chord the song is at: the one that was tapped last, the one that sounds, or the one it waits at. */
function useAt({ tapping, startAt }: StrumProgression): number {
  const sounding = usePracticeBeat((b) => b.strumChord);
  return tapping?.at ?? sounding ?? startAt;
}

/** The bar of the chord at `at`: where it begins, or as far into a chord that is held over several bars as its beats that are gone. */
function barAt({ bars, chords }: StrumProgression, at: number, left: number | null): number {
  const first = bars.of[at] ?? 1;
  const lasts = chords[at]?.beats ?? null;
  if (lasts === null || left === null) return first;
  const before = chords.slice(0, at).reduce((sum, c) => sum + (c.beats ?? 0), 0);
  return Math.min(bars.count, Math.max(first, Math.floor((before + lasts - left) / bars.beats + 1e-6) + 1));
}

/** The bar the song is in, and the ways to another: a bar goes by the chord that begins in it, or that is held into it. */
function useSongBar(progression: StrumProgression): BarPlace & { end: number; onStep: (by: 1 | -1) => void } {
  const { practice } = useCommands();
  const { bars, tapping, startAt } = progression;
  // Worked out in here, so that the page is drawn again for a bar and not for every beat.
  const bar = usePracticeBeat((b) => barAt(progression, tapping?.at ?? b.strumChord ?? startAt, b.strumLeft));
  const onBar = (to: number): void => void practice.goToChord(chordOfBar(bars.of, to));
  return {
    bar,
    last: bars.count,
    // No chord begins after it.
    end: bars.of.at(-1) ?? bars.count,
    onBar,
    onStep: (by) => {
      const next = by === 1 ? bars.of.find((b) => b > bar) : bars.of.filter((b) => b < bar).at(-1);
      if (next !== undefined) onBar(next);
    },
  };
}

/**
 * A song with words, laid out as a song with a tab is in the player: its name and where it is in one row, the words with
 * the strumming and the chords beside them, and lowest the song bar by bar and one row of controls. All of it fits the
 * window, and the words move by themselves.
 */
export function SongPage({ progression, song, onHistory }: SongProps & { readonly onHistory: () => void }): ReactNode {
  const windowHeight = useShell((s) => s.window.height);
  const [root, fit] = useRestOfWindow<HTMLDivElement>(windowHeight);
  const short = useShort();
  const problem = usePractice((s) => s.drill.problem);
  // Never lower than what it holds needs: there the page scrolls.
  return (
    <div ref={root} className="play song-page" data-flow="" data-short={short ? "" : undefined} style={fit === undefined ? undefined : { height: `max(${String(fit)}px, 28rem)` }}>
      <SongHead progression={progression} song={song} />
      <Notes />
      {problem === null ? null : (
        <p className="op-field-error" role="alert" data-part="pattern-error">
          {problem}
        </p>
      )}
      <Song progression={progression} song={song} />
      <SongStrip progression={progression} song={song} />
      <SongBar progression={progression} song={song} onHistory={onHistory} />
    </div>
  );
}

/** The song, its words or its tab, how its chords are timed, and where it is. */
function SongHead({ progression, song }: SongProps): ReactNode {
  const { practice } = useCommands();
  const { bar, last } = useSongBar(progression);
  const chord = progression.chords[useAt(progression)];
  const touch = useDensity() === "touch";
  const aside = [...(song.artist === null ? [] : [safeText(song.artist, 60)]), ...(song.capo === 0 ? [] : [`capo ${String(song.capo)}`])].join(", ");
  return (
    <div className="play-info">
      <header className="play-head">
        <div className="play-head-title">
          <Title text={song.title} part="drill-name" />
          <p>{aside}</p>
        </div>
        <WordsOrTab now="words" onOther={() => practice.openInPlayer()} />
        {progression.tapping === null ? (
          <div className="practice-song-timing" role="group" aria-label="Timing of the song" data-part="song-timing">
            <p>{song.bpm === null ? "One bar for each chord" : `Tapped at ${String(song.bpm)} bpm`}</p>
            <Button onClick={() => practice.startTapping()}>{song.bpm === null ? "Tap the timing" : "Tap again"}</Button>
          </div>
        ) : null}
        <ul className="play-facts">
          <li className="play-fact play-fact-bar">
            <span className="play-fact-value">{`Bar ${String(bar)} of ${String(last)}`}</span>
          </li>
          {/* On a tablet the row is narrow for it, and the card beside the words has it large. */}
          {touch ? null : (
            <li className="play-fact play-fact-chord">
              <span className="play-fact-label">Chord</span>
              <span className="play-fact-value">{chord?.name ?? ""}</span>
            </li>
          )}
          <li className="play-fact play-fact-key">
            <span className="play-fact-label">Key</span>
            <span className="play-fact-value">{progression.keyLabel}</span>
          </li>
        </ul>
      </header>
    </div>
  );
}

const rootFont = (): number => (typeof document === "undefined" ? 16 : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);

/** The song bar by bar, with its verses over it: a press goes there. */
function SongStrip({ progression, song }: SongProps): ReactNode {
  const { practice } = useCommands();
  const density = useDensity();
  const at = useSongBar(progression);
  const { of, count } = progression.bars;
  const parts = useMemo(() => partsByBar(song.sections, of), [song.sections, of]);
  const notes = useMemo(() => Array.from({ length: count }, () => true), [count]);
  const inSection = useMemo(() => Array.from({ length: count }, (_, i) => parts.filter((s) => s.bar <= i + 1).at(-1)?.name ?? null), [count, parts]);
  const room = mapRoom(density, rootFont());
  return (
    <MapView
      notes={notes}
      sections={parts}
      inSection={inSection}
      bar={at.bar}
      onBar={at.onBar}
      // To its own first chord, which may begin inside the bar.
      onSection={(bar) => void practice.goToChord(parts.find((s) => s.bar === bar)?.from ?? 0)}
      // There is no loop here to keep room for over the names.
      room={0}
      height={mapHeight(density, rootFont()) - room}
      names={parts.length === 0 ? 0 : namesRoom(density, rootFont())}
    />
  );
}

/** The row of controls: Play and the speed where the player has them, then the strumming, the chords and More. */
function SongBar({ progression, song, onHistory }: SongProps & { readonly onHistory: () => void }): ReactNode {
  const { practice, shell } = useCommands();
  const running = usePractice((s) => s.playing !== null);
  const held = usePractice((s) => s.drill.problem !== null);
  const tempo = usePractice((s) => s.tempo);
  const inForce = usePracticeBeat((b) => b.tempo);
  const pattern = usePractice((s) => s.strumming.patterns.find((p) => p.id === s.strumming.patternId)?.name ?? "");
  const windowHeight = useShell((s) => s.window.height);
  const touch = useDensity() === "touch";
  const say = useSay();
  const row = useRef<HTMLDivElement>(null);
  const at = useSongBar(progression);
  const { shapes } = progression;
  const where = touch ? shapes.area : `frets ${String(progression.area.from)} to ${String(progression.area.to)}`;
  const chords = `${shapes.as}, ${where}`;
  useDock(row, true, windowHeight);
  const fits = useRoomInRow(row, true, `${String(at.last)} ${pattern} ${chords}`);
  const toggle = (): void => {
    if (running) practice.stop();
    else if (!held) practice.start("strumming");
  };
  useEffect(() => {
    shell.setDrillKey(toggle);
    return () => shell.setDrillKey(null);
  });
  // Said once, whoever or whatever did it.
  const was = useRef(running);
  useEffect(() => {
    if (was.current === running) return;
    was.current = running;
    say(running ? `Playing ${song.title} at ${String(Math.round(tempo))} bpm` : "Paused");
    // Only a change of running is said; the title and the tempo are read as they stand then.
  }, [running]);
  const bpm = Math.round(running ? inForce : tempo);
  const { fullBpm } = song;
  const setTempo = (to: number): void => practice.setTempo(Math.min(FASTEST, Math.max(SLOWEST, to)));
  return (
    <div ref={row} className="play-transport" role="group" aria-label="Transport" data-mode="time" data-flow="" data-part="transport">
      <Go glyph={running ? "pause" : "play"} data-part="play" {...(running ? { onClick: toggle } : inertWhen(held, toggle))}>
        <span className="play-stack" data-other={running ? "Play" : "Pause"}>
          <span>{running ? "Pause" : "Play"}</span>
        </span>
      </Go>
      <Button data-part="back" onClick={() => practice.goToChord(0)}>
        Back to start
      </Button>
      <BarField {...at} out={!fits.bar} />
      <SpeedField
        bpm={bpm}
        percent={fullBpm === null ? null : Math.round((bpm / fullBpm) * 100)}
        onPercent={(percent) => setTempo(Math.round(((fullBpm ?? bpm) * percent) / 100))}
        down={{ off: tempo <= SLOWEST, go: () => setTempo(Math.round(tempo) - 5) }}
        up={{ off: tempo >= FASTEST, go: () => setTempo(Math.round(tempo) + 5) }}
      >
        <Tempo steps={false} />
        {song.bpm === null ? null : (
          <>
            <Button onClick={() => practice.countSong(0.5)}>{`Count at ${String(Math.round(song.bpm / 2))}`}</Button>
            <Button onClick={() => practice.countSong(2)}>{`Count at ${String(song.bpm * 2)}`}</Button>
          </>
        )}
      </SpeedField>
      <StrumField pattern={pattern} />
      <PopField caption="Chords" value={chords} name="How the chords are played" part="chords">
        <ProgressionLane progression={progression} />
      </PopField>
      <SongMore progression={progression} pattern={pattern} onHistory={onHistory} />
    </div>
  );
}

/** A field of the row whose choices are in a box over it. Escape or a press outside closes it, and so does a press on a row of its list with `closes`. */
function PopField({ caption, value, name, part, closes = false, children }: { readonly caption: string; readonly value: string; readonly name: string; readonly part: string; readonly closes?: boolean; readonly children: ReactNode }): ReactNode {
  const id = useId();
  const { open, setOpen, box, field, pop, close } = usePopup((shown) => (shown.querySelector<HTMLElement>("input:checked") ?? shown.querySelector<HTMLElement>("input, select, button"))?.focus());
  useEffect(() => {
    const list = pop.current;
    if (!closes || !open || list === null) return;
    // A pointer's press and not the arrow keys, which move through the list; after it has done its work on the box under the name.
    const press = (e: MouseEvent): void => {
      if (e.detail === 0 || !(e.target instanceof Element) || e.target.closest("label") === null) return;
      window.setTimeout(close);
    };
    list.addEventListener("click", press);
    return () => list.removeEventListener("click", press);
    // `close` does the same whichever drawing it is of.
  }, [closes, open, pop]);
  return (
    <div ref={box} className="song-field" data-part={part}>
      <FieldButton ref={field} caption={caption} value={value} aria-label={`${caption}: ${value}`} aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} />
      <div ref={pop} id={id} className="play-bar-pop" role="group" aria-label={name} hidden={!open}>
        {open ? children : null}
      </div>
    </div>
  );
}

/** The strumming pattern: every one there is, easiest first. A press on one picks it and closes the list; the arrow keys move through them and leave it open. */
function StrumField({ pattern }: { readonly pattern: string }): ReactNode {
  const patterns = usePractice((s) => s.strumming.patterns);
  const patternId = usePractice((s) => s.strumming.patternId);
  return (
    <PopField
      caption="Strum"
      value={pattern}
      name="Strumming pattern"
      part="strum"
      closes
    >
      <PatternList patterns={patterns} patternId={patternId} />
    </PopField>
  );
}

/** What is set once and left: the count-in, the click, what is said, and what every drill has in More. */
function SongMore({ progression, pattern, onHistory }: { readonly progression: StrumProgression; readonly pattern: string; readonly onHistory: () => void }): ReactNode {
  const { practice, play } = useCommands();
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState(false);
  const click = usePractice((s) => s.click);
  const countIn = usePractice((s) => s.countInBars);
  const current = usePractice((s) => s.strumming.patterns.find((p) => p.id === s.strumming.patternId));
  const state = `count-in: ${COUNT_IN_WORDS[countIn]}`;
  return (
    <>
      <FieldButton data-part="more" caption="More" value={state} aria-label={`More, ${state}`} aria-haspopup="dialog" onClick={() => setOpen(true)} />
      {/* It speaks while the sheet is closed too. */}
      <ChordSaid progression={progression} on={said} />
      <Sheet open={open} onClose={() => setOpen(false)} title="More">
        <div className="play-more" data-part="song-more">
          <Choice<CountInBars> legend="Count-in" options={COUNT_IN} value={countIn} onChange={play.setCountIn} />
          <Toggle label="Click" checked={click} onChange={practice.setClick} />
          <Toggle label="Say each chord as it changes" checked={said} onChange={setSaid} />
          {current === undefined ? null : <Toggle label={`I can play ${pattern}`} checked={current.done} onChange={() => practice.toggleDone(current.id)} />}
          <TapButton label="Tap the speed" />
          <Extras onHistory={onHistory} />
        </div>
      </Sheet>
    </>
  );
}
