import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useRuntimeSelector, type Runtime } from "../transport";
import { getAudio } from "../session/host/audioEngine";
import { devState } from "./devHooks";

/** Click tempo of the calibration (the runtime's default). */
const BPM = 90;
/** Taps needed before the offset can be measured. */
const MIN_TAPS = 8;

type Result = { measured: number; spread: number; suggested: number | undefined; used: number } | { error: string };

/** Where focus goes after a state change, once the element exists. */
type FocusTarget = "tap" | "start" | "result";

/**
 * Latency calibration: the runtime plays a steady click, the owner taps along
 * (Tap button or Space), and after at least eight taps Finish shows the
 * measured offset and spread with an Apply button. While calibrating a block
 * is filled on each click, to film against the speaker.
 *
 * A result belongs to the runtime that measured it: the page remounts this
 * panel (a `key`) when the runtime changes, which drops the count and the
 * result.
 */
export function Calibration({ runtime, announce }: { runtime: Runtime; announce(text: string): void }) {
  const calibrating = useRuntimeSelector(runtime, (s) => s.calibrating);
  const flash = useRuntimeSelector(runtime, (s) => s.flash);
  const [taps, setTaps] = useState(0);
  const [result, setResult] = useState<Result | undefined>(undefined);
  const tapsRef = useRef(0);
  const startButton = useRef<HTMLButtonElement>(null);
  const tapButton = useRef<HTMLButtonElement>(null);
  const resultBox = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<FocusTarget | null>(null);

  // A button that is replaced when the state changes would drop focus with it: put it where the next action is.
  useEffect(() => {
    const want = pendingFocus.current;
    if (want === null) return;
    const el = want === "tap" ? tapButton.current : want === "start" ? startButton.current : resultBox.current;
    if (el === null) return; // not rendered yet: try again after the next render
    pendingFocus.current = null;
    el.focus();
  });

  const counted = (): void => {
    tapsRef.current += 1;
    setTaps(tapsRef.current);
    // Announced once per run, as the count passes the threshold (never per tap).
    if (tapsRef.current === MIN_TAPS) announce(`${MIN_TAPS} taps recorded, you can finish the calibration`);
  };
  /** A tap at a known context time (the dev hook). */
  const tapAt = (contextTime: number): void => {
    runtime.tap(contextTime);
    counted();
  };
  const lastTapMs = useRef(-Infinity);
  /** A tap from a DOM event: the runtime maps `event.timeStamp` to the audio clock. */
  const tapNow = (eventTimeStamp: number): void => {
    // One physical tap can arrive as a key or pointer event and then as a click: count it once.
    if (eventTimeStamp - lastTapMs.current < 120) return;
    lastTapMs.current = eventTimeStamp;
    runtime.tapAt(eventTimeStamp);
    counted();
  };

  // The dev hook taps through the same code.
  useEffect(() => {
    if (!calibrating) return;
    devState.calibration = { tap: tapAt };
    return () => {
      devState.calibration = undefined;
      devState.recording = false;
    };
  }, [calibrating]);

  // Space taps while calibrating, except where it already means something (a button, a field).
  useEffect(() => {
    if (!calibrating) return;
    const onKey = (e: globalThis.KeyboardEvent): void => {
      if (e.code !== "Space" || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t !== null && /^(BUTTON|INPUT|SELECT|TEXTAREA|A)$/.test(t.tagName)) return;
      e.preventDefault();
      tapNow(e.timeStamp);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [calibrating]);

  const start = (): void => {
    void getAudio().ctx.resume().catch(() => undefined);
    tapsRef.current = 0;
    lastTapMs.current = -Infinity;
    setTaps(0);
    setResult(undefined);
    devState.clicks = [];
    devState.recording = true;
    runtime.startCalibration({ bpm: BPM });
    pendingFocus.current = "tap";
    announce("Calibration started");
  };

  const finish = (): void => {
    const r = runtime.finishCalibration();
    if (!r.calibration.ok) {
      setResult({ error: `Could not measure: ${r.calibration.reason}` });
    } else {
      setResult({
        measured: r.calibration.offsetMs,
        spread: r.calibration.spreadMs,
        used: r.calibration.used,
        suggested: r.suggestedOffsetMs === undefined ? undefined : Math.round(r.suggestedOffsetMs),
      });
    }
    pendingFocus.current = "result";
    announce("Calibration finished");
  };

  const cancel = (): void => {
    runtime.cancelCalibration();
    setResult(undefined);
    pendingFocus.current = "start";
    announce("Calibration cancelled");
  };

  const onTapKey = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      if (!e.repeat) tapNow(e.timeStamp);
    }
  };
  // A key's release can click a button (Space does, in some browsers): the tap was counted on key down.
  const onTapKeyUp = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (e.key === " " || e.key === "Enter") e.preventDefault();
  };
  const onTapPointer = (e: PointerEvent<HTMLButtonElement>): void => tapNow(e.timeStamp);

  return (
    <fieldset>
      <legend>Latency calibration</legend>
      <p>Start the click, tap along with it (the Tap button or the Space key), then finish after at least {MIN_TAPS} taps.</p>
      {calibrating ? (
        <>
          <div
            data-testid="flash"
            data-on={String(flash)}
            aria-hidden="true"
            style={{ width: 160, height: 60, border: "2px solid black", background: flash ? "black" : "white" }}
          />
          <p>
            <button
              ref={tapButton}
              type="button"
              onPointerDown={onTapPointer}
              onKeyDown={onTapKey}
              onKeyUp={onTapKeyUp}
              onClick={(e) => {
                // A click with no pointer or key before it (assistive technology).
                if (e.detail === 0) tapNow(e.timeStamp);
              }}
              style={{ width: 240, height: 120, fontSize: "2em" }}
            >
              Tap
            </button>{" "}
            Taps: <span data-field="cal-taps">{taps}</span>
          </p>
          <button type="button" disabled={taps < MIN_TAPS} onClick={finish}>
            Finish calibration
          </button>{" "}
          <button type="button" onClick={cancel}>
            Cancel calibration
          </button>
        </>
      ) : (
        <button ref={startButton} type="button" onClick={start}>
          Start calibration
        </button>
      )}
      {result === undefined ? null : (
        <div ref={resultBox} tabIndex={-1} data-testid="cal-result">
          {"error" in result ? (
            <p role="alert">{result.error}</p>
          ) : (
            <p>
              Measured offset <span data-field="cal-measured">{result.measured.toFixed(1)}</span> ms, spread{" "}
              <span data-field="cal-spread">{result.spread.toFixed(1)}</span> ms over {result.used} taps. Suggested latency offset{" "}
              <span data-field="cal-suggested">{result.suggested === undefined ? "none" : result.suggested}</span> ms.{" "}
              {result.suggested === undefined ? null : (
                <button
                  type="button"
                  onClick={() => {
                    runtime.setLatencyOffsetMs(result.suggested ?? 0);
                    announce(`Latency offset set to ${result.suggested} ms`);
                  }}
                >
                  Apply offset
                </button>
              )}
            </p>
          )}
        </div>
      )}
    </fieldset>
  );
}
