/**
 * The rules of the control kit (UX-01a, ledger J74), checked on a page as it
 * is drawn: every control is one of the seven kinds, ink fill means chosen and
 * nothing else, one yellow Go button at most, no spot ink on the edge or the
 * text of a control, a disabled control keeps a dashed edge, and every target
 * is 44 px. The instruments (the neck, the tab, the form, the chord chart, the
 * strum and accent grids, the heat map, the chords of a progression) draw their
 * own inks and are left out.
 */

import type { Page } from "@playwright/test";

/** What draws its own inks and is not a control of the kit. */
export const INSTRUMENTS = [
  "svg",
  ".op-ribbon",
  ".play-form",
  '[aria-label="Chord chart"]',
  ".practice-accents",
  ".practice-heat",
  ".practice-chords",
] as const;

/** The seven kinds. A readout is information, but a long title that opens in full is one that can be pressed. */
export const KINDS = ["command", "go", "choice", "toggle", "field", "place", "link", "readout"] as const;

export interface Audit {
  /** Controls that are not drawn as one of the kinds. */
  unkinded: string[];
  /** Rule 1: filled with ink but not chosen. */
  inkNotChosen: string[];
  /** Chosen, but without a check. */
  chosenWithoutCheck: string[];
  /** Rule 2: every yellow control, by kind. */
  yellow: string[];
  /** Rule 3: a spot ink on the edge or the text of a control, or cyan anywhere on one. */
  spotInk: string[];
  /** Rule 5: disabled without a dashed edge. */
  disabledNotDashed: string[];
  /** Rule 6: smaller than 44 px across or down. */
  small: string[];
  /** Each kind drawn as it is: commands with a print shadow and no fill, fields tinted, toggles on two lines, places with a heavy bar when current, readouts never boxed. */
  misdrawn: string[];
  /** Rule 4: radio rows of more than five, and lists of five or fewer. */
  rowsAndLists: string[];
}

