import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button, FilePicker } from "../design";
import { safeText } from "../design/text";
import { useShell, type CopyHolds } from "../session";
import { holdsWords, missingWords, replaceWords } from "./words";

/** Saving everything to a file, and loading one back after asking. */
export function Backup({ say }: { say(this: void, text: string): void }): ReactNode {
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
  useEffect(() => {
    if (file !== null) keep.current?.focus();
    else if (back.current && !busy) {
      back.current = false;
      box.current?.querySelector<HTMLElement>('input[type="file"]')?.focus();
    }
  }, [file, busy]);
  return (
    <>
      <Button
        aria-disabled={busy ? true : undefined}
        onClick={() => {
          if (busy) return;
          setProblem(undefined);
          setBusy(true);
          void commands.saveCopy().then((outcome) => {
            setBusy(false);
            const words = outcome.ok
              ? `Backed up ${holdsWords(outcome.holds)}.${missingWords(outcome.holds)} Look in your downloads for the file that starts with guitar-tutor-backup.`
              : outcome.message;
            setSaid(words);
            say(words);
          });
        }}
      >
        Back up to a file
      </Button>
      <p>One file with everything in it: your songs and their bookmarks, what you saved, your history, best tempos and settings. Restore it here or on another device to put it all back.</p>
      <div ref={box}>
        <FilePicker
          label="Restore a backup"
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
    </>
  );
}

/** The same on its own, in the sheet that the Songs page opens. */
export function BackupSheet(): ReactNode {
  const [line, setLine] = useState<{ n: number; text: string } | null>(null);
  const say = useCallback((text: string): void => setLine((was) => ({ n: (was?.n ?? 0) + 1, text })), []);
  return (
    <div className="shell-settings">
      <div role="status" className="shell-sheet-says shell-hidden">
        {line === null ? null : <span key={line.n}>{line.text}</span>}
      </div>
      <section className="shell-section">
        <Backup say={say} />
      </section>
    </div>
  );
}
