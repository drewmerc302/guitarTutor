import type { BendDepiction, ColorBy, ImportFailure, ImportReport, MarkerSettings } from "@gt/contracts";
import { contextVM, importVM } from "@gt/viewmodels";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type DragEvent, type KeyboardEvent } from "react";
import { harnessHash, navigate, useRoute, type NeckStyle } from "../app/router";
import { createRuntime, browserRuntimeDeps, type Runtime, type RuntimeSettings } from "../transport";
import { getAudio, sampleStatus, subscribeSampleStatus } from "../session/host/audioEngine";
import { Boundary } from "./Boundary";
import { Calibration } from "./Calibration";
import { GateHControls, LatencyOffset, TransportControls, stepAndAnnounce } from "./Controls";
import { devState, injectedWorkerFactory, observedSink } from "./devHooks";
import { FIXTURE_NAMES, loadFixtureBytes } from "./fixtures";
import { createImportHost, type ImportHost, type WorkerLike } from "../session/host/importHost";
import { DETAIL_MAX_CHARS, MAX_FILE_BYTES, NAME_MAX_CHARS, clipText, type PrepareFailure, type PreparedPiece } from "../session/host/protocol";
import { NeckView, OverprintView, Readouts, RibbonView } from "./Views";

const ACCEPT = ".gp3,.gp4,.gp5,.gpx,.gp,.musicxml,.xml,.mxl,.atex,.alphatex";

/** A status message is cleared, then set this long after, so the same message twice in a row is read out twice. */
const ANNOUNCE_DELAY_MS = 50;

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
  return new Worker(new URL("../session/host/worker/importWorker.ts", import.meta.url), { type: "module" }) as unknown as WorkerLike;
}

interface Loaded {
  fileName: string;
  report: ImportReport;
  importMs: number;
}

/** Why nothing is playing. `import`: the worker refused the file or died; `read`: the page could not read it; `prepare`: a track could not be made ready. */
type Failure =
  | { phase: "import"; reason: ImportFailure; detail: string }
  | { phase: "read"; reason: "read-failed"; detail: string }
  | { phase: "prepare"; reason: ImportFailure | PrepareFailure; detail: string };

/** A piece being played; `id` changes with every prepare so the player starts fresh. */
interface Piece {
  id: number;
  prepared: PreparedPiece;
}

/** A runtime and the piece it was built for, kept together: the views are only ever given a pair, so a frame is never drawn on another piece's instrument. */
interface Bound {
  runtime: Runtime;
  piece: Piece | null;
  /** Changes with every runtime; panels that hold per-runtime state are remounted on it. */
  serial: number;
  /** The `epoch` the runtime was built in. */
  epoch: number;
}

/**
 * The runtime for a piece (or for an empty bar, for calibration), kept across
 * pieces' settings. `epoch` builds a fresh one for the same piece (after the
 * error boundary disposed it).
 */
function useRuntime(piece: Piece | null, epoch: number, onBuildError: (message: string) => void): Bound | null {
  const [bound, setBound] = useState<Bound | null>(null);
  const settings = useRef<Partial<RuntimeSettings>>({});
  const serial = useRef(0);
  const reportBuildError = useRef(onBuildError);
  reportBuildError.current = onBuildError;
  useEffect(() => {
    const audio = getAudio();
    const deps = browserRuntimeDeps(audio.ctx, observedSink(audio.sink));
    // This effect is outside the error boundary: a piece that passed the reply check but cannot be played
    // (a malformed event deep in the timeline) is reported as a failed prepare, and the empty runtime is used.
    let rt: Runtime;
    let builtFor = piece;
    try {
      rt = createRuntime(deps, piece?.prepared, settings.current);
    } catch (e) {
      rt = createRuntime(deps, undefined, settings.current);
      builtFor = null;
      reportBuildError.current(e instanceof Error ? e.message : String(e));
    }
    devState.runtime = rt;
    serial.current += 1;
    setBound({ runtime: rt, piece: builtFor, serial: serial.current, epoch });
    return () => {
      try {
        settings.current = rt.getSnapshot().settings;
      } catch {
        // A runtime that cannot be read any more is still disposed below; its settings are not carried over.
      }
      rt.dispose();
      if (devState.runtime === rt) devState.runtime = undefined;
    };
  }, [piece, epoch]);
  // A runtime of an earlier epoch was disposed (the page was reset): it is not handed out while its replacement is built.
  return bound !== null && bound.epoch === epoch ? bound : null;
}

/** One line saying which sounds are playing. */
function SamplesLine() {
  const status = useSyncExternalStore(subscribeSampleStatus, sampleStatus, sampleStatus);
  return (
    <p>
      {status === "loaded"
        ? "Samples: generated set loaded"
        : status === "fallback"
          ? "Samples: synthesized fallback"
          : "Samples: synthesized set while the generated set loads"}
    </p>
  );
}

