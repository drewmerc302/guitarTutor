/** Puts the parts of the session together. */

import { createLessons, type Lessons } from "./basics";
import { createCore } from "./core";
import type { SessionDeps } from "./deps";
import { createExplorer } from "./explore";
import { tour } from "./tour";
import { createLibrary, type Library } from "./library";
import { createPlayer, type Loaded, type Player } from "./play";
import { FIRST_TEMPO, createPractice, type Practice } from "./practice";
import { createShell } from "./shell";
import { createTuner } from "./tuner";
import { createJam } from "./jam";
import { createLicks } from "./licks";
import { createTechnique } from "./technique";
import type { Place, Screen, ScreenSession, Session } from "./types";

const SCREENS: readonly Screen[] = ["play", "practice", "library"];
const A = { letter: "A", accidental: 0 } as const;

/** Builds the app's one session on its dependencies. Nothing sounds, and no audio engine is made, before a command needs it. */
export function createSession(deps: SessionDeps): Session {
  const core = createCore(deps);
  // The parts call each other only from commands, when all of them exist.
  const parts: { library?: Library; player?: Player; practice?: Practice } = {};
  const explorer = createExplorer(core, () => parts.practice?.sounds() ?? false);
  const showInPlayer = (loaded: Loaded): void => {
    parts.player?.load(loaded);
    deps.navigate("play");
  };

  const library = createLibrary(core, {
    explorer,
    play: showInPlayer,
    openInPlayer: (id) => player.commands.openItem(id),
    openSheet: (id) => practice.openSong(id),
    openProgression: (item, recipe) => practice.openProgression(item, recipe),
    openExercise: (item) => practice.openExercise(item),
    openLicks: (recipe) => licks.open(recipe),
    onItemChanged(id, names) {
      parts.player?.itemChanged(id, names);
      if (names === null) parts.practice?.songGone(id);
    },
  });
  parts.library = library;
  const player = createPlayer(core, {
    open: library.open,
    silenceOthers() {
      parts.practice?.silence();
      quietBand();
    },
    logSong: (id, title, minutes, bpm) => parts.practice?.logSong(id, title, minutes, bpm),
    showWords(id, bar, bpm) {
      const r = practice.openSongAt(id, bar, bpm);
      if (r.ok) deps.navigate("practice");
      return r;
    },
    bookmarks: library.bookmarks,
    setBookmarks: library.setBookmarks,
  });
  parts.player = player;
  const silencePlayer = (): void => {
    player.pause();
    quietBand();
  };
  const practice = createPractice(core, {
    explorer,
    play: showInPlayer,
    silencePlayer,
    add: library.add,
    savedAs: library.savedAs,
    made: library.made,
    isAs: library.isAs,
    update: library.update,
    progressions: library.progressions,
    openItem: (id) => void library.commands.openItem(id),
    titles: library.titles,
    song: library.sheet,
    sheets: library.sheets,
    setTiming: library.setTiming,
  });
  parts.practice = practice;
  /** The first lessons, from the first time one is opened. */
  let lessons: { of: Lessons; screens: ScreenSession } | undefined;
  /** Told when the lessons start or stop a sound; the listener comes before they are made. */
  const heard = new Set<() => void>();
  const makeLessons = (): NonNullable<typeof lessons> => {
    if (lessons === undefined) {
      const of = createLessons(core, { play: showInPlayer, silencePlayer }, quiet);
      for (const listener of heard) of.practice.subscribe(listener);
      lessons = { of, screens: { play: player, explore: of.explore, practice: of.practice, tuner: of.tuner, library, shell, jam, licks, technique } };
    }
    return lessons;
  };
  const silencePractice = (): void => {
    quietBand();
    practice.silence();
    explorer.silence();
    lessons?.of.practice.silence();
    lessons?.of.explore.silence();
  };
  const quiet = (): void => {
    silencePractice();
    player.pause();
  };
  const tuner = createTuner(core, quiet);
  const jam = createJam(core, { quiet, log: practice.logJam });
  const licks = createLicks(core, {
    quiet,
    log: practice.logLick,
    add: library.add,
    savedAs: library.savedAs,
    jam(lick, tonic) {
      jam.withLick(lick, tonic);
      deps.navigate("practice", "jam");
    },
  });
  const technique = createTechnique(core, { quiet, log: practice.logTechnique });
  /** What is played with the sounds of the band. */
  const bands = [jam, licks, technique];
  const quietBand = (): void => {
    for (const { commands } of bands) commands.pause();
  };

  library.onStale(practice.refresh);
  library.onStale(player.refresh);
  /** A minor pentatonic, box 1, at the first tempo, with no speed trainer, ready to start. */
  const firstDrill = (): void => {
    practice.commands.changeDrill("scale");
    explorer.commands.setLens({ type: "scale", scale: "minor-pentatonic" });
    explorer.commands.setKey(A, "aeolian");
    explorer.commands.setPositionSystem("box");
    practice.commands.setTrainer(null);
    practice.commands.setTempo(FIRST_TEMPO);
  };

  const shell = createShell(core, {
    player,
    practice: {
      reread: practice.reread,
      playing: () => bands.some((b) => b.getState().playing !== "no") || practice.getState().playing !== null || (lessons !== undefined && lessons.of.practice.getState().playing !== null),
      subscribe(listener) {
        heard.add(listener);
        lessons?.of.practice.subscribe(listener);
        const stops = [practice, ...bands].map((b) => b.subscribe(listener));
        return () => stops.forEach((stop) => stop());
      },
    },
    library: () => loaded.then(
      () => library,
      () => library,
    ),
    silence: quiet,
    startOver(screen) {
      if (screen === "play") {
        player.commands.pause();
        player.commands.clearLoop();
        player.commands.setSpeed(1);
        // The loop is gone, so this is the start of the piece.
        player.commands.backToStart();
      } else if (screen === "practice") firstDrill();
    },
  });
  const unheard = deps.tabs?.listen(() => {
    void core.reread();
    library.rereadLists();
    practice.rereadLog();
    lessons?.of.practice.rereadLog();
  });
  const keptScreen = core.kept("screen");
  /** Where the last visit ended, if what it left is a place. */
  const left = ((): Place | null => {
    const text = keptScreen.read();
    // Explore was a screen of its own until it became Practice.
    if (text === "explore") return "practice";
    if (text === "cards") return text;
    return SCREENS.find((s) => s === text) ?? null;
  })();

  const loaded = Promise.all([core.load(), library.load()]).then(() => undefined);
  // The player goes back to where the last visit was once the Library is read, and `ready` waits for that.
  const ready = loaded.then(
    () => player.restore(true),
    () => player.restore(false).then(() => loaded),
  );

  /** One line about what came back on a screen, or `null` when there is nothing to say. */
  function restoredWords(screen: Screen): { screen: Screen; text: string } | null {
    const say = (what: string): { screen: Screen; text: string } => ({ screen, text: `Back where you left off: ${what}.` });
    if (screen === "play") {
      const { status, nowPlaying, transport } = player.getState();
      if (status !== "ready" || nowPlaying === null || transport === null) return null;
      const speed = Math.round(transport.speed * 100);
      const loop = transport.loop;
      const parts = [
        nowPlaying.title,
        `bar ${String(transport.bar)}`,
        ...(speed < 100 ? [`at ${String(speed)}% speed`] : []),
        ...(loop === null ? [] : [loop.fromBar === loop.toBar ? `looping bar ${String(loop.fromBar)}` : `looping bars ${String(loop.fromBar)} to ${String(loop.toBar)}`]),
      ];
      return say(parts.join(", "));
    }
    if (screen === "practice") {
      const { drill: now, topic, tempo, metronome } = practice.getState();
      // These two open on the same thing in every session.
      if (topic === "scales" || topic === "progressions") return null;
      return say(`${now.title}, at ${String(tempo)} bpm${metronome.trainer === null ? "" : ", speeding up by itself"}`);
    }
    return null;
  }

  return {
    play: player,
    explore: explorer,
    practice,
    library,
    shell,
    tuner,
    jam,
    licks,
    technique,
    ready,
    left,
    async restore() {
      await ready;
      const place = left ?? "cards";
      shell.setRestored(place === "cards" ? null : restoredWords(place));
      return place;
    },
    enterScreen(place) {
      keptScreen.write(place);
      const screen = place === "cards" ? "practice" : place;
      shell.shown(screen);
      const from = core.screen();
      if (from === screen) return;
      if (from === "play") {
        player.leave();
        tour.show(null);
      }
      if (from === "practice") {
        silencePractice();
        tuner.commands.stop();
        technique.commands.deaf();
        lessons?.of.tuner.commands.stop();
      }
      core.setScreen(screen);
    },
    lessons: () => makeLessons().screens,
    openFirstSong: (id) => makeLessons().of.practice.openSong(id),
    turnTo(pages) {
      // What sounds ends first: that is when its minutes go into the history, which the other one then reads.
      silencePractice();
      (pages === "lessons" ? lessons?.of.practice : practice)?.rereadLog();
    },
    setWindowSize: shell.setWindowSize,
    async flush() {
      await Promise.all([core.flush(), library.settled()]);
    },
    dispose() {
      unheard?.();
      shell.dispose();
      tuner.commands.stop();
      lessons?.of.tuner.commands.stop();
      quietBand();
      technique.commands.deaf();
      practice.dispose();
      lessons?.of.practice.dispose();
      player.dispose();
      core.dismissToast();
      library.dispose();
      core.storage.close();
    },
  };
}
