import { createContext, useContext, useId, useLayoutEffect, useRef, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { Glyph, Tick } from "./glyphs";
import type { ButtonProps } from "./primitives";

/**
 * The kinds of control beside the command (UX-01a, ledger J74). Each says what
 * it is in `data-control`, so that one stylesheet draws it and a test can find
 * a control that is drawn as nothing in particular.
 */

/** Up to this many options are a row of choices; more are a list (a field). */
export const ROW_MAX = 5;

export interface GoProps extends ButtonProps {
  /** Play until it sounds, then pause or stop. */
  glyph?: "play" | "pause" | "stop";
}

/** The one command of a screen that starts sound: the palette's red with white lettering and a play glyph, never yellow (DX-04). */
export function Go({ glyph = "play", large = false, type = "button", children, ...rest }: GoProps): ReactNode {
  return (
    <button type={type} className={large ? "op-button op-go op-button-large" : "op-button op-go"} data-control="go" {...rest}>
      <Glyph name={glyph} />
      {children}
    </button>
  );
}

export interface ChoiceButtonProps extends Omit<ButtonProps, "large"> {
  /** Chosen: ink, cream lettering and a check. */
  pressed: boolean;
  /** A key chip: compact and square, for a grid of short names such as the twelve keys (DX-02, DX-05). */
  chip?: boolean | undefined;
}

/** One of a set that can be chosen more than one at a time (the degrees of a formula), or a chip of a grid: flat, slab text, a check when chosen. */
export function ChoiceButton({ pressed, chip = false, type = "button", children, ...rest }: ChoiceButtonProps): ReactNode {
  return (
    <button type={type} className={chip ? "op-pick op-chip" : "op-pick"} data-control="choice" aria-pressed={pressed} {...rest}>
      <Tick />
      {children}
    </button>
  );
}

export interface ListRowProps extends Omit<ButtonProps, "large"> {
  /** Chosen: ink, cream lettering and a check at the end. */
  pressed: boolean;
  /** A line of small text under the name. It describes the row and is not part of its name. */
  line?: string | undefined;
}

/** Whether the rows of the list round a row are one choice (a radio group) or several (pressed toggles). Out of a list a row is a toggle. */
const OneOf = createContext(false);

/**
 * One name in a list (a scale, a chord type): a choice as wide as its list, 28 px with a mouse and 44 on touch (DX-02,
 * DX-05). In a list of one choice it is a radio, checked when chosen, and only the checked one is a stop for Tab (a11y
 * finding 8); in a list of several it is a pressed toggle.
 */
export function ListRow({ pressed, line, type = "button", children, ...rest }: ListRowProps): ReactNode {
  const lineId = useId();
  const one = useContext(OneOf);
  const state = one ? { role: "radio", "aria-checked": pressed, tabIndex: pressed ? 0 : -1 } : { "aria-pressed": pressed };
  return (
    <button type={type} className="op-row" data-control="choice" data-row="" aria-describedby={line === undefined ? undefined : lineId} {...state} {...rest}>
      {line === undefined ? (
        <span>{children}</span>
      ) : (
        <span className="op-row-words">
          <span>{children}</span>
          {/* Hidden from the name; still read as the description. */}
          <span className="op-row-line" id={lineId} aria-hidden="true">
            {line}
          </span>
        </span>
      )}
      <Tick />
    </button>
  );
}

export interface ListRowsProps {
  /** The accessible name of the list. */
  label: string;
  /** Several can be chosen at once: the rows are pressed toggles in a group. Otherwise the list is one choice, a radio group. */
  multiple?: boolean | undefined;
  children?: ReactNode;
}

/** The row an arrow key, Home or End moves to in a radio group of `count` rows from row `index` (-1 for none of them): round from the last to the first. Null for any other key. */
export function stepInGroup(key: string, index: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowDown":
    case "ArrowRight":
      return index < 0 ? 0 : (index + 1) % count;
    case "ArrowUp":
    case "ArrowLeft":
      return index < 0 ? count - 1 : (index - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/** The radio rows of a list that can be chosen. */
const radios = (box: HTMLElement | null): HTMLButtonElement[] =>
  [...(box?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [])].filter((row) => !row.disabled && row.getAttribute("aria-disabled") !== "true");

/**
 * The box a list of rows sits in: an ink edge on paper, a hair rule between rows. A list of one choice is a radio group
 * (a11y finding 8): Tab reaches its checked row, or its first where none is checked, and the arrow keys, Home and End
 * move to a row and choose it.
 */
export function ListRows({ label, multiple = false, children }: ListRowsProps): ReactNode {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (multiple) return;
    const rows = radios(box.current);
    const checked = rows.findIndex((row) => row.getAttribute("aria-checked") === "true");
    rows.forEach((row, i) => {
      row.tabIndex = i === Math.max(0, checked) ? 0 : -1;
    });
  });
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const rows = radios(box.current);
    const next = stepInGroup(event.key, rows.findIndex((row) => row === document.activeElement), rows.length);
    const row = next === null ? undefined : rows[next];
    if (row === undefined) return;
    event.preventDefault();
    row.focus();
    row.click();
  };
  return (
    <OneOf.Provider value={!multiple}>
      <div ref={box} className="op-list" role={multiple ? "group" : "radiogroup"} aria-label={label} onKeyDown={multiple ? undefined : onKeyDown}>
        {children}
      </div>
    </OneOf.Provider>
  );
}

