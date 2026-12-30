/** The microphone, or the guitar plugged into the computer: for the tuner, and only while it is open. Nothing is recorded or sent anywhere. */

import { PITCH_SAMPLES, pitchOf } from "./pitch";
import { setPlaybackAudioSession } from "./unlock";

/** Why there is nothing to listen with: the address is not a secure one, the player or the browser said no, or no microphone was found. */
export type NoMicrophone = "insecure" | "refused" | "none";

export interface Microphone {
  /** The pitch in hertz of what is heard just now, or `null`. */
  hear(): number | null;
  close(): void;
}

/** iOS lets a page record only in a session of this kind; the usual one is for playing. */
function recordingSession(): void {
  const session = (navigator as { audioSession?: { type?: string } }).audioSession;
  try {
    if (session !== undefined) session.type = "play-and-record";
  } catch {
    // Without it the browser does as it does.
  }
}

/** Asks for the microphone and opens it, on the audio context of the page. Never rejects. */
export async function openMicrophone(ctx: AudioContext): Promise<Microphone | NoMicrophone> {
  // A page that is not on a secure address has no `mediaDevices` at all.
  const devices = navigator.mediaDevices as MediaDevices | undefined;
  if (devices === undefined) return window.isSecureContext ? "none" : "insecure";
  recordingSession();
  let stream: MediaStream;
  try {
    // What is made for speech would bend and swallow the sound of a string.
    stream = await devices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (error) {
    setPlaybackAudioSession();
    return error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError") ? "refused" : "none";
  }
  const source = ctx.createMediaStreamSource(stream);
  const ear = ctx.createAnalyser();
  ear.fftSize = PITCH_SAMPLES;
  source.connect(ear);
  const samples = new Float32Array(PITCH_SAMPLES);
  return {
    hear() {
      ear.getFloatTimeDomainData(samples);
      return pitchOf(samples, ctx.sampleRate);
    },
    close() {
      source.disconnect();
      for (const track of stream.getTracks()) track.stop();
      setPlaybackAudioSession();
    },
  };
}

