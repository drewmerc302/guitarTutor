/**
 * What every page-side harness calls before it mounts. The page was opened on
 * the real app, which runs from src/app/main.tsx; a harness that only moved
 * the app's root off the page would leave its effects, listeners, timers and
 * session subscriptions running beside the screen under test. Importing main
 * here resolves to the module the page already loaded, so this stops that app
 * and does not start another.
 */
import { stopApp } from "../../src/app/main";

/** Stops the app's own copy; calling it again does nothing. Do it before reading the app's session, because stopping the app pauses and stops what it was running. */
export function takeOver(): void {
  stopApp();
}
