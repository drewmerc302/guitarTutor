import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button, Choice, FilePicker, Heading, Range, Toggle } from "../design";
import { safeText } from "../design/text";
import type { Handedness } from "@gt/contracts";
import { GUITAR_FINISHES, setGuitarFinish, setVolume, useCalibrationFlash, useCommands, useGuitarFinish, useLibrary, useShell, useVolume, VOLUME_STEP, type CopyHolds, type GuitarFinish } from "../session";
import { KeyList } from "./KeyList";
import { LookSettings } from "./Looks";
import { LabelPicker, TuningPicker } from "./Pickers";
import { delayWords, holdsWords, missingWords, replaceWords, stringWords, tapWords } from "./words";

const HANDS: { value: Handedness; label: string }[] = [
  { value: "right", label: "Right-handed" },
  { value: "left", label: "Left-handed" },
];

/** What the sheet says aloud goes into its one permanent region, so that nothing in it is a live region of its own. */
const Say = createContext<(text: string) => void>(() => undefined);

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }): ReactNode {
  return (
    <section className="shell-section">
      <Heading level={3} size={24}>
        {title}
      </Heading>
      {children}
    </section>
  );
}

/** One button for each string: a semitone up or down. */
function Strings(): ReactNode {
  const { state, commands } = useShell();
  const [problem, setProblem] = useState<string | null>(null);
  /** The string last changed, for the line that says what it is now. */
  const [last, setLast] = useState<number | null>(null);
  const { locked, strings } = state.instrument;
  const now = strings.find((s) => s.string === last);
  const say = useContext(Say);
  // A song's own tuning is not the player's to hear about as a change.
  const heard = locked || now === undefined ? null : stringWords(now.string, now.note);
  useEffect(() => {
    if (heard !== null) say(heard);
  }, [heard, say]);
  // Below every hook: `locked` changes while the sheet is open, when a song arrives in Play.
  if (locked) return null;
  const tune = (string: number, by: number): void => {
    const outcome = commands.tuneString(string, by);
    setProblem(outcome.ok ? null : outcome.message);
    setLast(outcome.ok ? string : null);
  };
  return (
    <fieldset className="shell-strings">
      <legend>Each string</legend>
      <div className="shell-strings-row">
        {[...strings]
          .sort((a, b) => b.string - a.string)
          .map(({ string, note }) => (
            <div key={string} role="group" aria-label={`String ${String(string)}, ${note}`}>
              <Button aria-label={`Plus, raise string ${String(string)} by a semitone`} onClick={() => tune(string, 1)}>
                +
              </Button>
              <span className="shell-note" aria-hidden="true">
                {note}
              </span>
              <Button aria-label={`Minus, lower string ${String(string)} by a semitone`} onClick={() => tune(string, -1)}>
                {"\u2212"}
              </Button>
              <span className="shell-string-number" aria-hidden="true">
                {string}
              </span>
            </div>
          ))}
      </div>
      <p className="shell-problem">{heard}</p>
      {problem === null ? null : (
        <p role="alert" className="shell-problem">
          {problem}
        </p>
      )}
    </fieldset>
  );
}

