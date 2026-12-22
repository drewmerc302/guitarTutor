/** How long a message stays on the screen, in milliseconds: at least four seconds, and longer for a long text. */
export const toastMs = (text: string): number => Math.max(4000, 70 * text.length);

/** How long the note after an add stays (UX-12b): long enough to read it and reach its Undo, eight seconds at the least. */
export const noteMs = (text: string): number => Math.max(8000, toastMs(text) + 4000);
