import { useId, type ReactNode } from "react";
import { Button, TextLink } from "../../design";
import { safeText } from "../../design/text";
import { useCommands, useLibrary, usePractice, type BasicsPage, type PracticePlace } from "../../session";
import { BasicsPicture, HubPicture, type HubThing } from "./HubPictures";
import { LastTime } from "./LastTime";
import { SongBand } from "./SongBand";
import { BASICS_NAMES, TOPIC_NAMES, bpmWords } from "./words";

/** The pages for who has just begun, in the order they are for. */
const BASICS: readonly { page: BasicsPage; line: string }[] = [
  { page: "first-chords", line: "The open shapes most songs are made of." },
  { page: "first-scales", line: "Pentatonic, major and minor, in one place." },
  { page: "how-to-practice", line: "What to do with 15 minutes a day." },
  { page: "first-songs", line: "Six slow songs to sing, two to four chords each." },
];

/** The pages by what they are for, and what each is and is good for, in two short sentences. */
const GROUPS: readonly { name: string; topics: readonly { topic: HubThing; line: string }[] }[] = [
  {
    name: "Dive deeper: master the neck",
    topics: [
      { topic: "chords", line: "Finger any chord, anywhere on the neck, and strum it in 33 patterns, easy to hard." },
      { topic: "scales", line: "Find the notes of a key and run them up and down. Where solos come from." },
      { topic: "triads", line: "Three-note chords on three strings. They leave room for another guitar." },
      { topic: "arpeggios", line: "The notes of one chord, one at a time. Makes a solo follow the chords." },
      { topic: "intervals", line: "How far each note is from the root. Find any note without counting frets." },
      { topic: "technique", line: "Exercises for both hands, from picking to bends, with your best speeds kept." },
    ],
  },
  {
    name: "Play in time",
    topics: [
      { topic: "progressions", line: "Strum common chord changes, like a 12-bar blues. The next chord is always shown." },
      { topic: "jam", line: "Solo over a band. The neck follows the chords and shows the note to land on next." },
      { topic: "licks", line: "Short phrases to learn in any key, one at a time or put together to a whole solo." },
      { topic: "metronome", line: "Play to a click or drums. Silent bars, a timer, and a tuner that can listen." },
      { topic: "keys", line: "Notes, chords, scales and arpeggios through every key in cycle 4, up the whole neck." },
    ],
  },
];

const PLACE_NAMES: Readonly<Record<PracticePlace, string>> = { jam: "Jam", licks: "Licks", technique: "Technique" };

/** What was saved while practicing, a few to open at once, the way to all of it, and to a progression of their own. */
function Saved(): ReactNode {
  const { saved: last, savedCount: count } = useLibrary((s) => s.front);
  const { library } = useCommands();
  return (
    <div className="hub-again" role="group" aria-label="Saved, and your own progressions" data-part="hub-saved">
      {count === 0 ? null : <p>Saved</p>}
      {last.map((row) => (
        <Button key={row.id} onClick={() => void library.openItem(row.id)}>
          <bdi className="hub-again-name">{safeText(row.title, 60)}</bdi>
          <span className="hub-again-tempo">{row.source}</span>
        </Button>
      ))}
      {count === 0 ? null : <TextLink href="#/saved">{`All ${String(count)} saved`}</TextLink>}
      <TextLink href="#/practice/progressions/own">Build a progression of your own</TextLink>
    </div>
  );
}

/** The row for who has just begun: four low cards, in the order they are for. */
function Basics(): ReactNode {
  const base = useId();
  return (
    <section className="hub-group" aria-labelledby={base} data-part="basics">
      <div className="hub-group-head">
        <h2 id={base}>Just the basics</h2>
        <p>New to guitar? Start here, left to right.</p>
      </div>
      <ul className="hub-lows">
        {BASICS.map(({ page, line }) => (
          <li key={page}>
            <a className="op-button op-command hub-low" data-control="command" href={`#/practice/${page}`} aria-labelledby={`${base}-${page}`} aria-describedby={`${base}-${page}-line`}>
              <BasicsPicture page={page} />
              <span className="hub-low-words">
                <span className="hub-low-name" id={`${base}-${page}`}>
                  {BASICS_NAMES[page]}
                </span>
                <span className="hub-low-line" id={`${base}-${page}-line`}>
                  {line}
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The page all practice starts from: the songs to play along with, what was practiced last time, and a card for everything that can be practiced, each with a page of its own. */
export function Hub(): ReactNode {
  const { recent, last } = usePractice((s) => s.hub);
  // Until something was practiced for a minute the log is empty, and what was only tried is there to pick up again.
  const logged = usePractice((s) => Object.keys(s.days).length > 0);
  const { practice } = useCommands();
  const base = useId();
  return (
    <div className="hub" data-part="hub">
      <div className="hub-head">
        <h1 className="op-heading op-heading-36 hub-title">What do you want to practice?</h1>
        <Saved />
      </div>
      <SongBand />
      {logged ? (
        <LastTime />
      ) : recent.length === 0 ? null : (
          <div className="hub-again" role="group" aria-labelledby={`${base}-again`} data-part="hub-again">
            <p id={`${base}-again`}>Pick up again</p>
            {recent.map((d) => (
              <Button key={d.id} onClick={() => practice.pickRecent(d.id)}>
                <bdi className="hub-again-name">{d.title}</bdi>
                <span className="hub-again-tempo">{bpmWords(d.tempo)}</span>
              </Button>
            ))}
          </div>
      )}
      <Basics />
      {GROUPS.map(({ name, topics }, i) => (
        <section key={name} className="hub-group" aria-labelledby={`${base}-${String(i)}`}>
          <h2 id={`${base}-${String(i)}`}>{name}</h2>
          <ul className="hub-cards" data-count={topics.length}>
            {topics.map(({ topic, line }) => {
              const plays = topic === "jam" || topic === "licks" || topic === "technique";
              const before = plays ? undefined : last[topic];
              return (
                <li key={topic}>
                  <a
                    className="op-button op-command hub-card"
                    data-control="command"
                    href={`#/practice/${topic}`}
                    aria-labelledby={`${base}-${topic}`}
                    aria-describedby={`${base}-${topic}-line`}
                  >
                    <HubPicture topic={topic} />
                    <span className="hub-card-name" id={`${base}-${topic}`}>
                      {plays ? PLACE_NAMES[topic] : TOPIC_NAMES[topic]}
                    </span>
                    <span className="hub-card-line" id={`${base}-${topic}-line`}>
                      {line}
                    </span>
                    {before === undefined ? null : (
                      <span className="hub-card-last" data-part="last">
                        Last time: <bdi>{before.title}</bdi>, <span className="hub-card-tempo">{bpmWords(before.tempo)}</span>
                      </span>
                    )}
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
