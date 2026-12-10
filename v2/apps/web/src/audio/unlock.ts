/**
 * Audio unlock (02 section 7, iOS): browsers start an AudioContext
 * suspended until a user gesture, and iOS mutes Web Audio with the silent
 * switch unless the page's audio session is "playback".
 */

/** Gestures that may resume a suspended context. */
const GESTURES = ["pointerdown", "keydown", "touchend"] as const;

/** What {@link unlockAudio} reports. */
export interface AudioUnlock {
  /** The context's state right now (`suspended`, `running`, `closed`, or a browser-specific value such as `interrupted`). */
  readonly state: string;
  /** Resolves the first time the context is running. */
  readonly ready: Promise<void>;
  /** Removes every listener. */
  dispose(): void;
}

/** Options of {@link unlockAudio}. */
export interface UnlockOptions {
  /** Where gestures are listened for; default `window`. */
  target?: EventTarget;
  /** Called with the context's state whenever it changes (and once at the start). */
  onState?: (state: string) => void;
}

/**
 * Sets `navigator.audioSession.type = "playback"` where the Audio Session API
 * exists (Safari 17 and later), so the iOS silent switch does not mute
 * practice. Returns whether it was set. Feature-detected; never throws.
 */
export function setPlaybackAudioSession(nav: unknown = globalThis.navigator): boolean {
  const session = (nav as { audioSession?: { type?: string } } | undefined)?.audioSession;
  if (session === undefined || session === null || typeof session !== "object" || !("type" in session)) return false;
  try {
    session.type = "playback";
    return session.type === "playback";
  } catch {
    return false;
  }
}

/**
 * Keeps `ctx` running: sets the playback audio session, and whenever the
 * context is not running (suspended at first, or interrupted later, as iOS
 * does on a call) resumes it on the next pointerdown, keydown or touchend.
 * Inside the gesture it also starts a one-sample silent buffer, which older
 * iOS versions need before they let a context make sound. Reports every state
 * change through `onState`.
 */
export function unlockAudio(ctx: AudioContext, opts: UnlockOptions = {}): AudioUnlock {
  const target = opts.target ?? globalThis.window;
  setPlaybackAudioSession();
  let resolveReady: () => void = () => undefined;
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve;
  });
  let armed = false;

  const onGesture = (): void => {
    if (ctx.state === "running" || ctx.state === "closed") return;
    try {
      const silent = ctx.createBufferSource();
      silent.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      silent.connect(ctx.destination);
      silent.start();
    } catch {
      // A closed or broken context: resume() below reports it.
    }
    void ctx.resume().catch(() => undefined);
  };

  const arm = (on: boolean): void => {
    if (on === armed || target === undefined) return;
    armed = on;
    for (const type of GESTURES) {
      if (on) target.addEventListener(type, onGesture, { capture: true, passive: true });
      else target.removeEventListener(type, onGesture, { capture: true });
    }
  };

  const update = (): void => {
    const state: string = ctx.state;
    if (state === "running") resolveReady();
    arm(state !== "running" && state !== "closed");
    opts.onState?.(state);
  };

  ctx.addEventListener("statechange", update);
  update();

  return {
    get state() {
      return ctx.state as string;
    },
    ready,
    dispose() {
      ctx.removeEventListener("statechange", update);
      arm(false);
    },
  };
}
