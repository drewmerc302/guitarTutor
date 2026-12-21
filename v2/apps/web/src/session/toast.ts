/** How long a message stays on the screen, in milliseconds: at least four seconds, and longer for a long text. */
export const toastMs = (text: string): number => Math.max(4000, 70 * text.length);
