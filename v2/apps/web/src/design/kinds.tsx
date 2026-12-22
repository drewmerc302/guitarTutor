import type { ComponentProps, ReactNode } from "react";
import { Button, type ButtonProps } from "./primitives";

/** Up to this many options are a row of choices; more are a list. */
export const ROW_MAX = 5;

export interface GoProps extends ButtonProps {
  glyph?: "play" | "pause" | "stop";
}

/** Stand-in. */
export function Go({ glyph, ...rest }: GoProps): ReactNode {
  void glyph;
  return <Button {...rest} />;
}

export interface ChoiceButtonProps extends ButtonProps {
  pressed: boolean;
}

/** Stand-in. */
export function ChoiceButton({ pressed, ...rest }: ChoiceButtonProps): ReactNode {
  return <Button aria-pressed={pressed} {...rest} />;
}

export interface FieldButtonProps extends Omit<ButtonProps, "children"> {
  caption?: string;
  value: string;
}

/** Stand-in. */
export function FieldButton({ caption, value, ...rest }: FieldButtonProps): ReactNode {
  return <Button {...rest}>{`${caption ?? ""} ${value}`}</Button>;
}

/** Stand-in. */
export function TextLink(props: Omit<ComponentProps<"a">, "className" | "style">): ReactNode {
  return <a {...props}>{props.children}</a>;
}

/** Stand-in. */
export function LinkButton(props: ButtonProps): ReactNode {
  return <Button {...props} />;
}

export interface ReadoutProps {
  caption: string;
  children: ReactNode;
}

/** Stand-in. */
export function Readout({ caption, children }: ReadoutProps): ReactNode {
  return (
    <p>
      {caption} {children}
    </p>
  );
}
