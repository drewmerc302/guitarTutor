import type { BendDepiction, CameraPolicy, ColorBy, CountInBars, Lookahead } from "@gt/contracts";
import { useId, useState, type ReactNode } from "react";
import type { NeckStyle } from "../app/router";
import { LATENCY_OFFSET_MAX_MS, LATENCY_OFFSET_MIN_MS } from "../audio";
import { useRuntimeSelector, type Runtime } from "../transport";
import { getAudio } from "../session/host/audioEngine";

interface RadioGroupProps<T extends string | number> {
  legend: string;
  name: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange(value: T): void;
}

/** A labelled radio group (a fieldset with a legend). */
export function RadioGroup<T extends string | number>({ legend, name, options, value, onChange }: RadioGroupProps<T>) {
  return (
    <fieldset>
      <legend>{legend}</legend>
      {options.map((o) => (
        <label key={String(o.value)}>
          <input type="radio" name={name} checked={o.value === value} onChange={() => onChange(o.value)} /> {o.label}
        </label>
      ))}
    </fieldset>
  );
}

/** Steps the runtime and announces where it landed ("Bar N, beat M"), for the buttons and the arrow keys alike. */
export function stepAndAnnounce(runtime: Runtime, direction: "forward" | "back", announce: (text: string) => void): void {
  runtime.step(direction);
  const { bar, beat } = runtime.getSnapshot().position; // a step shows its result at once
  announce(`Bar ${bar + 1}, beat ${Math.max(1, Math.floor(beat + 1e-6))}`);
}

interface PlayerControlsProps {
  runtime: Runtime;
  /** Bars in the piece (the loop inputs' maximum). */
  barCount: number;
  announce(text: string): void;
  /** True when a piece is loaded: the transport controls need one. */
  hasPiece: boolean;
}

const SPEEDS = [
  { value: 0.25, label: "25%" },
  { value: 0.5, label: "50%" },
  { value: 0.75, label: "75%" },
  { value: 1, label: "100%" },
] as const;

/** Transport controls: play, stop, speed, loop, step mode, count-in and clicks. */
export function TransportControls({ runtime, barCount, announce, hasPiece }: PlayerControlsProps) {
  const playing = useRuntimeSelector(runtime, (s) => s.playing);
  const speed = useRuntimeSelector(runtime, (s) => s.settings.speed);
  const mode = useRuntimeSelector(runtime, (s) => s.settings.mode);
  const countIn = useRuntimeSelector(runtime, (s) => s.settings.countIn);
  const clicks = useRuntimeSelector(runtime, (s) => s.settings.clicks);
  const loopOn = useRuntimeSelector(runtime, (s) => s.transport.loop !== undefined);
  // The page remounts this panel for each piece (a `key`), so the defaults follow the loaded piece: bars 1 to 2, or 1 to 1 for a one-bar piece.
  const [from, setFrom] = useState("1");
  const [to, setTo] = useState(String(Math.min(2, Math.max(1, barCount))));
  const loopMessage = useId();

  /** Both bars given and the loop ends before it starts. */
  const backwards = (fromText: string, toText: string): boolean =>
    fromText !== "" && toText !== "" && Number.isFinite(Number(fromText)) && Number.isFinite(Number(toText)) && Number(fromText) > Number(toText);
  const invalid = backwards(from, to);

  const applyLoop = (fromText: string, toText: string): void => {
    const a = Number(fromText);
    const b = Number(toText);
    if (Number.isFinite(a) && Number.isFinite(b) && fromText !== "" && toText !== "" && !backwards(fromText, toText)) runtime.setLoop({ fromBar: a - 1, toBar: b - 1 });
  };

  return (
    <section aria-labelledby="transport-heading">
      <h3 id="transport-heading">Transport</h3>
      <div>
        <button
          type="button"
          disabled={!hasPiece}
          onClick={() => {
            if (playing) runtime.pause();
            else {
              // Resume inside the gesture, then start.
              void getAudio()
                .ctx.resume()
                .catch(() => undefined)
                .then(() => runtime.play());
            }
          }}
        >
          {playing ? "Pause" : "Play"}
        </button>{" "}
        <button
          type="button"
          disabled={!hasPiece}
          onClick={() => {
            // Stop is pause and rewind: the transport stays stopped at the start.
            runtime.pause();
            runtime.seek({ kind: "tick", tick: 0 });
          }}
        >
          Stop
        </button>
      </div>
      <RadioGroup legend="Speed" name="speed" options={SPEEDS} value={speed} onChange={(v) => runtime.setSpeed(v)} />
      <fieldset>
        <legend>Looping</legend>
        <label>
          <input
            type="checkbox"
            checked={loopOn}
            disabled={!hasPiece}
            onChange={(e) => {
              if (e.target.checked) applyLoop(from, to);
              else runtime.setLoop(null);
              announce(e.target.checked ? `Loop on, bars ${from} to ${to}` : "Loop off");
            }}
          />{" "}
          Loop
        </label>{" "}
        <label>
          Loop from bar{" "}
          <input
            type="number"
            min={1}
            max={Math.max(1, barCount)}
            value={from}
            disabled={!hasPiece}
            aria-invalid={invalid}
            aria-describedby={invalid ? loopMessage : undefined}
            onChange={(e) => {
              setFrom(e.target.value);
              if (loopOn) applyLoop(e.target.value, to);
            }}
          />
        </label>{" "}
        <label>
          Loop to bar{" "}
          <input
            type="number"
            min={1}
            max={Math.max(1, barCount)}
            value={to}
            disabled={!hasPiece}
            aria-invalid={invalid}
            aria-describedby={invalid ? loopMessage : undefined}
            onChange={(e) => {
              setTo(e.target.value);
              if (loopOn) applyLoop(from, e.target.value);
            }}
          />
        </label>
        {invalid ? <p id={loopMessage}>The loop must start at or before its end bar.</p> : null}
      </fieldset>
      <fieldset>
        <legend>Stepping</legend>
        <label>
          <input
            type="checkbox"
            checked={mode === "step"}
            disabled={!hasPiece}
            onChange={(e) => {
              runtime.setMode(e.target.checked ? "step" : "metric");
              announce(e.target.checked ? "Step mode on" : "Step mode off, metric clock");
            }}
          />{" "}
          Step mode
        </label>{" "}
        <button type="button" disabled={!hasPiece} onClick={() => stepAndAnnounce(runtime, "back", announce)}>
          Step back
        </button>{" "}
        <button type="button" disabled={!hasPiece} onClick={() => stepAndAnnounce(runtime, "forward", announce)}>
          Step forward
        </button>
      </fieldset>
      <RadioGroup
        legend="Count-in bars"
        name="count-in"
        options={[
          { value: 0, label: "Off" },
          { value: 1, label: "1" },
          { value: 2, label: "2" },
        ]}
        value={countIn}
        onChange={(v) => runtime.setCountIn(v as CountInBars)}
      />
      <label>
        <input type="checkbox" checked={clicks} disabled={!hasPiece} onChange={(e) => runtime.setClicks(e.target.checked)} /> Metronome clicks
      </label>
    </section>
  );
}

