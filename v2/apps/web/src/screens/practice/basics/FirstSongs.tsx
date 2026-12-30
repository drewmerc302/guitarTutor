import type { ReactNode } from "react";
import { ChordDiagram } from "../../../parts";
import { firstSongs, lessonBox, OPEN_CHORDS, usePractice, WARM_UP } from "../../../session";
import { Song } from "../Song";
import { LessonTransport } from "../LessonTransport";
import { BASICS_NAMES } from "../words";
import { Lesson } from "./Lesson";

const SONGS = firstSongs.filter((s) => s.id !== WARM_UP);
const BOXES = new Map(OPEN_CHORDS.map((c) => [c.label, lessonBox(c)]));

/** The songs, easiest first, each with the chords it takes. */
export function FirstSongs(): ReactNode {
  return (
    <Lesson
      name={BASICS_NAMES["first-songs"]}
      rail={
        <div className="basics-aside">
          <p>Every chord here is in First chords. Strum down on each beat; the chord to play is always shown, with the next one under it.</p>
        </div>
      }
    >
      <ul className="basics-songs">
        {SONGS.map(({ id, title, chords }) => (
          <li key={id}>
            <a className="op-button op-command" data-control="command" href={`#/practice/first-songs/${id}`} aria-label={`Practice ${title}`}>
              Practice
            </a>
            <h2>{title}</h2>
            <p>{`${String(chords.length)} chords`}</p>
            <ul aria-label="Its chords">
              {chords.map((chord) => {
                const box = BOXES.get(chord) ?? null;
                return (
                  <li key={chord}>
                    {box === null ? null : <ChordDiagram vm={box} bare nameBeside />}
                    <span>{chord}</span>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ul>
    </Lesson>
  );
}

/** One of them, or the two chords to warm up with: its chords in order, and the one to play now and next, large. */
export function FirstSong(): ReactNode {
  const progression = usePractice((s) => s.strumming.progression);
  const { song } = progression;
  if (song === null) return null;
  return (
    <Lesson name={song.title} back={song.id === WARM_UP ? { name: BASICS_NAMES["how-to-practice"], href: "#/practice/how-to-practice" } : { name: BASICS_NAMES["first-songs"], href: "#/practice/first-songs" }} rail={<LessonTransport />}>
      <Song progression={progression} song={song} />
    </Lesson>
  );
}

