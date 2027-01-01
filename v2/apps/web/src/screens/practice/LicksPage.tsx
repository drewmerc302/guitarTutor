import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Button, ChoiceButton, Glyph, Rail, TextLink, useDensity } from "../../design";
import { useCommands, useLicks, useLicksNow, type JamNames, type LickAfter, type LicksPage as Which } from "../../session";
import { Chip, RadioChips } from "../explore";
import { OneOf } from "./PlayParts";
import { FoldButton, LickShape, OtherGuitar, PieceNeck, PieceTab, RiffTransport, Strip, useFold, useRiffFrames, useStartKey } from "./RiffParts";
import { SaidProvider, StatusLine, useSay } from "./Status";
import { PageHead } from "./TopicHead";
import { useColumn, useThin } from "./useWidth";
import { bpmWords } from "./words";
import "../explore/explore.css";
import "./practice.css";
import "./jam.css";
import "./riff.css";

const PAGES: readonly { value: Which; label: string }[] = [
  { value: "one", label: "One lick" },
  { value: "solo", label: "A solo" },
];
const AFTERS: readonly { value: LickAfter; label: string }[] = [
  { value: "along", label: "Play along" },
  { value: "turns", label: "Take turns" },
];
const NAMES: readonly { value: JamNames; label: string }[] = [
  { value: "notes", label: "Notes" },
  { value: "steps", label: "R 3 5" },
];

const SETUP = "licks-setup";

/** Short phrases to learn, each in any key: one by itself, or a blues with a lick or the player in each of its parts. */
export function LicksPage(): ReactNode {
  useLayoutEffect(() => void window.scrollTo(0, 0), []);
  return (
    <SaidProvider>
      <StatusLine />
      <div className="practice-page" data-screen="practice" data-view="licks">
        <Page />
      </div>
    </SaidProvider>
  );
}

function Page(): ReactNode {
  const density = useDensity();
  const thin = useThin();
  const column = useColumn();
  const { licks } = useCommands();
  const playing = useLicks((s) => s.playing);
  const problem = useLicks((s) => s.problem);
  const title = useLicks((s) => s.title);
  const tempo = useLicks((s) => s.tempo);
  const page = useLicks((s) => s.page);
  const heading = useLicks((s) => s.heading);
  const neck = useLicks((s) => s.neck);
  const tab = useLicks((s) => s.tab);
  const other = useLicks((s) => s.otherGuitar);
  const count = useLicks((s) => s.count);
  const toggle = useStartKey(playing, title, tempo, licks);
  const [open, setOpen] = useFold(playing);
  const main = useRef<HTMLDivElement>(null);
  useRiffFrames(main, useLicksNow(), playing === "yes", [neck, tab, count]);
  // It stops on the way out.
  useEffect(() => () => licks.pause(), [licks]);
  return (
    <div className="explore-host">
      <div className="explore" data-jam="" data-density={density} data-thin={thin ? "" : undefined}>
        <Rail label="Choose" className="explore-rail">
          <PageHead name="Licks" />
          <RiffTransport playing={playing} problem={problem} tempo={tempo} toggle={toggle} onTempo={licks.setTempo} />
          {column ? <Choices /> : null}
        </Rail>
        <div ref={main} className="explore-main jam riff" data-page={page} data-open={open ? "" : undefined}>
          <Head open={open} onOpen={setOpen} />
          {open ? <Setup /> : null}
          <Now />
          {page === "solo" ? <Parts onChosen={() => setOpen(true)} /> : null}
          <Words />
          {other ? <OtherGuitar /> : null}
          <PieceNeck shown={neck} title={heading} />
          {tab === null ? <YourPart /> : <PieceTab tab={tab} />}
        </div>
        {column ? null : (
          <section className="op-rail jam-under" aria-label="How it is played">
            <Choices />
          </section>
        )}
      </div>
    </div>
  );
}

function Choices(): ReactNode {
  const page = useLicks((s) => s.page);
  const after = useLicks((s) => s.after);
  const places = useLicks((s) => s.places);
  const place = useLicks((s) => s.place);
  const names = useLicks((s) => s.names);
  const band = useLicks((s) => s.band);
  const { licks } = useCommands();
  return (
    <>
      <OneOf name="Play" options={PAGES} value={page} onChange={licks.setPage} />
      {page === "solo" ? (
        <div className="jam-chips" role="group" aria-label="Band">
          <ChoiceButton pressed={band} onClick={() => licks.setBand(!band)}>
            With the band
          </ChoiceButton>
        </div>
      ) : (
        <>
          <OneOf name="After the guitar" options={AFTERS} value={after} onChange={licks.setAfter} />
          {places.length < 2 ? null : (
            <OneOf
              name="Where on the neck"
              options={places.map((p) => ({ value: String(p.value), label: p.label }))}
              value={String(place)}
              onChange={(value) => places.forEach((p) => (String(p.value) === value ? licks.setPlace(p.value) : undefined))}
            />
          )}
        </>
      )}
      <OneOf name="Names" options={NAMES} value={names} onChange={licks.setNames} />
    </>
  );
}

