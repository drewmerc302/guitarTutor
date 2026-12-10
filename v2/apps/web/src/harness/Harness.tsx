import type { BendDepiction, ColorBy, ImportFailure, ImportReport, MarkerSettings } from "@gt/contracts";
import { contextVM, importVM } from "@gt/viewmodels";
import { useCallback, useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { createRuntime, browserRuntimeDeps, type Runtime, type RuntimeSettings } from "../transport";
import { getAudio } from "./audioEngine";
import { Calibration } from "./Calibration";
import { GateHControls, LatencyOffset, TransportControls } from "./Controls";
import { devState, injectedWorkerFactory } from "./devHooks";
import { FIXTURE_NAMES, loadFixtureBytes } from "./fixtures";
import { createImportHost, type ImportHost, type WorkerLike } from "./importHost";
import type { PreparedPiece } from "./protocol";
import { NeckView, Readouts, RibbonView } from "./Views";

const ACCEPT = ".gp3,.gp4,.gp5,.gpx,.gp,.musicxml,.xml,.mxl,.atex,.alphatex";

const hidden = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
} as const;

function createWorker(): WorkerLike {
  const injected = injectedWorkerFactory();
  if (injected !== undefined) return injected();
  return new Worker(new URL("./worker/importWorker.ts", import.meta.url), { type: "module" }) as unknown as WorkerLike;
}

interface Loaded {
  fileName: string;
  report: ImportReport;
  importMs: number;
}

interface Failure {
  reason: ImportFailure | "prepare-failed";
  detail: string;
}

/** A piece being played; `id` changes with every prepare so the player starts fresh. */
interface Piece {
  id: number;
  prepared: PreparedPiece;
}

/** The runtime for a piece (or an empty bar, for calibration), kept across pieces' settings. */
function useRuntime(piece: Piece | null): Runtime | null {
  const [runtime, setRuntime] = useState<Runtime | null>(null);
  const settings = useRef<Partial<RuntimeSettings>>({});
  useEffect(() => {
    const audio = getAudio();
    const rt = createRuntime(browserRuntimeDeps(audio.ctx, audio.sink), piece?.prepared, settings.current);
    devState.runtime = rt;
    setRuntime(rt);
    return () => {
      settings.current = rt.getSnapshot().settings;
      rt.dispose();
      if (devState.runtime === rt) devState.runtime = undefined;
    };
  }, [piece]);
  return runtime;
}

