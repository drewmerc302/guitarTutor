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

/** The one command of a screen that starts sound: yellow, with a play glyph, ink border and ink lettering. */
export function Go({ glyph = "play", large = false, type = "button", children, ...rest }: GoProps): ReactNode {
  return (
    <button type={type} className={large ? "op-button op-go op-button-large" : "op-button op-go"} data-control="go" {...rest}>
      <Glyph name={glyph} />
      {children}
    </button>
  );
}

export interface ChoiceButtonProps extends Omit<ButtonProps, "large"> {
  /** Chosen: ink, paper lettering and a check. */
  pressed: boolean;
}

/** One of a set that can be chosen more than one at a time (the degrees of a formula): flat, slab text, a check when chosen. */
export function ChoiceButton({ pressed, type = "button", children, ...rest }: ChoiceButtonProps): ReactNode {
  return (
    <button type={type} className="op-pick" data-control="choice" aria-pressed={pressed} {...rest}>
      <Tick />
      {children}
    </button>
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
