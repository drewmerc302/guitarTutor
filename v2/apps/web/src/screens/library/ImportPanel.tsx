import type { ImportReport } from "@gt/contracts";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Choice, Disclosure } from "../../design";
import { trackRows, useLibrary } from "../../session";
import { ChooseFiles } from "./ChooseFiles";
import { barsWords, issueGroups, severityWords, trustLines } from "../../parts/importReport";
import { failureWords, formatWords, timingNote, trackWords } from "./report";
import { safeText } from "../../design/text";
import { sizeWords } from "./text";
import { howToAdd, needsConfirm } from "./addFlow";

export interface ImportPanelProps {
  /** "File 2 of 5" while several files are taken one after another; `null` for one. */
  place: string | null;
  /** Bytes of the file being read, when the page handed it over. */
  size: number | null;
  /** Files still to come after this one. */
  waiting: number;
  /** Forgets the files that have not started. */
  onCancelRest(): void;
  /** Files chosen in place of the one that failed. */
  onFiles(files: readonly File[]): void;
  /** The file was added to the Library; `id` is the new item, and `quiet` says it was one of several. */
  onAdded?(id: string | undefined, quiet: boolean): void;
  /** The file was given up: canceled before it was added, or closed after it failed. */
  onClosed?(fileName: string, failed: boolean): void;
}

/** How long a read takes before it says that it is still going, ms. */
const SLOW_MS = 2500;
const NAME_CHARS = 120;
/** Bars listed before the rest are counted. */
const SHOWN_BARS = 4;

/** Three squares and the word: how far something can be trusted, never by color alone. */
function Meter({ level }: { level: number }): ReactNode {
  return (
    <span className="lib-meter" aria-hidden="true">
      {[1, 2, 3].map((i) => (
        <i key={i} data-on={i <= level ? "" : undefined} />
      ))}
    </span>
  );
}

