/**
 * The words a person reads, as patterns. The lint rule below holds them in the source of the app; e2e/words.spec.ts
 * holds the same ones on the running screens, where the engine's own strings show too.
 */

/** Names the code keeps for itself, and labels that were replaced: say Show, saved view, Shape on the neck, Stand view. */
export const OLD_WORDS = /\b(lens|lenses|stage)\b|Keep this pattern|Open in player|^(Lower|Higher)$/i;

export const BRITISH =
  /\b(practis(e|ed|es|ing)|colour\w*|centre\w*|centred|behaviour\w*|recognis\w*|organis\w*|favourit\w*|grey\w*|metre\w*|licence\w*|cancelled|cancelling|labelled|labelling|catalogue\w*|honour\w*|neighbour\w*)\b/i;

const MONTH =
  "(Jan(uary)?|Feb(ruary)?|Mar(ch)?|Apr(il)?|May|June?|July?|Aug(ust)?|Sep(t(ember)?)?|Oct(ober)?|Nov(ember)?|Dec(ember)?)";
/** A date written day first ("20 Dec 2026") or with a month name ("December 21"). A month on its own is allowed. */
export const WORDY_DATE = new RegExp(`\\b\\d{1,2} ${MONTH}\\b|\\b${MONTH} \\d{1,2}\\b`);

const NAMES_A_CONTROL = new Set(["aria-label", "aria-description", "aria-roledescription", "title", "placeholder", "alt", "label", "caption"]);

const messages = {
  old: 'A person never reads "{{word}}": say Show, saved view, Shape on the neck, Stand view, Lower frets or Open in Play.',
  british: 'American English on the screen: "{{word}}".',
  date: 'A date on the screen is written 2026-12-20, by the functions of src/design/dates.ts: "{{word}}".',
};

/** Text a person could read: what stands between tags, what names a control, and any string with a space in it. */
export const screenWords = {
  meta: { type: "problem", schema: [], messages },
  create(context) {
    const check = (node, text) => {
      for (const [messageId, pattern] of [
        ["old", OLD_WORDS],
        ["british", BRITISH],
        ["date", WORDY_DATE],
      ]) {
        const found = pattern.exec(text.trim());
        if (found) context.report({ node, messageId, data: { word: found[0] } });
      }
    };
    const namesAControl = (node) => node.parent?.type === "JSXAttribute" && NAMES_A_CONTROL.has(node.parent.name.name);
    return {
      JSXText: (node) => check(node, node.value),
      Literal(node) {
        if (typeof node.value !== "string") return;
        if (/\S\s+\S/.test(node.value) || namesAControl(node)) check(node, node.value);
      },
      TemplateElement(node) {
        const text = node.value.cooked ?? "";
        if (/\s/.test(text)) check(node, text);
      },
    };
  },
};