/** Checks everything inside `scope` that is drawn. */
export async function audit(page: Page, scope = ".shell"): Promise<Audit> {
  return page.evaluate(
    ({ selector, instruments, kinds }) => {
      const INK = "rgb(18, 18, 18)";
      const TINT = "rgb(214, 211, 204)";
      const SPOTS = ["rgb(34, 167, 224)", "rgb(255, 216, 0)", "rgb(224, 51, 138)", "rgb(34, 141, 0)"];
      const CYAN = SPOTS[0];
      const YELLOW = SPOTS[1];
      const root = document.querySelector(selector) ?? document.body;
      // A modal sheet lies over the page: what is under it is not looked at.
      const scopes = [root, ...document.querySelectorAll("dialog[open]")];
      const out = { unkinded: [], inkNotChosen: [], chosenWithoutCheck: [], yellow: [], spotInk: [], disabledNotDashed: [], small: [], misdrawn: [], rowsAndLists: [] } as Record<string, string[]>;
      const shown = (el: Element): boolean => el.checkVisibility({ visibilityProperty: true }) && el.getClientRects().length > 0;
      const instrument = (el: Element): boolean => instruments.some((q) => el.closest(q) !== null);
      const name = (el: Element): string => {
        const said = el.getAttribute("aria-label") ?? el.textContent?.trim().replace(/\s+/g, " ") ?? "";
        return `${el.tagName.toLowerCase()}[${el.getAttribute("data-control") ?? "?"}] "${said.slice(0, 40)}"`;
      };

      const focusables = new Set<Element>();
      for (const s of scopes)
        for (const el of s.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, summary, [role=tab], [role=button], [tabindex]:not([tabindex='-1'])"))
          // A region that scrolls takes the focus to be scrolled with the keys: it is a place on the page, not a control.
          if (!instrument(el) && shown(el) && !el.matches("[role=region]") && !(el instanceof HTMLInputElement && el.type === "file" && el.closest("[data-control]") === null && el.hidden)) focusables.add(el);
      const faces = new Set<Element>();
      for (const el of focusables) {
        const face = el.closest("[data-control]");
        const kind = face?.getAttribute("data-control") ?? "";
        // The face is the control itself, or the label a hidden input lies in.
        if (face === null || !(kinds as readonly string[]).includes(kind) || (face !== el && !(face.tagName === "LABEL" || face.classList.contains("op-file")))) out.unkinded?.push(name(el));
        else faces.add(face);
      }

      for (const face of faces) {
        const kind = face.getAttribute("data-control") ?? "";
        const style = getComputedStyle(face);
        const bg = style.backgroundColor;
        const input = face.matches("input, select") ? face : face.querySelector("input");
        const chosen =
          face.matches("[aria-pressed=true], [aria-selected=true], [aria-checked=true]") ||
          (input instanceof HTMLInputElement && (input.type === "radio" || input.type === "checkbox") && input.checked);
        const disabled = face.matches(":disabled, [aria-disabled=true]") || (input instanceof HTMLInputElement && input.disabled);
        const label = name(face);

        if (bg === INK && !chosen) out.inkNotChosen?.push(label);
        if (chosen && (kind === "choice" || kind === "toggle")) {
          const tick = face.querySelector(".op-tick");
          if (tick === null || !shown(tick)) out.chosenWithoutCheck?.push(label);
          if (bg !== INK) out.misdrawn?.push(`${label}: chosen, not filled with ink`);
        }
        if (bg === YELLOW) out.yellow?.push(`${kind}: ${label}`);
        const edges = [style.borderTopColor, style.borderRightColor, style.borderBottomColor, style.borderLeftColor].filter((_, i) => parseFloat([style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth][i] ?? "0") > 0);
        if (edges.some((c) => SPOTS.includes(c)) || SPOTS.includes(style.color) || bg === CYAN || SPOTS.slice(2).includes(bg)) out.spotInk?.push(label);
        if (disabled && kind !== "place" && kind !== "link" && kind !== "readout" && style.borderTopStyle !== "dashed") out.disabledNotDashed?.push(label);
        const box = face.getBoundingClientRect();
        if (face.closest("[inert]") === null && (box.width < 43.5 || box.height < 43.5)) out.small?.push(`${label}: ${String(Math.round(box.width))}x${String(Math.round(box.height))}`);

        switch (kind) {
          case "command":
            if (!disabled && (!/(rgb\(18, 18, 18\)|#121212) 4px 4px 0px/.test(style.boxShadow) || bg === INK)) out.misdrawn?.push(`${label}: a command has a 4 px print shadow and no ink fill`);
            break;
          case "go":
            if (bg !== YELLOW || face.querySelector("svg") === null) out.misdrawn?.push(`${label}: Go is yellow with a glyph`);
            break;
          case "field":
            if (!(face instanceof HTMLInputElement && face.type === "range") && bg !== TINT && !disabled) out.misdrawn?.push(`${label}: a field is tinted (${bg})`);
            break;
          case "toggle": {
            const state = face.querySelector(".op-toggle-state");
            if (state === null || (state.textContent ?? "").trim() === "") out.misdrawn?.push(`${label}: a toggle says its state in words`);
            break;
          }
          case "choice":
            if (style.boxShadow !== "none") out.misdrawn?.push(`${label}: a choice has no shadow`);
            break;
          case "place": {
            const current = face.matches("[aria-current=page], [aria-selected=true]");
            if (bg === INK) out.misdrawn?.push(`${label}: a place is never filled`);
            if (current && parseFloat(style.borderBottomWidth) < 5 && parseFloat(style.borderTopWidth) < 5 && !/inset/.test(style.boxShadow)) out.misdrawn?.push(`${label}: the current place has a heavy bar`);
            break;
          }
          case "link":
            if (!/underline/.test(style.textDecorationLine) && face.querySelector(".op-link-text") === null) out.misdrawn?.push(`${label}: a link is underlined`);
            break;
          default:
            break;
        }
      }

      for (const s of scopes) {
        for (const readout of s.querySelectorAll(".op-readout")) {
          if (!shown(readout) || instrument(readout)) continue;
          const style = getComputedStyle(readout);
          const caption = readout.querySelector(".op-readout-caption");
          const value = readout.querySelector(".op-readout-value");
          if (parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth) > 0 || /underline/.test(style.textDecorationLine)) out.misdrawn?.push(`readout "${readout.textContent?.trim().slice(0, 30) ?? ""}": boxed or underlined`);
          if (caption !== null && value !== null && caption.getBoundingClientRect().bottom > value.getBoundingClientRect().top + 2) out.misdrawn?.push(`readout "${readout.textContent?.trim().slice(0, 30) ?? ""}": the caption is over the value`);
        }
        for (const set of s.querySelectorAll("fieldset, [role=radiogroup]")) {
          if (!shown(set) || instrument(set) || set.closest(".op-dial") !== null || set.matches("[data-list]")) continue;
          const radios = set.querySelectorAll("input[type=radio]").length;
          if (radios > 5) out.rowsAndLists?.push(`"${set.querySelector("legend")?.textContent ?? set.getAttribute("aria-label") ?? ""}": a row of ${String(radios)} choices`);
        }
        for (const list of s.querySelectorAll("select")) {
          if (shown(list) && !instrument(list) && list.options.length <= 5) out.rowsAndLists?.push(`"${list.labels[0]?.textContent ?? ""}": a list of ${String(list.options.length)}`);
        }
      }
      return out as unknown as Audit;
    },
    { selector: scope, instruments: INSTRUMENTS, kinds: KINDS },
  );
}