/** The click to tap along with, and what the taps say. */
function Measuring({ onDone, onCancel }: { readonly onDone: () => void; readonly onCancel: () => void }): ReactNode {
  const { state, commands } = useShell();
  const flash = useCalibrationFlash();
  const { taps, tapsNeeded, message } = state.calibration;
  const tap = useRef<HTMLButtonElement>(null);
  const say = useContext(Say);
  // The count is shown, not read out at every tap over the click the player has to hear: only that it is enough, once.
  const enough = taps > 0 && tapsNeeded === 0;
  useEffect(() => {
    if (enough) say("That is enough taps.");
  }, [enough, say]);
  useEffect(() => {
    if (message !== null) say(message);
  }, [message, say]);
  /** A key press is counted when it goes down; the click that follows it is the same tap. */
  const viaKey = useRef(false);
  // A button that disappears when pressed would drop the focus: this one is where the measuring starts.
  useEffect(() => tap.current?.focus(), []);
  return (
    <div className="shell-measure" role="group" aria-label="Measuring the sound delay">
      <p>Tap along with the click.</p>
      <div className="shell-measure-row">
        <span className="shell-flash" data-on={flash ? "" : undefined} aria-hidden="true" />
        {/* The pointer's own time stamp is the exact one, so a press is not waited for until its release. A click with no
            press and no key before it comes from a screen reader, and counts. */}
        <Button
          ref={tap}
          large
          onPointerDown={(e) => commands.tapCalibration(e.timeStamp)}
          onKeyDown={(e) => {
            if (e.key !== " " && e.key !== "Enter") return;
            e.preventDefault();
            if (e.repeat) return;
            viaKey.current = true;
            commands.tapCalibration(e.timeStamp);
          }}
          onKeyUp={() => void setTimeout(() => void (viaKey.current = false), 0)}
          onClick={(e) => {
            e.preventDefault();
            if (e.detail === 0 && !viaKey.current) commands.tapCalibration(e.timeStamp);
            viaKey.current = false;
          }}
        >
          Tap
        </Button>
      </div>
      <p>{tapWords(taps, tapsNeeded)}</p>
      {message === null ? null : <p className="shell-problem">{message}</p>}
      <div className="shell-buttons">
        <Button onClick={onDone}>
          Done
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

/** Where the focus goes when a step of the measurement is over and its button is gone. */
type After = "start" | "slider" | "result";

/** The app's volume, the same as in the top bar, which leaves it out where it has no room. */
function Volume(): ReactNode {
  return <Range label="Volume" value={useVolume()} min={0} max={100} step={VOLUME_STEP} unit="%" onChange={setVolume} />;
}

/** The guitar the app plays: dry, or through an amp in a room. Heard at once, also in what is playing. */
function Finish(): ReactNode {
  return <Choice<GuitarFinish> legend="Guitar sound" options={GUITAR_FINISHES} value={useGuitarFinish()} onChange={setGuitarFinish} />;
}

/** The sound delay: a number to set, and a way to measure it. */
function Delay(): ReactNode {
  const { state, commands } = useShell();
  const { calibration, settings } = state;
  // A measurement ends with the sheet, so that the click does not go on behind it.
  useEffect(() => commands.cancelCalibration, [commands]);
  const box = useRef<HTMLDivElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const after = useRef<After | null>(null);
  /** Runs `then` and, once the screen has changed, puts the focus where `to` says. */
  const go =
    (to: After, then: () => void) =>
    (): void => {
      after.current = to;
      then();
    };
  useEffect(() => {
    const to = after.current;
    if (to === null) return;
    after.current = null;
    const root = box.current;
    const target = to === "start" ? start.current : to === "slider" ? root?.querySelector<HTMLElement>('input[type="range"]') : root?.querySelector<HTMLElement>("[data-result] button");
    target?.focus();
  }, [calibration.running, calibration.suggestedMs, calibration.message]);
  return (
    <Section title="Sound">
      {/* Outside the box below, whose own slider takes the focus after a measurement. */}
      <Volume />
      <Finish />
      <div ref={box} className="shell-delay">
        <Range label="Sound delay" value={settings.latencyMs} min={-300} max={300} unit="ms" disabled={calibration.running} onChange={commands.setLatency} />
        {calibration.running ? (
          <Measuring onDone={go("result", () => void commands.finishCalibration())} onCancel={go("start", commands.cancelCalibration)} />
        ) : calibration.suggestedMs !== null ? (
          <div className="shell-measure" role="group" aria-label="Measured sound delay" data-result="">
            <p>
              It measured <strong>{delayWords(calibration.suggestedMs)}</strong>.
            </p>
            <div className="shell-buttons">
              <Button onClick={go("slider", commands.applyCalibration)}>
                Use {delayWords(calibration.suggestedMs)}
              </Button>
              <Button onClick={go("start", commands.cancelCalibration)}>Keep mine</Button>
            </div>
          </div>
        ) : (
          <>
            {calibration.message === null ? null : (
              <p role="alert" className="shell-problem">
                {calibration.message}
              </p>
            )}
            <Button ref={start} onClick={commands.startCalibration}>
              Measure it by tapping
            </Button>
          </>
        )}
      </div>
    </Section>
  );
}

/** Saving everything to a file, and loading one back after asking. */
function Data(): ReactNode {
  const { commands } = useShell();
  const [file, setFile] = useState<{ file: File; holds: CopyHolds | null } | null>(null);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [said, setSaid] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  const keep = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  /** After the question is answered the focus goes back to the control that asked it. */
  const back = useRef(false);
  const sentence = useId();
  const say = useContext(Say);
  useEffect(() => {
    if (file !== null) keep.current?.focus();
    else if (back.current && !busy) {
      back.current = false;
      box.current?.querySelector<HTMLElement>('input[type="file"]')?.focus();
    }
  }, [file, busy]);
  return (
    <Section title="Your data">
      <Button
        aria-disabled={busy ? true : undefined}
        onClick={() => {
          if (busy) return;
          setProblem(undefined);
          setBusy(true);
          void commands.saveCopy().then((outcome) => {
            setBusy(false);
            const words = outcome.ok
              ? `Saved a copy of ${holdsWords(outcome.holds)}.${missingWords(outcome.holds)} Look in your downloads for the file that starts with guitar-tutor-backup.`
              : outcome.message;
            setSaid(words);
            say(words);
          });
        }}
      >
        Save a copy to a file
      </Button>
      <p>One file with everything in it: your songs and their bookmarks, what you saved, your history, best tempos and settings. Load it here or on another device to put it all back.</p>
      <div ref={box}>
        <FilePicker
          label="Load a saved copy"
          error={problem}
          disabled={busy || file !== null}
          onFile={(chosen) => {
            setProblem(undefined);
            setSaid(null);
            setBusy(true);
            back.current = true;
            void commands.checkCopy(chosen).then((outcome) => {
              setBusy(false);
              if (outcome.ok) setFile({ file: chosen, holds: outcome.holds });
              else {
                setProblem(outcome.message);
                say(outcome.message);
              }
            });
          }}
        />
      </div>
      <p className="shell-problem">{said}</p>
      {file === null ? null : (
        <div role="group" aria-label="Replace your data?" className="shell-confirm">
          <p id={sentence}>
            <bdi>{safeText(file.file.name, 80)}</bdi> {replaceWords(file.holds)}
          </p>
          <div className="shell-buttons">
            {/* While the file is read again neither answers, and both keep the focus. */}
            <Button
              aria-disabled={busy ? true : undefined}
              aria-describedby={sentence}
              onClick={() => {
                if (busy) return;
                setBusy(true);
                back.current = true;
                void commands.loadCopy(file.file).then((outcome) => {
                  setBusy(false);
                  setFile(null);
                  if (outcome.ok) {
                    setSaid(
                      <>
                        Your data was replaced with <bdi>{safeText(file.file.name, 80)}</bdi>.
                      </>,
                    );
                    say(`Your data was replaced with ${safeText(file.file.name, 80)}.`);
                  } else {
                    setProblem(outcome.message);
                    say(outcome.message);
                  }
                });
              }}
            >
              Replace my data
            </Button>
            <Button
              ref={keep}
              aria-disabled={busy ? true : undefined}
              aria-describedby={sentence}
              onClick={() => {
                if (busy) return;
                back.current = true;
                setSaid("Kept your data.");
                say("Kept your data.");
                setFile(null);
              }}
            >
              Keep my data
            </Button>
          </div>
        </div>
      )}
    </Section>
  );
}

/** What belongs to this device: where you left off (UX-07b), and the demo piece that comes with the app (UX-05a). */
function Device(): ReactNode {
  const { library } = useCommands();
  const here = useLibrary((s) => s.demo.all);
  const [problem, setProblem] = useState<string | null>(null);
  const say = useContext(Say);
  const reason = useId();
  return (
    <Section title="On this device">
      <p>The page you left off on and the volume are kept on this device only. A saved copy does not carry them to another.</p>
      <Button
        aria-disabled={here ? true : undefined}
        aria-describedby={reason}
        onClick={() => {
          if (here) return;
          void library.bringBackDemo().then((r) => {
            setProblem(r.ok ? null : r.message);
            say(r.ok ? "The demo songs are back." : r.message);
          });
        }}
      >
        Bring back the demo songs
      </Button>
      <p id={reason}>{here ? "The demo songs are in your songs." : "A demo song was deleted. This puts it back."}</p>
      {problem === null ? null : (
        <p role="alert" className="shell-problem">
          {problem}
        </p>
      )}
    </Section>
  );
}

/** Everything of 04 section 5.5 that the session can do. */
export function Settings(): ReactNode {
  const { state, commands } = useShell();
  const keysNote = useId();
  const [line, setLine] = useState<{ n: number; text: string } | null>(null);
  const say = useCallback((text: string): void => setLine((was) => ({ n: (was?.n ?? 0) + 1, text })), []);
  return (
    <Say value={say}>
    <div className="shell-settings">
      <div role="status" className="shell-sheet-says shell-hidden">
        {line === null ? null : <span key={line.n}>{line.text}</span>}
      </div>
      <Section title="Tuning and capo">
        <TuningPicker />
        <Strings />
      </Section>
      <Section title="Hand">
        <Choice legend="Playing hand" options={HANDS} value={state.settings.handedness} onChange={commands.setHandedness} />
      </Section>
      <Section title="Labels">
        <LabelPicker />
      </Section>
      <Delay />
      <Section title="Look">
        <LookSettings onTry={commands.closeSettings} />
      </Section>
      <Data />
      <Device />
      <Section title="Hands-free keys">
        <Toggle
          label="Letter and arrow keys"
          checked={state.settings.shortcutKeys === "all"}
          aria-describedby={keysNote}
          onChange={(on) => commands.setShortcutKeys(on ? "all" : "pedal")}
        />
        <p id={keysNote}>Turn this off and only Space and the pedal keys (Page Up and Page Down) work. The list below shows what works now.</p>
        {state.settings.shortcutKeys === "all" ? <p>Press ? on any screen to see this list.</p> : null}
        <KeyList map={state.keyMap} level={4} />
      </Section>
    </div>
    </Say>
  );
}
