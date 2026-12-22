import type { ComponentProps, ReactNode } from "react";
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
}

/** One name in a list (a scale, a chord type): a choice as wide as its list, 28 px with a mouse and 44 on touch (DX-02, DX-05). */
export function ListRow({ pressed, type = "button", children, ...rest }: ListRowProps): ReactNode {
  return (
    <button type={type} className="op-row" data-control="choice" data-row="" aria-pressed={pressed} {...rest}>
      <span>{children}</span>
      <Tick />
    </button>
  );
}

export interface ListRowsProps {
  /** The accessible name of the list. */
  label: string;
  children?: ReactNode;
}

/** The box a list of rows sits in: an ink edge on paper, a hair rule between rows. */
export function ListRows({ label, children }: ListRowsProps): ReactNode {
  return (
    <div className="op-list" role="group" aria-label={label}>
      {children}
    </div>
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
