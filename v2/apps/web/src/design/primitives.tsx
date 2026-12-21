import type { ComponentProps, ReactNode } from "react";

/** A flat, square button. `solid` is the one main action of a group; `large` is the 56 px stand size. */
export interface ButtonProps extends Omit<ComponentProps<"button">, "className" | "style"> {
  kind?: "plain" | "solid";
  large?: boolean;
}

export function Button(props: ButtonProps): ReactNode {
  throw new Error(`not implemented: ${Object.keys(props).join()}`);
}

export interface ChoiceProps<T extends string | number> {
  legend: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange(value: T): void;
}

/** One of a few options, side by side: radio inputs in a fieldset. Two options make a toggle. */
export function Choice<T extends string | number>(props: ChoiceProps<T>): ReactNode {
  throw new Error(`not implemented: ${Object.keys(props).join()}`);
}

export interface StepperProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Text shown for the value, for example "95 bpm". */
  format?: (value: number) => string;
  onChange(value: number): void;
}

/** A number changed one step at a time. */
export function Stepper(props: StepperProps): ReactNode {
  throw new Error(`not implemented: ${Object.keys(props).join()}`);
}

export interface HeadingProps {
  level: 1 | 2 | 3 | 4 | 5 | 6;
  /** Type size, independent of the level. */
  size?: 24 | 36 | 56 | 96;
  /** A heavy ink rule under the heading. */
  ruled?: boolean;
  children: ReactNode;
}

/** A headline in wood type. */
export function Heading(props: HeadingProps): ReactNode {
  throw new Error(`not implemented: ${Object.keys(props).join()}`);
}
