import { useEffect, useState, type ReactNode } from "react";
import { Button } from "../../design";
import { Sheet } from "../../parts";
import { useCommands, useTuner, type TunerState } from "../../session";

/** How far off, in hundredths of a fret, the ends of the scale are. */
const ENDS = 50;

/** Why it cannot listen, and what to do in place of it. */
const WHY: Readonly<Record<"insecure" | "refused" | "none", string>> = {
  insecure: "The browser gives a microphone only to pages on https or on this computer, and this address is neither.",
  refused: "The browser did not allow the microphone. Allow it for this page in the browser\u2019s settings, then press Listen again.",
  none: "No microphone was found.",
};

/** What to do with the string that is heard. */
function says({ mic, says: how, at, sounding, strings }: TunerState): string {
  const note = strings.find((s) => s.string === at)?.note ?? "";
  if (how === "in") return `${note} is in tune`;
  if (how === "low") return `${note} is too low: tighten it`;
  if (how === "high") return `${note} is too high: loosen it`;
  if (mic === "asking") return "Allow the microphone";
  if (sounding !== null) return "Listens when the tone stops";
  return strings.every((s) => s.tuned) ? "All six are in tune" : "Pluck one string";
}

/** The tones first, which need nothing but ears; then the tuner that listens, for those who want it to. */
function Panel(): ReactNode {
  const state = useTuner((s) => s);
  const { tuner } = useCommands();
  // Closing it ends the tone and closes the microphone.
  useEffect(() => tuner.stop, [tuner]);
  const { mic, strings, at, sounding, cents, says: how } = state;
  const listening = mic === "on" || mic === "asking";
  const words = says(state);
  const note = strings.find((s) => s.string === sounding)?.note;
  return (
    <div className="tuner" data-part="tuner">
      <p className="tuner-says" data-part="tuner-tone">
        {note === undefined ? "Press a string to hear it" : `Match your ${note} string to this`}
      </p>
      <div className="tuner-strings" role="group" aria-label="Strings, thickest first: press one to hear it">
        {strings.map((s, i) => (
          <button
            key={s.string}
            type="button"
            className="op-button op-command tuner-string"
            data-control="command"
            data-at={s.string === at ? "" : undefined}
            aria-label={`String ${String(s.string)}, ${s.note}${s.string === sounding ? ", sounding" : ""}${s.tuned ? ", in tune" : ""}`}
            onClick={() => tuner.play(s.string)}
          >
            <span className="tuner-note">{s.note}</span>
            <span className="tuner-which">{s.tuned ? "\u2713" : i === 0 ? "thick" : i === strings.length - 1 ? "thin" : s.string}</span>
          </button>
        ))}
      </div>
      <div className="tuner-stop">
        <Button aria-disabled={sounding === null ? true : undefined} onClick={() => (sounding === null ? undefined : tuner.play(sounding))}>
          Stop the tone
        </Button>
        <p className="tuner-why">It plays until you stop it. No microphone needed.</p>
      </div>
      <section className="tuner-listen" aria-label="Let it listen">
        <h3>Or let it listen</h3>
        <Button aria-disabled={mic === "asking" ? true : undefined} onClick={() => (mic === "on" ? tuner.stop() : void tuner.listen())}>
          {mic === "on" ? "Stop listening" : "Listen to my guitar"}
        </Button>
        {listening ? (
          <>
            <p className="tuner-says" data-part="tuner-says">
              {words}
            </p>
            {/* Said when it settles on something else, and not for every step of the needle. */}
            <p className="op-hidden" role="status">
              {words}
            </p>
            <div className="tuner-scale" data-how={how ?? undefined} aria-hidden="true">
              <span className="tuner-middle" />
              {cents === null ? null : <span className="tuner-needle" style={{ left: `${String(50 + Math.max(-ENDS, Math.min(ENDS, cents)))}%` }} />}
            </div>
            <p className="tuner-ends" aria-hidden="true">
              <span>Too low</span>
              <span>In tune</span>
              <span>Too high</span>
            </p>
          </>
        ) : null}
        {mic === "insecure" || mic === "refused" || mic === "none" ? (
          <p className="tuner-why" role="alert">
            {`${WHY[mic]} The tones above work without it.`}
          </p>
        ) : (
          <p className="tuner-why">This one asks for the microphone; nothing is recorded. An electric guitar that is not plugged in is too quiet for most microphones: plug it into this computer, or use the tones.</p>
        )}
      </section>
    </div>
  );
}

/** The way to the tuner, which is a sheet over any page that has one. */
export function TunerButton(): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button aria-haspopup="dialog" data-part="open-tuner" onClick={() => setOpen(true)}>
        Tuner
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Tuner">
        <Panel />
      </Sheet>
    </>
  );
}

