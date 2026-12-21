import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Choice, FilePicker, Heading, Range } from "../design";
import type { Handedness } from "@gt/contracts";
import { useCalibrationFlash, useShell } from "../session";
import { KeyList } from "./KeyList";
import { LabelPicker, TuningPicker } from "./Pickers";
import { delayWords, replaceWords } from "./words";

const HANDS: { value: Handedness; label: string }[] = [
  { value: "right", label: "Right-handed" },
  { value: "left", label: "Left-handed" },
];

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
  const { instrumentLocked, strings } = state.context;
  if (instrumentLocked) return null;
  const tune = (string: number, by: number): void => {
    const outcome = commands.tuneString(string, by);
    setProblem(outcome.ok ? null : outcome.message);
  };
  return (
    <fieldset className="shell-strings">
      <legend>Each string</legend>
      <div className="shell-strings-row">
        {[...strings]
          .sort((a, b) => b.string - a.string)
          .map(({ string, note }) => (
            <div key={string} role="group" aria-label={`String ${String(string)}, ${note}`}>
              <Button aria-label={`Raise string ${String(string)} by a semitone`} onClick={() => tune(string, 1)}>
                +
              </Button>
              <span className="shell-note" aria-hidden="true">
                {note}
              </span>
              <Button aria-label={`Lower string ${String(string)} by a semitone`} onClick={() => tune(string, -1)}>
                {"\u2212"}
              </Button>
              <span className="shell-string-number" aria-hidden="true">
                {string}
              </span>
            </div>
          ))}
      </div>
      {problem === null ? null : (
        <p role="alert" className="shell-problem">
          {problem}
        </p>
      )}
    </fieldset>
  );
}

/** The click to tap along with, and what the taps say. */
function Measuring(): ReactNode {
  const { state, commands } = useShell();
  const flash = useCalibrationFlash();
  const { taps, tapsNeeded, message } = state.calibration;
  return (
    <div className="shell-measure" role="group" aria-label="Measuring the sound delay">
      <p>Tap along with the click.</p>
      <div className="shell-measure-row">
        <span className="shell-flash" data-on={flash ? "" : undefined} aria-hidden="true" />
        {/* The pointer's own time stamp is the exact one, so a press is not waited for until its release. */}
        <Button
          kind="solid"
          large
          onPointerDown={(e) => commands.tapCalibration(e.timeStamp)}
          onKeyDown={(e) => {
            if (e.key !== " " && e.key !== "Enter") return;
            e.preventDefault();
            if (!e.repeat) commands.tapCalibration(e.timeStamp);
          }}
          onClick={(e) => e.preventDefault()}
        >
          Tap
        </Button>
      </div>
      <p>{tapsNeeded > 0 ? `${String(taps)} taps so far, ${String(tapsNeeded)} more to go.` : `${String(taps)} taps. That is enough.`}</p>
      {message === null ? null : (
        <p role="status" className="shell-problem">
          {message}
        </p>
      )}
      <div className="shell-buttons">
        <Button kind="solid" onClick={() => void commands.finishCalibration()}>
          Done
        </Button>
        <Button onClick={commands.cancelCalibration}>Cancel</Button>
      </div>
    </div>
  );
}

/** The sound delay: a number to set, and a way to measure it. */
function Delay(): ReactNode {
  const { state, commands } = useShell();
  const { calibration, settings } = state;
  // A measurement ends with the sheet, so that the click does not go on behind it.
  useEffect(() => commands.cancelCalibration, [commands]);
  return (
    <Section title="Sound">
      <Range label="Sound delay" value={settings.latencyMs} min={-300} max={300} unit="ms" disabled={calibration.running} onChange={commands.setLatency} />
      {calibration.running ? (
        <Measuring />
      ) : calibration.suggestedMs !== null ? (
        <div className="shell-measure" role="group" aria-label="Measured sound delay">
          <p>
            It measured <strong>{delayWords(calibration.suggestedMs)}</strong>.
          </p>
          <div className="shell-buttons">
            <Button kind="solid" onClick={commands.applyCalibration}>
              Use {delayWords(calibration.suggestedMs)}
            </Button>
            <Button onClick={commands.cancelCalibration}>Keep mine</Button>
          </div>
        </div>
      ) : (
        <>
          {calibration.message === null ? null : (
            <p role="alert" className="shell-problem">
              {calibration.message}
            </p>
          )}
          <Button onClick={commands.startCalibration}>Measure it by tapping</Button>
        </>
      )}
    </Section>
  );
}

/** Saving the profile to a file, and loading one back after asking. */
function Data(): ReactNode {
  const { commands } = useShell();
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (file !== null) keep.current?.focus();
  }, [file]);
  return (
    <Section title="Your data">
      <Button onClick={() => void commands.exportProfile()}>Save a copy to a file</Button>
      <FilePicker
        label="Load a saved copy"
        accept=".json,application/json"
        error={problem}
        disabled={busy || file !== null}
        onFile={(chosen) => {
          setProblem(undefined);
          setFile(chosen);
        }}
      />
      {file === null ? null : (
        <div role="group" aria-label="Replace your data?" className="shell-confirm">
          <p>{file.name} {replaceWords()}</p>
          <div className="shell-buttons">
            <Button
              kind="solid"
              onClick={() => {
                setBusy(true);
                void commands.importProfile(file).then((outcome) => {
                  setBusy(false);
                  setFile(null);
                  if (!outcome.ok) setProblem(outcome.message);
                });
              }}
            >
              Replace my data
            </Button>
            <Button ref={keep} onClick={() => setFile(null)}>
              Keep my data
            </Button>
          </div>
        </div>
      )}
    </Section>
  );
}

/** Everything of 04 section 5.5 that the session can do. */
export function Settings(): ReactNode {
  const { state, commands } = useShell();
  return (
    <div className="shell-settings">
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
      <Data />
      <Section title="Hands-free keys">
        <p>Press ? on any screen to see this list.</p>
        <KeyList map={state.keyMap} level={4} />
      </Section>
    </div>
  );
}