interface GateHProps {
  runtime: Runtime;
  neckStyle: NeckStyle;
  onNeckStyle(v: NeckStyle): void;
  depiction: BendDepiction;
  onDepiction(v: BendDepiction): void;
  colorBy: ColorBy;
  onColorBy(v: ColorBy): void;
  deflection: number;
  onDeflection(v: number): void;
}

const DEFLECTION_MIN = 0.1;
const DEFLECTION_MAX = 1.5;

/** The Gate H switches. */
export function GateHControls({ runtime, neckStyle, onNeckStyle, depiction, onDepiction, colorBy, onColorBy, deflection, onDeflection }: GateHProps) {
  const lookahead = useRuntimeSelector(runtime, (s) => s.settings.lookahead);
  const camera = useRuntimeSelector(runtime, (s) => s.settings.camera);
  const [text, setText] = useState(String(deflection));
  const set = (raw: string): void => {
    setText(raw);
    const v = Number(raw);
    if (raw !== "" && Number.isFinite(v) && v >= DEFLECTION_MIN && v <= DEFLECTION_MAX) onDeflection(v);
  };
  return (
    <section aria-labelledby="gate-h-heading">
      <h3 id="gate-h-heading">Gate H switches</h3>
      <RadioGroup
        legend="Neck style"
        name="neck-style"
        options={[
          { value: "wireframe", label: "wireframe" },
          { value: "overprint", label: "overprint" },
        ]}
        value={neckStyle}
        onChange={onNeckStyle}
      />
      <RadioGroup
        legend="Bend depiction"
        name="depiction"
        options={[
          { value: "across", label: "across" },
          { value: "along", label: "along" },
        ]}
        value={depiction}
        onChange={onDepiction}
      />
      <RadioGroup
        legend="Lookahead"
        name="lookahead"
        options={[
          { value: "off", label: "off" },
          { value: "next", label: "next" },
          { value: "bar", label: "bar" },
        ]}
        value={lookahead}
        onChange={(v: Lookahead) => runtime.setLookahead(v)}
      />
      <RadioGroup
        legend="Sounding-note colour"
        name="color"
        options={[
          { value: "finger", label: "finger" },
          { value: "role", label: "role" },
        ]}
        value={colorBy === "role" ? "role" : "finger"}
        onChange={onColorBy}
      />
      <RadioGroup
        legend="Camera"
        name="camera"
        options={[
          { value: "follow", label: "follow" },
          { value: "full", label: "full" },
        ]}
        value={camera}
        onChange={(v: CameraPolicy) => runtime.setCamera(v)}
      />
      <fieldset>
        <legend>Deflection of an across bend</legend>
        <label>
          Deflection constant (string spacings per semitone){" "}
          <input type="number" min={DEFLECTION_MIN} max={DEFLECTION_MAX} step={0.05} value={text} onChange={(e) => set(e.target.value)} />
        </label>{" "}
        <label>
          Deflection constant slider{" "}
          <input type="range" min={DEFLECTION_MIN} max={DEFLECTION_MAX} step={0.05} value={deflection} onChange={(e) => set(e.target.value)} />
        </label>{" "}
        Current: <span data-readout="deflection">{deflection.toFixed(2)}</span>
      </fieldset>
    </section>
  );
}

/** The latency offset control. */
export function LatencyOffset({ runtime }: { runtime: Runtime }) {
  const offset = useRuntimeSelector(runtime, (s) => s.settings.latencyOffsetMs);
  const change = (raw: string): void => {
    const v = Number(raw);
    if (raw !== "" && Number.isFinite(v)) runtime.setLatencyOffsetMs(v);
  };
  return (
    <fieldset>
      <legend>Latency offset</legend>
      <label>
        Latency offset (ms){" "}
        <input type="number" min={LATENCY_OFFSET_MIN_MS} max={LATENCY_OFFSET_MAX_MS} step={1} value={offset} onChange={(e) => change(e.target.value)} />
      </label>{" "}
      <label>
        Latency offset slider{" "}
        <input type="range" min={LATENCY_OFFSET_MIN_MS} max={LATENCY_OFFSET_MAX_MS} step={1} value={offset} onChange={(e) => change(e.target.value)} />
      </label>
    </fieldset>
  );
}

/** A section with a heading, used by the page. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      {children}
    </section>
  );
}