/** The import harness page (Gate H): choose a file, read the report, pick a track, play. */
export function Harness() {
  const host = useRef<ImportHost | null>(null);
  if (host.current === null) host.current = createImportHost({ createWorker });
  const sequence = useRef(0);
  const announceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hintId = useId();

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
  const [epoch, setEpoch] = useState(0);
  const route = useRoute();
  const neckStyle: NeckStyle = route.kind === "harness" ? route.neck : "wireframe";

  const announce = useCallback((text: string) => {
    clearTimeout(announceTimer.current);
    setAnnouncement("");
    announceTimer.current = setTimeout(() => setAnnouncement(text), ANNOUNCE_DELAY_MS);
  }, []);
  const onBuildError = useCallback((message: string): void => {
    setPiece(null);
    setFailure({ phase: "prepare", reason: "prepare-failed", detail: clipText(`the prepared track cannot be played: ${message}`, DETAIL_MAX_CHARS) });
  }, []);
  const bound = useRuntime(piece, epoch, onBuildError);
  const latest = useRef(bound);
  useEffect(() => {
    latest.current = bound;
  });

  useEffect(() => {
    const h = host.current;
    return () => {
      h?.dispose();
      clearTimeout(announceTimer.current);
    };
  }, []);

  /** Ends a failed attempt: nothing of the file survives. */
  const fail = useCallback((f: Failure): void => {
    setStatus("failed");
    setLoaded(null);
    setPiece(null);
    setTrackId(null);
    setPreparing(false);
    setFailure(f);
  }, []);

  /** Starts a new file: supersedes whatever was pending (the host and every continuation), and clears what the previous file left. */
  const begin = useCallback(
    (name: string): number => {
      const mine = ++sequence.current;
      (host.current as ImportHost).cancel();
      setStatus("reading");
      setLoaded(null);
      setFailure(null);
      setPiece(null);
      setTrackId(null);
      setPreparing(false);
      announce(`Reading ${name}`);
      return mine;
    },
    [announce],
  );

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
        return;
      }
      const detail = clipText(outcome.detail, DETAIL_MAX_CHARS);
      if (outcome.reason === "prepare-failed") {
        // The worker is alive and the file is still loaded: another track can be tried.
        setPiece(null);
        setFailure({ phase: "prepare", reason: "prepare-failed", detail });
        return;
      }
      // The worker that held the file is gone (timeout, death, or already lost): nothing can be prepared from it.
      fail({
        phase: "prepare",
        reason: outcome.reason as ImportFailure | PrepareFailure,
        detail: outcome.reason === "reload-needed" ? detail : `${detail}; the file must be reloaded`,
      });
    },
    [announce, fail],
  );

  /** Imports bytes in the worker and prepares the default track. `mine` is the sequence number `begin` returned. */
  const load = useCallback(
    async (mine: number, bytes: Uint8Array, fileName: string, shownName: string): Promise<void> => {
      const outcome = await (host.current as ImportHost).importFile(bytes, fileName);
      if (mine !== sequence.current || (!outcome.ok && outcome.reason === "cancelled")) return;
      if (!outcome.ok) {
        // The alert below announces the failure; no second message.
        fail({ phase: "import", reason: outcome.reason as ImportFailure, detail: clipText(outcome.detail, DETAIL_MAX_CHARS) });
        return;
      }
      setStatus("done");
      setLoaded({ fileName: shownName, report: outcome.report, importMs: outcome.ms });
      announce(`Loaded ${shownName}, ${outcome.report.tracks.length} tracks`);
      const first = outcome.report.defaultTrackId;
      setTrackId(first);
      if (first !== null) await prepare(first);
    },
    [announce, fail, prepare],
  );

  const loadFile = useCallback(
    async (file: File): Promise<void> => {
      // First, synchronously: the new file supersedes the old one at once, whatever happens to its bytes.
      const mine = begin(clipText(file.name, NAME_MAX_CHARS));
      // The size is known without reading: a file over the importer's cap is refused before any byte is read.
      if (file.size > MAX_FILE_BYTES) {
        fail({ phase: "import", reason: "file-too-large", detail: `the file is ${(file.size / (1024 * 1024)).toFixed(1)} MB; the limit is ${MAX_FILE_BYTES / (1024 * 1024)} MB` });
        return;
      }
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await file.arrayBuffer());
      } catch {
        if (mine !== sequence.current) return;
        sequence.current += 1;
        fail({ phase: "read", reason: "read-failed", detail: "The file could not be read." });
        return;
      }
      if (mine !== sequence.current) return; // another file was chosen while this one was read
      await load(mine, bytes, file.name, clipText(file.name, NAME_MAX_CHARS));
    },
    [begin, fail, load],
  );

  const loadFixture = useCallback(
    async (name: string): Promise<void> => {
      const fileName = `${name}.atex`;
      const mine = begin(fileName);
      let bytes: Uint8Array | undefined;
      try {
        bytes = await loadFixtureBytes(name);
      } catch {
        bytes = undefined;
      }
      if (mine !== sequence.current) return;
      if (bytes === undefined) {
        sequence.current += 1;
        fail({ phase: "read", reason: "read-failed", detail: "The built-in fixture could not be loaded." });
        return;
      }
      await load(mine, bytes, fileName, fileName);
    },
    [begin, fail, load],
  );

  /** The error boundary caught a render error: stop the worker and the runtime. */
  const onCrash = useCallback((): void => {
    sequence.current += 1;
    (host.current as ImportHost).cancel();
    latest.current?.runtime.dispose();
  }, []);

  /** The boundary's reset button: back to an empty page with a fresh runtime. */
  const reset = useCallback((): void => {
    sequence.current += 1;
    (host.current as ImportHost).cancel();
    setStatus("idle");
    setLoaded(null);
    setFailure(null);
    setPiece(null);
    setTrackId(null);
    setPreparing(false);
    setEpoch((e) => e + 1);
  }, []);

  const vm = importVM({ status, report: loaded?.report ?? null, failure: failure?.phase === "import" ? failure.reason : null, selectedTrackId: trackId });
  const summary = loaded?.report.tracks.find((t) => t.id === trackId);
  // Outside the error boundary too: a key or instrument the view model cannot read shows no instrument panel instead of blanking the page.
  let context: ReturnType<typeof contextVM> | null = null;
  if (piece !== null && summary !== undefined) {
    try {
      context = contextVM(piece.prepared.key, piece.prepared.timeline.instrument, "track");
    } catch {
      context = null;
    }
  }
  /** The piece the runtime was built for, while the page still shows a piece at all. */
  const live = piece !== null && bound !== null ? bound.piece : null;

  const settings: MarkerSettings = { depiction, labels: "degree", colorBy, acrossPerSemitone: deflection };

  const onDrop = (e: DragEvent<HTMLDivElement>): void => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file !== undefined) void loadFile(file);
  };

  const onPlayerKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const runtime = bound?.runtime;
    if (runtime === undefined || runtime.getSnapshot().settings.mode !== "step") return;
    // Inside a scrolling panel the arrow keys scroll it.
    if (e.target instanceof Element && e.target.closest("[data-scroller]") !== null) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      stepAndAnnounce(runtime, "forward", announce);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      stepAndAnnounce(runtime, "back", announce);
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
        <button type="button" onClick={() => void loadFixture(fixture)}>
          Load fixture
        </button>
      </section>

      <Boundary onError={onCrash} onReset={reset}>
        <section aria-labelledby="report-heading">
          <h3 id="report-heading">Import report</h3>
          {status === "reading" ? <p>{vm.message}</p> : null}
          {failure !== null ? (
            <p role="alert" data-testid="import-failure">
              {failure.phase === "prepare" ? (
                <>
                  Could not prepare the track ({failure.reason}): {failure.detail}.
                </>
              ) : failure.phase === "read" ? (
                <>
                  Import failed: <strong>{failure.reason}</strong>. {failure.detail}
                </>
              ) : (
                <>
                  Import failed: <strong>{failure.reason}</strong>. {vm.message ?? ""} {failure.detail === failure.reason ? "" : failure.detail}
                </>
              )}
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
                    disabled={preparing}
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

        {bound === null ? null : (
          <section aria-labelledby="player-heading">
            <h3 id="player-heading">Player</h3>
            <SamplesLine />
            {live === null ? <p>No piece loaded. Calibration works without one.</p> : null}
            {live === null ? null : <Readouts runtime={bound.runtime} />}
            {live === null ? null : (
              <>
                <p id={hintId}>In step mode, the Left and Right arrow keys step; the Step buttons do the same.</p>
                {/*
                  The arrow keys step while this region has focus and step mode is on. A role of "group" labeled "Player"
                  keeps the neck and ribbon readable in browse mode (role "application" would not), so the key handling
                  sits on a non-interactive role: the two rules flag exactly that (the handler, and the tab stop that lets
                  the keys reach it), and the group's key shortcuts and hint are declared with aria-keyshortcuts and
                  aria-describedby. The Step buttons are the same action.
                */}
                {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
                <div
                  data-testid="player"
                  role="group"
                  aria-label="Player"
                  aria-keyshortcuts="ArrowLeft ArrowRight"
                  aria-describedby={hintId}
                  // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
                  tabIndex={0}
                  onKeyDown={onPlayerKey}
                >
                  {neckStyle === "overprint" ? (
                    <OverprintView runtime={bound.runtime} piece={live.prepared} settings={settings} />
                  ) : (
                    <NeckView runtime={bound.runtime} piece={live.prepared} settings={settings} />
                  )}
                  <RibbonView runtime={bound.runtime} piece={live.prepared} />
                </div>
              </>
            )}
            <TransportControls
              key={`transport-${String(live?.id ?? "none")}`}
              runtime={bound.runtime}
              barCount={live?.prepared.timeline.bars.length ?? 1}
              announce={announce}
              hasPiece={live !== null}
            />
            <GateHControls
              runtime={bound.runtime}
              neckStyle={neckStyle}
              onNeckStyle={(v) => navigate(harnessHash(v))}
              depiction={depiction}
              onDepiction={setDepiction}
              colorBy={colorBy}
              onColorBy={setColorBy}
              deflection={deflection}
              onDeflection={setDeflection}
            />
            <LatencyOffset runtime={bound.runtime} />
            <Calibration key={`calibration-${String(bound.serial)}`} runtime={bound.runtime} announce={announce} />
          </section>
        )}
      </Boundary>
    </section>
  );
}
