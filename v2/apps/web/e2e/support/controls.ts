/**
 * The rules of the control kit (UX-01a, ledger J74), checked on a page as it
 * is drawn: every control is one of the seven kinds, ink fill means chosen and
 * nothing else, one red Go button at most and no yellow control (DX-04), no spot
 * ink on the edge or the text of a control, a disabled control keeps a dashed
 * edge, and every target is as large as the density asks (DX-02: 44 px each way
 * on touch; with a mouse controls 32 px tall and list rows 28), and no larger
 * (with a mouse at most 34 and 30, on touch 46). The instruments (the neck, the tab, the form, the chord chart, the
 * map of the song, the strum and accent grids, the field of the strum with its arrows under its name, the arm of the metronome, the days of the calendar, the chords of a progression, the parts of a solo) draw their
 * own inks and are left out.
 */

import type { Page } from "@playwright/test";
import { look, rgb } from "./look";

const COLORS = { INK: rgb("on"), GO: rgb("go"), GO_INK: rgb("go-ink"), TINT: rgb("tint"), YELLOW: rgb("now"), SPOTS: [rgb("cyan"), rgb("yellow"), rgb("green"), rgb("finger1"), rgb("finger2"), rgb("finger3"), rgb("finger4")] };

/** What draws its own inks and is not a control of the kit. */
export const INSTRUMENTS = [
  "svg",
  ".op-ribbon",
  ".play-form",
  ".play-map-wrap",
  '[aria-label="Chord chart"]',
  ".practice-accents",
  ".practice-arm",
  ".progress-calendar",
  ".practice-turn",
  ".practice-chart",
  ".jam-chords",
  ".riff-parts",
] as const;

/** The seven kinds. A readout is information, but a long title that opens in full is one that can be pressed. */
export const KINDS = ["command", "go", "choice", "toggle", "check", "field", "place", "link", "readout"] as const;

export interface Audit {
  /** Controls that are not drawn as one of the kinds. */
  unkinded: string[];
  /** Rule 1: filled with ink but not chosen. */
  inkNotChosen: string[];
  /** Chosen, but without a check. */
  chosenWithoutCheck: string[];
  /** Rule 2: every Go control, by kind and name: one red Go at most (DX-04). */
  goes: string[];
  /** Rule 2: no control is yellow, Go included (DX-04). */
  yellow: string[];
  /** Rule 3: a spot ink on the edge or the text of a control, or cyan anywhere on one. */
  spotInk: string[];
  /** Rule 5: disabled without a dashed edge. */
  disabledNotDashed: string[];
  /** Rule 6: smaller than the density asks (DX-02). */
  small: string[];
  /**
   * Rule 6 the other way: taller than the density's control (DX-02). With a mouse a control is at most 34 px tall and
   * a list row 30; on touch at most 46. A large command, and a control of a transport (04 section 3: at least 56 px on
   * touch), may be as tall as the density's large control and 2 px more: 34 with a mouse, 58 on touch. Left out: what
   * has no fixed height (a place on the bar, a link in text, a readout, a field of many lines, a drop zone, a card of the hub or of a lick, the picture a song is opened by), and the row the progressions are picked from.
   */
  large: string[];
  /** A choice that is not exactly the density's height, a row's or a control's (DX-02: no 33 px from an edge that rounds). */
  uneven: string[];
  /** The density the page was drawn at: the root's `data-density`, else the pointer. */
  density: "mouse" | "touch";
  /** Each kind drawn as it is: commands with a print shadow and no fill, fields tinted, toggles on two lines, places with a heavy bar when current, readouts never boxed. */
  misdrawn: string[];
  /** Rule 4: radio rows of more than five, and lists of five or fewer. */
  rowsAndLists: string[];
}