export interface RailProps {
  /** The accessible name of the rail, a landmark of its own. */
  label: string;
  children?: ReactNode;
  /** A class of the screen's own, to place it. */
  className?: string | undefined;
}

/**
 * The dark column of pickers beside the music (DX-03, DX-05): the rail's surface, cream text, tan headers and rules,
 * and chosen choices with a tan edge. The class `op-rail` does the same on an element of a screen's own.
 */
export function Rail({ label, children, className }: RailProps): ReactNode {
  return (
    <aside className={className === undefined ? "op-rail" : `op-rail ${className}`} aria-label={label}>
      {children}
    </aside>
  );
}

export interface FieldButtonProps extends Omit<ButtonProps, "children" | "large" | "value"> {
  /** What it holds, small, before the value. */
  caption?: string | undefined;
  value: ReactNode;
}

/** A field that opens a list in a sheet: tinted, an ink border, and an arrow. */
export function FieldButton({ caption, value, type = "button", ...rest }: FieldButtonProps): ReactNode {
  return (
    <button type={type} className="op-field-button" data-control="field" {...rest}>
      {caption === undefined ? null : <span className="op-field-caption">{caption}</span>}
      <span className="op-field-value">{value}</span>
      <Glyph name="arrow-down" />
    </button>
  );
}

/** A link in the body: plain type, underlined, with an arrow. It goes somewhere. */
export function TextLink({ children, ...rest }: Omit<ComponentProps<"a">, "className" | "style">): ReactNode {
  return (
    <a className="op-link" data-control="link" {...rest}>
      <span className="op-link-text">{children}</span>
      <Glyph name="arrow-right" />
    </a>
  );
}

/** A button that goes somewhere, drawn as a link: the title of a song that opens it. */
export function LinkButton({ children, type = "button", ...rest }: Omit<ButtonProps, "large">): ReactNode {
  return (
    <button type={type} className="op-link" data-control="link" {...rest}>
      <span className="op-link-text">{children}</span>
      <Glyph name="arrow-right" />
    </button>
  );
}

export interface ReadoutProps {
  /** What the value is, small, over it. */
  caption: ReactNode;
  children: ReactNode;
  /** A class of the screen's own, to place it. */
  className?: string | undefined;
}

/** Information only: a small caption over a value. Never boxed, never underlined. */
export function Readout({ caption, children, className }: ReadoutProps): ReactNode {
  return (
    <div className={className === undefined ? "op-readout" : `op-readout ${className}`}>
      <span className="op-readout-caption">{caption}</span>
      <span className="op-readout-value">{children}</span>
    </div>
  );
}
