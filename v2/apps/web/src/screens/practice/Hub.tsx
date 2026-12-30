import { useId, type ReactNode } from "react";
import { Button, TextLink } from "../../design";
import { safeText } from "../../design/text";
import { useCommands, useLibrary, usePractice, type Topic } from "../../session";
import { HubPicture } from "./HubPictures";
import { LastTime } from "./LastTime";
import { SongBand } from "./SongBand";
import { TOPIC_NAMES, bpmWords } from "./words";

/** The pages by what they are for, and what each is and is good for, in two short sentences. */
const GROUPS: readonly { name: string; topics: readonly { topic: Topic; line: string }[] }[] = [
  {
    name: "Learn the neck",
    topics: [
      { topic: "chords", line: "Finger any chord, anywhere on the neck, and strum it in 33 patterns, easy to hard." },
      { topic: "scales", line: "Find the notes of a key and run them up and down. Where solos and fills come from." },
      { topic: "triads", line: "Three-note chords on three strings. Small shapes that leave room for another guitar." },
      { topic: "arpeggios", line: "The notes of one chord, one at a time. Makes a solo follow the chords." },
      { topic: "intervals", line: "How far each note is from the root. Helps you find any note without counting frets." },
    ],
  },
  {
    name: "Play in time",
    topics: [
      { topic: "progressions", line: "Strum common chord changes, like a 12-bar blues. The next chord is always shown." },
      { topic: "metronome", line: "Just a click, with silent bars and a timer. For anything you practice on your own." },
      { topic: "keys", line: "Notes, chords, scales and arpeggios through every key in cycle 4, up the whole neck." },
    ],
  },
];

/** What was saved while practicing, a few to open at once, the way to all of it, and to a progression of their own. */
function Saved(): ReactNode {
  const { count, last } = useLibrary((s) => s.shelves.saved);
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

/** A line beside the heading for who is new here: gone once something was practiced or saved, or a song added. */
function Welcome({ practiced }: { readonly practiced: boolean }): ReactNode {
  // Until the songs are read nobody is known to be new.
  const isNew = useLibrary((s) => s.status === "ready" && s.shelves.saved.count === 0 && s.shelves.songs.last.length === 0);
  if (practiced || !isNew) return null;
  return (
    <p className="hub-welcome" data-part="welcome">
      <span>
        New to guitar? Start with <TextLink href="#/practice/chords">Chords</TextLink>
      </span>{" "}
      <span>Nothing makes a sound until you press something.</span>
    </p>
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
        <Welcome practiced={recent.length > 0} />
      </div>
      <SongBand />
      <div className="hub-rows">
        {logged ? <LastTime /> : recent.length === 0 ? null : (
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
        <Saved />
      </div>
      {GROUPS.map(({ name, topics }, i) => (
        <section key={name} className="hub-group" aria-labelledby={`${base}-${String(i)}`}>
          <h2 id={`${base}-${String(i)}`}>{name}</h2>
          <ul className="hub-cards">
            {topics.map(({ topic, line }) => {
              const before = last[topic];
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
                      {TOPIC_NAMES[topic]}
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