function Report({ report, trackId }: { report: ImportReport; trackId: string | null }): ReactNode {
  const track = report.tracks.find((t) => t.id === trackId);
  const confidence = track?.confidence ?? report.confidence;
  const groups = issueGroups(report.issues, trackId);
  const slow = timingNote(confidence);
  return (
    <div className="lib-report">
      <dl className="lib-trust">
        {trustLines(confidence).map((line) => (
          <div key={line.key} data-trust={line.key} data-level={line.level}>
            <dt>{line.label}</dt>
            <dd>
              <Meter level={line.level} /> {line.word}
            </dd>
          </div>
        ))}
      </dl>
      {slow === null ? null : <p className="lib-line">{slow}</p>}
      {groups.length === 0 ? (
        <p className="lib-line">Nothing to warn about.</p>
      ) : (
        <ul className="lib-issues" aria-label="What was found">
          {groups.map((g) => (
            <li key={g.key} data-issue={g.key} data-severity={g.severity}>
              <p>
                <strong className="lib-severity">{severityWords(g.severity)}</strong> {g.title}
              </p>
              {g.detail === null ? null : <p className="lib-detail">{g.detail}</p>}
              <p className="lib-where">
                {g.count > 1 ? <span>{`${String(g.count)} places`}</span> : null}
                {g.count > 1 && g.bars.length > 0 ? ": " : null}
                {g.bars.length > 0 ? <span>{barsWords(g.bars, SHOWN_BARS)}</span> : null}
              </p>
              {g.bars.length > SHOWN_BARS + 1 ? <Disclosure summary={`All ${String(g.bars.length)} bars`}>{g.bars.join(", ")}</Disclosure> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The tracks with no notes: a labeled list after the ones that can be chosen, which the group of those (or the line naming the only one) is described by,
 * so that a reader who is told of the choices is told of these too. They are not options: nothing here is a radio.
 */
function NoNotes({ labels }: { labels: readonly string[] }): ReactNode {
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    // The group is the design kit's own fieldset (or select), which takes no description of its own: it is tied here.
    list.current?.parentElement?.querySelector("fieldset, select, .lib-track-only")?.setAttribute("aria-describedby", id);
  });
  if (labels.length === 0) return null;
  return (
    <ul ref={list} id={id} className="lib-no-notes" aria-label="Tracks with no notes (cannot be chosen)">
      {labels.map((label) => (
        <li key={label} className="lib-line" data-no-notes="">
          <bdi>{safeText(label, NAME_CHARS + 40)}</bdi>
        </li>
      ))}
    </ul>
  );
}

/** The file being added, when it has something to warn about: what it is, which track to play, how far to trust it, and Add and play or Cancel. */
export function ImportPanel({ place, size, waiting, onCancelRest, onFiles, onAdded, onClosed }: ImportPanelProps): ReactNode {
  const { state, commands } = useLibrary();
  const { importing } = state;
  const { vm } = importing;
  const reading = vm.status === "reading";
  const [slow, setSlow] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const reasonId = useId();

  // The report, or what went wrong, is the news: the heading that says which file it is about takes the focus.
  const arrived = useRef<string | null>(null);
  // A file that is added without asking has no panel to take the focus to: the screen puts it on the new row.
  const answered = vm.status === "failed" || (vm.status === "done" && vm.report !== null && needsConfirm(vm.report, place === null));
  const answer = answered ? `${importing.fileName ?? ""}|${vm.status}` : null;
  useEffect(() => {
    if (answer === arrived.current) return;
    arrived.current = answer;
    if (answer !== null) title.current?.focus();
  }, [answer]);

  useEffect(() => {
    setSlow(false);
    if (!reading) return undefined;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, [reading, importing.fileName]);

  if (importing.fileName === null) return null;
  const name = safeText(importing.fileName, NAME_CHARS);
  const report = vm.report;
  const fileName = importing.fileName;
  const close = (failed: boolean): void => {
    commands.cancelImport();
    onClosed?.(fileName, failed);
  };
  const rest = waiting > 0 ? <Button onClick={onCancelRest}>{`Cancel the other ${String(waiting)}`}</Button> : null;
  const heading = (
    <>
      {place === null ? null : <p className="lib-place">{place}</p>}
      <h2 ref={title} tabIndex={-1} className="lib-import-name">
        <bdi>{name}</bdi>
      </h2>
    </>
  );

  if (vm.status === "failed") {
    const { what, next } = failureWords(vm.failure, vm.message);
    return (
      <section className="lib-import" aria-label="Adding a file">
        <div className="lib-import-head">
          <div className="lib-import-title">{heading}</div>
          <div className="lib-buttons">
            <ChooseFiles label="Choose another file" onFiles={onFiles} />
            <Button onClick={() => close(true)}>Close</Button>
            {rest}
          </div>
        </div>
        {/* Not an alert: the line of the screen says it, and the heading has the focus. */}
        <div className="lib-failure">
          <p className="lib-what">{what}</p>
          <p>{next}</p>
        </div>
        <p className="lib-line">Nothing was added to your songs.</p>
      </section>
    );
  }

  if (vm.status !== "done" || report === null) {
    return (
      <section className="lib-import" aria-label="Adding a file">
        <div className="lib-import-head">
          <div className="lib-import-title">{heading}</div>
          <div className="lib-buttons">
            <Button onClick={() => close(false)}>Cancel</Button>
            {rest}
          </div>
        </div>
        <p className="lib-line">{`Reading the file${size === null ? "" : `, ${sizeWords(size)}`}`}</p>
        <progress className="lib-progress" aria-label="Reading the file" />
        {slow ? <p className="lib-line">Still reading. Large files take a while.</p> : null}
      </section>
    );
  }

  const chosen = vm.tracks.find((t) => t.selected)?.id ?? null;
  // A track with no notes is listed after the others, says so, and cannot be chosen (UX-13a).
  const listed = trackRows(report, chosen);
  const rows = listed.flatMap((t) => {
    const found = report.tracks.find((x) => x.id === t.id);
    return found === undefined || !t.choosable ? [] : [{ id: t.id, selected: t.selected, ...trackWords(found) }];
  });
  const silent = listed.filter((t) => !t.choosable);
  const only = rows.length === 1 ? rows[0] : undefined;
  // A file on its own is opened in Play once added; one of several is added and the Library stays.
  const how = howToAdd(place === null);
  // Not `disabled`: the button keeps the focus, and says why it does nothing.
  const reason = importing.saving ? "Adding the file. One moment." : importing.canAccept ? null : (vm.message ?? "Choose a track to play first.");

  return (
    <section className="lib-import" aria-label="Adding a file">
      <div className="lib-import-head">
        <div className="lib-import-title">
          {heading}
          <p className="lib-format">{formatWords(report.format)}</p>
        </div>
        <div className="lib-buttons">
          <Button
            large
            aria-disabled={reason === null ? undefined : true}
            aria-describedby={reason === null ? undefined : reasonId}
            onClick={() => {
              if (reason !== null) return;
              // The list was in front of the player: the track is chosen, whether or not it was changed (UX-13a).
              if (chosen !== null) commands.chooseTrack(chosen);
              void commands.acceptImport(how).then((r) => {
                if (r.ok) onAdded?.(r.id, how === "quiet");
              });
            }}
          >
            {importing.saving ? "Adding" : how === "open" ? "Add and play" : "Add to your songs"}
          </Button>
          <Button onClick={() => close(false)}>Cancel</Button>
          {rest}
        </div>
      </div>
      {reason === null ? null : (
        <p id={reasonId} className="lib-line lib-reason">
          {reason}
        </p>
      )}
      <div className="lib-import-body">
        <div className="lib-tracks">
          {only === undefined ? (
            <Choice legend="Track to play" options={rows.map((t) => ({ value: t.id, label: `${t.name}, ${t.detail}` }))} value={chosen ?? rows[0]?.id ?? ""} onChange={(id) => commands.chooseTrack(id)} />
          ) : (
            <p className="lib-track-only">
              <span className="lib-fact-label">Track</span> <bdi>
                <b className="lib-track-name">{only.name}</b>, <span className="lib-track-detail">{only.detail}</span>
              </bdi>
            </p>
          )}
          <NoNotes labels={silent.map((t) => t.label)} />
        </div>
        <Report report={report} trackId={chosen} />
      </div>
    </section>
  );
}
