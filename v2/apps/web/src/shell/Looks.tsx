import { useId, useRef, useState, type ReactNode } from "react";
import { Button, hardToRead, lookTheme, Range, Select, setLook, themeColors, themes, useLook, type Hex, type Theme, type ThemeId } from "../design";

const LOOKS = (Object.keys(themes) as ThemeId[]).map((value) => ({ value, label: themes[value].name }));

type ColorOf = { [K in keyof Theme]-?: Exclude<Theme[K], undefined> extends Hex ? K : never }[keyof Theme];

/** Every color of a look, by where it is seen. */
const COLORS: readonly (readonly [title: string, rows: readonly (readonly [key: ColorOf, label: string])[]])[] = [
  ["Page", [["background", "Background"], ["ink", "Text and lines"], ["heading", "Section titles"]]],
  ["Playing", [["highlight", "Playing now"], ["go", "Start and Play"], ["goText", "Their text"]]],
  ["Chosen option", [["chosen", "Box"], ["chosenText", "Text"]]],
  ["Notes on the neck", [["finger1", "First finger"], ["finger2", "Second finger"], ["finger3", "Third finger"], ["finger4", "Fourth finger"]]],
  ["Top bar", [["bar", "Bar"], ["barText", "Text"], ["barMark", "Line under the page"]]],
  ["Side column", [["side", "Column"], ["sideText", "Text"], ["sideFaded", "Faded text"], ["sideAccent", "Titles and edges"]]],
];

/** The looks to choose from. Another one starts clean, without what was changed in the last. */
function LookPicker(): ReactNode {
  const { id } = useLook();
  return <Select label="Look" options={LOOKS} value={id} onChange={(next) => setLook({ id: next, changes: {} })} />;
}

/** In Settings: the look, and the way to the panel that stays while you go from page to page. */
export function LookSettings({ onTry }: { readonly onTry: () => void }): ReactNode {
  return (
    <>
      <LookPicker />
      <Button
        onClick={() => {
          setLook({ trying: true });
          onTry();
        }}
      >
        Try colors on every page
      </Button>
    </>
  );
}

/** Looks and their colors, over any page: a change shows at once everywhere. */
export function LookPanel(): ReactNode {
  const look = useLook();
  const [text, setText] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  if (!look.trying) return null;
  const theme = lookTheme(look);
  const changed = Object.keys(look.changes).length > 0;
  const change = (part: Partial<Theme>): void => {
    setText(null);
    setLook({ changes: { ...look.changes, ...part } });
  };
  const poor = hardToRead(theme);
  return (
    <details className="shell-looks" open data-part="looks">
      <summary data-control="command">Looks</summary>
      <div className="shell-looks-body">
        <LookPicker />
        <div className="shell-buttons">
          <Button aria-disabled={changed ? undefined : true} onClick={() => setLook({ changes: {} })}>
            Undo my changes
          </Button>
          <Button onClick={() => setLook({ trying: false })}>Close</Button>
        </div>
        {poor.length === 0 ? null : <p className="shell-problem">Hard to read: {poor.join(", ").toLowerCase()}.</p>}
        {COLORS.map(([title, rows]) => (
          <fieldset key={title}>
            <legend>{title}</legend>
            {rows.map(([key, label]) => (
              <label key={key}>
                <input data-control="field" type="color" value={theme[key] ?? themeColors(theme).green} onChange={(e) => change({ [key]: e.target.value })} />
                {label}
              </label>
            ))}
          </fieldset>
        ))}
        <Range label="Round corners" value={theme.corners} min={0} max={20} unit="px" onChange={(corners) => change({ corners })} />
        <Range label="Line weight" value={Math.round(theme.lines * 100)} min={30} max={150} step={10} unit="%" onChange={(to) => change({ lines: to / 100 })} />
        <Range label="Button shadow" value={theme.shadow} min={0} max={6} unit="px" onChange={(shadow) => change({ shadow })} />
        <Button
          onClick={() => {
            setText(JSON.stringify(theme, null, 2));
            // Once it is on the page: over the home network, without https, a browser copies only what is selected.
            setTimeout(() => {
              box.current?.select();
              document.execCommand("copy");
            }, 0);
          }}
        >
          Copy this look
        </Button>
        {text === null ? null : (
          <>
            <label htmlFor={id}>Copied. Send this to have it kept as a look of its own.</label>
            <textarea id={id} ref={box} data-control="field" readOnly rows={5} value={text} />
          </>
        )}
      </div>
    </details>
  );
}