/** What is on the page, the way to another one, and what can be done with it. */
function Head({ open, onOpen }: { readonly open: boolean; onOpen(open: boolean): void }): ReactNode {
  const title = useLicks((s) => s.title);
  const tempo = useLicks((s) => s.tempo);
  const lick = useLicks((s) => s.lick);
  const page = useLicks((s) => s.page);
  const saved = useLicks((s) => s.saved);
  const { licks } = useCommands();
  const say = useSay();
  const save = (): void => {
    const r = licks.save();
    say(r.ok ? "Saved in Saved practice" : r.message);
  };
  return (
    <div className="jam-head">
      <h2 className="explore-title">{`${title}, ${bpmWords(tempo)}`}</h2>
      <FoldButton open={open} what={page === "solo" ? "Change the licks" : "Choose a lick"} controls={SETUP} onOpen={onOpen} />
      {page === "solo" || lick === null ? null : <Button onClick={licks.jamWithIt}>Jam with it</Button>}
      <span className="practice-save" data-part="save">
        {saved ? (
          <>
            <Glyph name="tick" />
            <TextLink href="#/saved">In Saved practice</TextLink>
          </>
        ) : (
          <Button onClick={save}>Save</Button>
        )}
      </span>
    </div>
  );
}

/** The licks to choose from, and the key. */
function Setup(): ReactNode {
  const levels = useLicks((s) => s.levels);
  const level = useLicks((s) => s.level);
  const cards = useLicks((s) => s.cards);
  const tonics = useLicks((s) => s.tonics);
  const page = useLicks((s) => s.page);
  const part = useLicks((s) => s.parts.find((p) => p.chosen));
  const { licks } = useCommands();
  return (
    <div className="jam-setup" id={SETUP} role="group" aria-label="The lick and the key">
      <div className="jam-choice">
        <p className="explore-legend" aria-hidden="true">
          Level
        </p>
        <RadioChips label="Level" className="jam-chips">
          {levels.map(({ value, label }) => (
            <Chip key={value} on={value === level} onClick={() => licks.setLevel(value)}>
              {label}
            </Chip>
          ))}
        </RadioChips>
        {page === "solo" && part !== undefined ? (
          <>
            <p className="riff-for">{`For bars ${part.bars.replace("-", " and ")}:`}</p>
            <ChoiceButton pressed={part.lick === null} onClick={licks.leavePart}>
              Leave them to me
            </ChoiceButton>
          </>
        ) : null}
      </div>
      <ul className="riff-cards" aria-label="Licks" data-part="licks">
        {cards.map(({ id, name, why, dots, on }) => (
          <li key={id}>
            <button type="button" className="riff-card" data-control="command" aria-pressed={on} title={why} onClick={() => licks.setLick(id)}>
              <LickShape dots={dots} />
              <span className="riff-card-name">{name}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="jam-choice">
        <p className="explore-legend" aria-hidden="true">
          Key
        </p>
        <RadioChips label="Key" className="jam-chips">
          {tonics.map(({ note, label, on }) => (
            <Chip key={label} on={on} onClick={() => licks.setKey(note)}>
              {label}
            </Chip>
          ))}
        </RadioChips>
      </div>
    </div>
  );
}

/** What to do now. */
function Now(): ReactNode {
  const playing = useLicks((s) => s.playing);
  const count = useLicks((s) => s.count);
  const turn = useLicks((s) => s.turn);
  const lick = useLicks((s) => s.lick);
  const page = useLicks((s) => s.page);
  const why = lick?.why ?? "Two bars of your own.";
  if (count !== null) return <Strip head={`Starts in ${String(count)}`} line={why} />;
  if (playing !== "yes") return page === "solo" ? <Strip head="Your solo" line="Press a part to change what is in it. The ones with You in them are yours to play." /> : <Strip head={lick?.name ?? ""} line={why} />;
  if (turn === null) return <Strip head="Play along" line="The whole ring is the note that sounds. The dashed one is next." />;
  const yours = turn.who === "you";
  const answer = page === "solo" ? "Answer with something of your own." : "Play the same lick back.";
  return <Strip yours={yours} head={yours ? "Your turn" : "Listen"} line={yours ? answer : page === "solo" && lick !== null ? `${lick.name}. ${why}` : "The whole ring is the note that sounds. The dashed one is next."} count={`${yours ? "Listen" : "Your turn"} in ${String(turn.beats)}`} />;
}

/** The blues in parts of two bars. */
function Parts({ onChosen }: { onChosen(): void }): ReactNode {
  const parts = useLicks((s) => s.parts);
  const going = useLicks((s) => s.playing === "yes");
  const { licks } = useCommands();
  return (
    <ol className="riff-parts" aria-label="The solo" data-part="parts">
      {parts.map(({ bars, chords, lick, chosen, now }, i) => (
        <li key={bars}>
          <button
            type="button"
            className="riff-part"
            data-control="command"
            data-yours={lick === null ? "" : undefined}
            data-now={now ? "" : undefined}
            aria-pressed={!going && chosen}
            onClick={() => {
              licks.toPart(i);
              // While it plays a press goes to that part, and the neck keeps its room.
              if (!going) onChosen();
            }}
          >
            <span className="riff-part-head">
              <span>{`Bars ${bars}`}</span> <span>{chords}</span>
            </span>
            <strong>{lick ?? "You"}</strong>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** What the neck shows, and the key to it. */
function Words(): ReactNode {
  const heading = useLicks((s) => s.heading);
  const yours = useLicks((s) => s.lick === null);
  return (
    <div className="jam-words">
      <h3>{heading}</h3>
      <ul className="jam-key" aria-hidden="true">
        <li data-is="root">root</li>
        {yours ? null : <li data-is="chord">in the lick</li>}
        <li data-is="scale">rest of the scale</li>
        {yours ? null : <li data-is="next">next</li>}
      </ul>
    </div>
  );
}

/** In the place of the tab, so that the neck stays as it is. */
function YourPart(): ReactNode {
  return (
    <div className="riff-yours" data-part="your-part">
      <p>These two bars are yours. Any note on the shaded frets fits; end on a dark one.</p>
    </div>
  );
}
