import { useState, type ReactNode } from "react";
import { Button, Glyph } from "../../design";
import { ChordDiagram, Sheet } from "../../parts";
import { useCommands, type ProgressionFit } from "../../session";
import "./playIn.css";

/**
 * From the chord on the neck to a progression with it: a button, and in a sheet every common progression that has the
 * chord, each with the step it has there and its other chords in the shapes nearest to the one that is held. A press
 * opens it on the page of the progressions, with the shape pinned.
 */
export function PlayIn({ chord }: { chord: string }): ReactNode {
  const { practice } = useCommands();
  // Looked for when the sheet is asked for, and not with every chord that is passed on the way.
  const [fits, setFits] = useState<readonly ProgressionFit[] | null>(null);
  const close = (): void => setFits(null);
  const name = fits?.[0]?.pin.chord;
  return (
    <>
      <Button aria-haspopup="dialog" onClick={() => setFits(practice.progressionsWithChord())}>
        Play it in a progression
      </Button>
      <Sheet open={fits !== null} onClose={close} title={`Play this ${name ?? chord} in a progression`}>
        {name === undefined || fits === null ? (
          <p className="play-in-words">None of the common progressions has this chord. A major, a minor or a seventh chord is in many of them.</p>
        ) : (
          <>
            <p className="play-in-words">{`Your ${name} stays as it is. The other chords are the closest shapes to it.`}</p>
            {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- a list drawn without bullets loses its role in Safari */}
            <ul className="play-in" role="list" data-part="play-in">
              {fits.map((fit) => (
                <li key={fit.name}>
                  <button
                    type="button"
                    className="play-in-open"
                    onClick={() => {
                      close();
                      practice.playChordIn(fit);
                    }}
                  >
                    <strong>{fit.steps.join(", ")}</strong> <span>{fit.name}</span> <em>Play it</em>
                  </button>
                  {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- a list drawn without bullets loses its role in Safari */}
                  <ul className="play-in-chords" role="list" aria-label="Its chords">
                    {fit.chords.map((c) => (
                      <li key={c.name} data-held={c.held ? "" : undefined}>
                        <span>
                          {c.held ? <Glyph name="pin" /> : null}
                          {c.name}
                          {c.held ? <span className="op-hidden">, pinned</span> : null}
                        </span>
                        {/* For sight only: the shapes are in words on the page that this opens. */}
                        <div aria-hidden="true">{c.diagram === null ? null : <ChordDiagram vm={c.diagram} bare nameBeside />}</div>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </>
        )}
      </Sheet>
    </>
  );
}
