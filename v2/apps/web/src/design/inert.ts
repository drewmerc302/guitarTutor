/** Disabled the way a stepper's limit is: it keeps the focus and does nothing. */
export const inertWhen = (off: boolean, act: () => void): { "aria-disabled": true | undefined; onClick: () => void } => ({
  "aria-disabled": off ? true : undefined,
  onClick: () => {
    if (!off) act();
  },
});