/** Checks everything inside `scope` that is drawn. */
export async function audit(page: Page, scope = ".shell"): Promise<Audit> {
  return page.evaluate(
    ({ selector, instruments, kinds, colors, shadow }) => {
      const { INK, GO, GO_INK, TINT, YELLOW, SPOTS } = colors;
      const CYAN = SPOTS[0];
      const root = document.querySelector(selector) ?? document.body;
      // A modal sheet lies over the page: what is under it is not looked at.
      const scopes = [root, ...document.querySelectorAll("dialog[open]")];
      const out = { goes: [], unkinded: [], inkNotChosen: [], chosenWithoutCheck: [], yellow: [], spotInk: [], disabledNotDashed: [], small: [], large: [], uneven: [], misdrawn: [], rowsAndLists: [] } as Record<string, string[]>;
      const forced = document.documentElement.getAttribute("data-density");
      const density = forced === "touch" || forced === "mouse" ? forced : window.matchMedia("(pointer: coarse), (any-pointer: coarse) and (hover: none)").matches ? "touch" : "mouse";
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
          face.matches("[aria-pressed=true], [aria-selected=true], [aria-checked=true], [data-on]") ||
          (input instanceof HTMLInputElement && (input.type === "radio" || input.type === "checkbox") && input.checked);
        const disabled = face.matches(":disabled, [aria-disabled=true]") || (input instanceof HTMLInputElement && input.disabled);
        const label = name(face);

        if (bg === INK && !chosen) out.inkNotChosen?.push(label);
        if (chosen && (kind === "choice" || kind === "toggle")) {
          const tick = face.querySelector(".op-tick");
          // The button between two boxes has room for its arrows alone: the boxes it does not loop go faint as well.
          if ((tick === null || !shown(tick)) && !face.matches(".explore-shape-pair")) out.chosenWithoutCheck?.push(label);
          if (bg !== INK) out.misdrawn?.push(`${label}: chosen, not filled with ink`);
        }
        if (chosen && kind === "check") {
          const tick = face.querySelector(".op-tick");
          if (tick === null || !shown(tick)) out.chosenWithoutCheck?.push(label);
        }
        if (kind === "go" && !disabled) out.goes?.push(`${kind}: ${label}`);
        if (bg === YELLOW) out.yellow?.push(`${kind}: ${label}`);
        const edges = [style.borderTopColor, style.borderRightColor, style.borderBottomColor, style.borderLeftColor].filter((_, i) => parseFloat([style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth][i] ?? "0") > 0);
        if (edges.some((c) => SPOTS.includes(c)) || SPOTS.includes(style.color) || bg === CYAN || SPOTS.slice(2).includes(bg)) out.spotInk?.push(label);
        if (disabled && kind !== "place" && kind !== "link" && kind !== "readout" && style.borderTopStyle !== "dashed") out.disabledNotDashed?.push(label);
        const box = face.getBoundingClientRect();
        // Touch: 44 px each way. A mouse: a list row 28 px tall, every other control 32, and none narrower than a row is tall (DX-02, 6.1 rule 6).
        const row = face.matches("[data-row]");
        const [across, down] = density === "touch" ? [44, 44] : [28, row ? 28 : 32];
        if (face.closest("[inert]") === null && (box.width < across - 0.5 || box.height < down - 0.5)) out.small?.push(`${label}: ${String(Math.round(box.width))}x${String(Math.round(box.height))}`);
        const large = face.matches(".op-button-large") || face.closest(".play-transport, .practice-transport") !== null;
        const most = density === "touch" ? (large ? 58 : 46) : row ? 30 : 34;
        // The progressions are what their page is about, and taller than the rows under them.
        const picker = face.closest("[data-part=presets]") !== null;
        const free = kind === "place" || kind === "link" || kind === "readout" || face.matches("textarea, .op-file, .hub-card, .hub-low, .basics-chord, .tuner-string, .lib-open-song, .lib-pick-row .op-check, .explore-shape, .riff-card, .practice-strum .op-field-button") || picker;
        if (!free && face.closest("[inert]") === null && box.height > most + 0.5) out.large?.push(`${label}: ${String(Math.round(box.width))}x${String(Math.round(box.height))}`);
        const exact = density === "touch" ? 44 : row ? 28 : 32;
        if (kind === "choice" && !large && !picker && face.closest("[inert]") === null && Math.abs(box.height - exact) > 0.25) out.uneven?.push(`${label}: ${String(box.height)} tall, not ${String(exact)}`);

        switch (kind) {
          case "command":
            // A hard print shadow in the color of its edge (DX-03), as deep as the look has it: 2 px, or none at all.
            // A box with a shape in it is a picture to press: the picked one has a heavy frame instead.
            if (!disabled && !face.matches(".explore-shape, .riff-card") && (!style.boxShadow.includes(`${style.borderTopColor} ${shadow} ${shadow} 0px`) || bg === INK)) out.misdrawn?.push(`${label}: a command has the print shadow of the look and no ink fill (${style.boxShadow})`);
            break;
          case "go":
            if (!disabled && (bg !== GO || style.color !== GO_INK || face.querySelector("svg") === null)) out.misdrawn?.push(`${label}: Go has its own color and lettering, and a glyph (${bg}, ${style.color})`);
            break;
          case "field":
            if (!(face instanceof HTMLInputElement && face.type === "range") && bg !== TINT && !disabled) out.misdrawn?.push(`${label}: a field is tinted (${bg})`);
            break;
          case "toggle": {
            const state = face.querySelector(".op-toggle-state, .play-loop-state");
            if (!face.matches(".explore-shape-pair") && (state === null || (state.textContent ?? "").trim() === "")) out.misdrawn?.push(`${label}: a toggle says its state in words`);
            break;
          }
          case "choice":
            if (style.boxShadow !== "none") out.misdrawn?.push(`${label}: a choice has no shadow`);
            break;
          case "place": {
            const current = face.matches("[aria-current=page], [aria-selected=true]");
            if (bg === INK) out.misdrawn?.push(`${label}: a place is never filled`);
            // The current place is marked by a bar of 3 px or more (DX-03), never by a fill.
            if (current && parseFloat(style.borderBottomWidth) < 3 && parseFloat(style.borderTopWidth) < 3 && !/inset/.test(style.boxShadow)) out.misdrawn?.push(`${label}: the current place has a bar under it`);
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
          if (!shown(set) || instrument(set) || set.matches("[data-list]")) continue;
          const radios = set.querySelectorAll("input[type=radio]").length;
          // What a page shows whole on purpose says so.
          if (radios > 5 && set.querySelector(".op-choice-row[data-all]") === null) out.rowsAndLists?.push(`"${set.querySelector("legend")?.textContent ?? set.getAttribute("aria-label") ?? ""}": a row of ${String(radios)} choices`);
        }
        for (const list of s.querySelectorAll("select")) {
          // "Lowest note" of a chord and the "Positions" of a scale are lists where the toolbar folds or has no room for a row.
          // In the thin column of a tablet every choice is a list, and so are those on the line over the progression and what narrows the songs.
          if (list.closest("[data-thin] .explore-rail, .practice-prog-lists, .lib-view") !== null) continue;
          if (shown(list) && !instrument(list) && list.closest(".explore-lowest") === null && list.labels[0]?.textContent !== "Positions" && list.options.length <= 5) out.rowsAndLists?.push(`"${list.labels[0]?.textContent ?? ""}": a list of ${String(list.options.length)}`);
        }
      }
      return { ...out, density } as unknown as Audit;
    },
    { selector: scope, instruments: INSTRUMENTS, kinds: KINDS, colors: COLORS, shadow: `${String(look.shadow)}px` },
  );
}