/** The import harness page (Gate H): choose a file, read the report, pick a track, play. */
export function Harness() {
  const host = useRef<ImportHost | null>(null);
  if (host.current === null) host.current = createImportHost({ createWorker });
  const sequence = useRef(0);

  const [status, setStatus] = useState<"idle" | "reading" | "done" | "failed">("idle");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [trackId, setTrackId] = useState<string | null>(null);
  const [piece, setPiece] = useState<Piece | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [fixture, setFixture] = useState<string>(FIXTURE_NAMES[0]);
  const [depiction, setDepiction] = useState<BendDepiction>("across");
  const [colorBy, setColorBy] = useState<ColorBy>("finger");
  const [deflection, setDeflection] = useState(0.5);
  const [dragging, setDragging] = useState(false);

  const announce = useCallback((text: string) => setAnnouncement(text), []);
  const runtime = useRuntime(piece);

  useEffect(() => {
    const h = host.current;
    return () => h?.dispose();
  }, []);

  const prepare = useCallback(
    async (id: string): Promise<void> => {
      const mine = ++sequence.current;
      setPreparing(true);
      const outcome = await (host.current as ImportHost).prepare(id);
      if (mine !== sequence.current || (!outcome.ok && outcome.reason === "cancelled")) return;
      setPreparing(false);
      if (outcome.ok) {
        setFailure(null);
        setPiece({ id: mine, prepared: outcome.prepared });
        announce("Track ready");
      } else {
        setPiece(null);
        setFailure({ reason: outcome.reason as Failure["reason"], detail: outcome.detail });
        announce("The track could not be prepared");
      }
    },
    [announce],
  );

  const load = useCallback(
    async (bytes: Uint8Array, fileName: string): Promise<void> => {
      const mine = ++sequence.current;
      // Nothing of the previous file survives a new choice.
      setStatus("reading");
      setLoaded(null);
      setFailure(null);
      setPiece(null);
      setTrackId(null);
      setPreparing(false);
      announce(`Reading ${fileName}`);
      const outcome = await (host.current as ImportHost).importFile(bytes, fileName);
      if (mine !== sequence.current || (!outcome.ok && outcome.reason === "cancelled")) return;
      if (!outcome.ok) {
        setStatus("failed");
        setFailure({ reason: outcome.reason as ImportFailure, detail: outcome.detail });
        announce(`Import failed: ${outcome.reason}`);
        return;
      }
      setStatus("done");
      setLoaded({ fileName, report: outcome.report, importMs: outcome.ms });
      announce(`Loaded ${fileName}, ${outcome.report.tracks.length} tracks`);
      const first = outcome.report.defaultTrackId;
      setTrackId(first);
      if (first !== null) await prepare(first);
    },
    [announce, prepare],
  );

  const loadFile = useCallback(
    async (file: File): Promise<void> => {
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await file.arrayBuffer());
      } catch {
        setStatus("failed");
        setLoaded(null);
        setPiece(null);
        setFailure({ reason: "corrupt-file", detail: "the file could not be read" });
        return;
      }
      await load(bytes, file.name);
    },
    [load],
  );

  const vm = importVM({ status, report: loaded?.report ?? null, failure: failure?.reason === "prepare-failed" ? null : (failure?.reason ?? null), selectedTrackId: trackId });
  const summary = loaded?.report.tracks.find((t) => t.id === trackId);
  const context = piece !== null && summary !== undefined ? contextVM(piece.prepared.key, piece.prepared.timeline.instrument, "track") : null;

  const settings: MarkerSettings = { depiction, labels: "degree", colorBy, acrossPerSemitone: deflection };

  const onDrop = (e: DragEvent<HTMLDivElement>): void => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file !== undefined) void loadFile(file);
  };

  const onPlayerKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (runtime === null || runtime.getSnapshot().settings.mode !== "step") return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      runtime.step("forward");
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      runtime.step("back");
    }
  };

  return (
    <section>
      <h2>Import harness</h2>
      <div role="status" aria-live="polite" style={hidden}>
        {announcement}
      </div>

      <section aria-labelledby="file-heading">
        <h3 id="file-heading">Score file</h3>
        <label>
          Score file{" "}
          <input
            type="file"
            accept={ACCEPT}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file !== undefined) void loadFile(file);
              e.target.value = "";
            }}
          />
        </label>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          style={{ border: "2px dashed gray", padding: 12, margin: "8px 0", background: dragging ? "#eee" : "transparent" }}
        >
          Or drop a Guitar Pro, MusicXML or alphaTex file here.
        </div>
        <label>
          Built-in fixture{" "}
          <select value={fixture} onChange={(e) => setFixture(e.target.value)}>
            {FIXTURE_NAMES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>{" "}
        <button
          type="button"
          onClick={() => {
            void (async () => {
              const bytes = await loadFixtureBytes(fixture);
              if (bytes !== undefined) await load(bytes, `${fixture}.atex`);
            })();
          }}
        >
          Load fixture
        </button>
      </section>

      <section aria-labelledby="report-heading">
        <h3 id="report-heading">Import report</h3>
        {status === "reading" ? <p>{vm.message}</p> : null}
        {failure !== null ? (
          <p role="alert" data-testid="import-failure">
            Import failed: <strong>{failure.reason}</strong>. {failure.reason === "prepare-failed" ? "" : `${vm.message ?? ""} `}
            {failure.detail}
          </p>
        ) : null}
        {loaded !== null ? (
          <div data-testid="import-report">
            <p>
              {loaded.fileName}: format <span data-field="format">{loaded.report.format}</span>, imported in{" "}
              <span data-testid="import-ms">{loaded.importMs.toFixed(1)} ms</span>. {vm.message ?? "No issues."}
            </p>
            <table>
              <caption>Tracks</caption>
              <thead>
                <tr>
                  <th>Track</th>
                  <th>Strings</th>
                  <th>Tuning</th>
                  <th>Capo</th>
                  <th>Notes</th>
                  <th>Confidence</th>
                </tr>
              </thead>
              <tbody>
                {loaded.report.tracks.map((t) => (
                  <tr key={t.id} data-testid="track-row">
                    <td>
                      {t.name}
                      {t.id === loaded.report.defaultTrackId ? " (default)" : ""}
                      {t.isPercussion ? " (percussion)" : ""}
                    </td>
                    <td>{t.strings}</td>
                    <td>{t.tuning.join(" ")}</td>
                    <td>{t.capo}</td>
                    <td>{t.noteCount}</td>
                    <td>
                      sequence {t.confidence.sequence.toFixed(2)}, timing {t.confidence.timing.toFixed(2)}, articulation{" "}
                      {t.confidence.articulation.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {loaded.report.issues.length === 0 ? null : (
              <ul aria-label="Issues">
                {loaded.report.issues.map((i, k) => (
                  <li key={k}>
                    {i.severity} {i.code}
                    {i.where?.bar === undefined ? "" : `, bar ${i.where.bar + 1}`}: {i.message}
                  </li>
                ))}
              </ul>
            )}
            {vm.tracks.length === 0 ? (
              <p>The file has no playable track.</p>
            ) : (
              <label>
                Track{" "}
                <select
                  value={trackId ?? ""}
                  onChange={(e) => {
                    setTrackId(e.target.value);
                    announce("Track changed");
                    void prepare(e.target.value);
                  }}
                >
                  {vm.tracks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                      {t.isDefault ? " (default)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {summary === undefined ? null : (
              <dl aria-label="Instrument">
                <div>
                  <dt>Tuning, string 1 to {summary.strings} (MIDI)</dt>
                  <dd data-field="tuning">{summary.tuning.join(" ")}</dd>
                </div>
                <div>
                  <dt>Capo</dt>
                  <dd data-field="capo">{summary.capo}</dd>
                </div>
                <div>
                  <dt>Strings</dt>
                  <dd data-field="strings">{summary.strings}</dd>
                </div>
                <div>
                  <dt>Tuning name</dt>
                  <dd data-field="tuning-name">{context?.tuningLabel ?? (preparing ? "preparing" : "")}</dd>
                </div>
                <div>
                  <dt>Key</dt>
                  <dd data-field="key">{context?.keyLabel ?? (preparing ? "preparing" : "")}</dd>
                </div>
              </dl>
            )}
          </div>
        ) : null}
      </section>

      {runtime === null ? null : (
        <section aria-labelledby="player-heading">
          <h3 id="player-heading">Player</h3>
          {piece === null ? <p>No piece loaded. Calibration works without one.</p> : null}
          {piece === null ? null : <Readouts runtime={runtime} piece={piece.prepared} />}
          {piece === null ? null : (
            // The arrow keys step while this region has focus and step mode is on: a custom keyboard
            // widget, which is what role "application" is for (jsx-a11y does not count it as interactive).
            // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex
            <div data-testid="player" role="application" aria-label="Player" tabIndex={0} onKeyDown={onPlayerKey}>
              <NeckView runtime={runtime} piece={piece.prepared} settings={settings} />
              <RibbonView runtime={runtime} piece={piece.prepared} />
            </div>
          )}
          <TransportControls runtime={runtime} barCount={piece?.prepared.timeline.bars.length ?? 1} announce={announce} hasPiece={piece !== null} />
          <GateHControls
            runtime={runtime}
            depiction={depiction}
            onDepiction={setDepiction}
            colorBy={colorBy}
            onColorBy={setColorBy}
            deflection={deflection}
            onDeflection={setDeflection}
          />
          <LatencyOffset runtime={runtime} />
          <Calibration runtime={runtime} announce={announce} />
        </section>
      )}
    </section>
  );
}
