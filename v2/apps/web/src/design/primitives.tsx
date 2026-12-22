import { useId, type ComponentProps, type ReactNode } from "react";

/**
 * A command: it does something now. Wood type on paper in an ink box with a
 * hard print shadow, which it is pressed into. Never filled with ink: ink means
 * chosen. `large` is the 56 px size of the transport and the stand.
 */
export interface ButtonProps extends Omit<ComponentProps<"button">, "className" | "style"> {
  large?: boolean;
}

export function Button({ large = false, type = "button", ...rest }: ButtonProps): ReactNode {
  return <button type={type} className={large ? "op-button op-command op-button-large" : "op-button op-command"} data-control="command" {...rest} />;
}

export interface StepperProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Text shown for the value, for example "95 bpm". */
  format?: (value: number) => string;
  /** Left out of the live announcements: for a value that changes by itself, such as the bar being played. */
  quiet?: boolean | undefined;
  onChange(value: number): void;
}

const MINUS = "\u2212";

/**
 * A number changed one step at a time: two commands and the value between
 * them. At a limit the button that would pass it stays focusable and does
 * nothing. The sign a button shows is part of its name. The value is an
 * output, which a screen reader announces when it changes; `quiet` makes it
 * plain text, for a value that moves by itself.
 */
export function Stepper({ label, value, min, max, step = 1, format = String, quiet = false, onChange }: StepperProps): ReactNode {
  const id = useId();
  const spoken = label.charAt(0).toLowerCase() + label.slice(1);
  const button = (off: boolean, to: number): Pick<ButtonProps, "aria-disabled" | "onClick"> => ({
    "aria-disabled": off ? true : undefined,
    onClick: () => {
      if (!off) onChange(Math.min(max, Math.max(min, to)));
    },
  });
  return (
    <div role="group" aria-labelledby={id} className="op-stepper">
      <span id={id} className="op-stepper-label">
        {label}
      </span>
      <div className="op-stepper-row">
        <Button aria-label={`${MINUS} Decrease ${spoken}`} {...button(value <= min, value - step)}>
          {MINUS}
        </Button>
        {quiet ? <span className="op-stepper-value">{format(value)}</span> : <output className="op-stepper-value">{format(value)}</output>}
        <Button aria-label={`+ Increase ${spoken}`} {...button(value >= max, value + step)}>
          +
        </Button>
      </div>
    </div>
  );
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
export function Heading({ level, size = 36, ruled = false, children }: HeadingProps): ReactNode {
  const Tag = `h${level}` as const;
  return <Tag className={`op-heading op-heading-${size}${ruled ? " op-heading-ruled" : ""}`}>{children}</Tag>;
}
