/** The hands-free keys of 04 section 8: keyboard and page-turner pedals. Pedals send Page Up and Page Down. */

import type { ShortcutKeys } from "@gt/contracts";
import type { KeyBinding, KeyPress, Screen } from "./types";

export const KEY_MAP: readonly KeyBinding[] = [
  { action: "toggle-play", keys: [" "], keyLabel: "Space", label: "Play or pause a song, start or stop a drill. In Step mode: the next note.", screens: ["play", "practice"] },
  { action: "advance", keys: ["PageDown"], keyLabel: "Page Down (pedal right)", label: "Play or pause. In Step mode: the next note.", screens: ["play"] },
  { action: "back", keys: ["PageUp"], keyLabel: "Page Up (pedal left)", label: "Back to the start, or to the start of the loop. In Step mode: the note before.", screens: ["play"] },
  { action: "faster", keys: ["ArrowUp", "ArrowRight"], keyLabel: "Up or Right arrow", label: "Faster. In Step mode: the next note.", screens: ["play"] },
  { action: "slower", keys: ["ArrowDown", "ArrowLeft"], keyLabel: "Down or Left arrow", label: "Slower. In Step mode: the note before.", screens: ["play"] },
  { action: "loop-bar", keys: ["l"], keyLabel: "L", label: "Loop this bar, or stop looping it.", screens: ["play"] },
  { action: "toggle-stage", keys: ["f"], keyLabel: "F", label: "Stand view on or off.", screens: ["play"] },
];

const PEDAL_MAP: readonly KeyBinding[] = KEY_MAP.filter((b) => b.keys.every((k) => k === " " || k.startsWith("Page")));

/** The bindings that work with a setting. */
export const keyMapOf = (keys: ShortcutKeys): readonly KeyBinding[] => (keys === "all" ? KEY_MAP : PEDAL_MAP);

/** Keys a focused button or link uses itself. */
const CONTROL_KEYS: readonly string[] = [" ", "Enter"];
/** Actions that make sense while the key is held down. */
const REPEATING: readonly string[] = ["faster", "slower"];

/** The binding a key press runs on a screen, or `undefined` to leave the key to the browser. */
export function bindingFor(press: KeyPress, screen: Screen, map: readonly KeyBinding[] = KEY_MAP): KeyBinding | undefined {
  if (press.modified || press.focus === "text" || (press.focus === "control" && CONTROL_KEYS.includes(press.key))) return undefined;
  const key = press.key.length === 1 ? press.key.toLowerCase() : press.key;
  const binding = map.find((b) => b.keys.includes(key) && b.screens.includes(screen));
  return binding === undefined || (press.repeat && !REPEATING.includes(binding.action)) ? undefined : binding;
}
