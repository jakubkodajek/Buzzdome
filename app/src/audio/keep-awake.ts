// Keeps the window's audio output sounding while a show runs, so that the
// first words the voice reads and the first moment of an effect are heard.
// After a while of silence the browser engine hands the sound device back
// (Chromium's `SilentSinkSuspender` does so for an audio context that only
// renders silence), and many outputs go to sleep on their own: HDMI to a
// projector, USB and Bluetooth speakers, and sound chips that save power.
// Waking takes a moment, and what plays meanwhile is lost: the start of
// the reading. A noise far below hearing keeps the output awake.

import { useEffect } from "react";
import { api } from "../api";
import { thrownText } from "../messages";
import { audioContext } from "./context";

/**
 * How loud the noise is, in dBFS: a couple of steps of a 16-bit output, so
 * that it is not rounded to silence, and far below what a hall hears over
 * its own noise [no source - extrapolation from 16-bit steps of -96 dBFS].
 */
export const AWAKE_NOISE_DBFS = -84;
/** How long the noise is before it repeats, in seconds. */
const NOISE_S = 1;

let holders = 0;
let playing: { source: AudioBufferSourceNode; level: GainNode } | null = null;

/** Noise of `seconds` at a peak of 1, the same each time it is made (a fixed seed). */
function noise(context: BaseAudioContext, seconds: number): AudioBuffer {
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * seconds), context.sampleRate);
  const samples = buffer.getChannelData(0);
  let seed = 1;
  for (let i = 0; i < samples.length; i++) {
    // A linear congruential generator (Numerical Recipes' constants): enough for noise.
    seed = (seed * 1664525 + 1013904223) >>> 0;
    samples[i] = (seed / 2 ** 32) * 2 - 1;
  }
  return buffer;
}

/** Keeps the output awake until the returned function is called; holders share one noise. */
export function keepOutputAwake(): () => void {
  // The noise starts before this holder counts, so that a failure to start it leaves no holder behind.
  if (playing === null) {
    const context = audioContext();
    const source = new AudioBufferSourceNode(context, { buffer: noise(context, NOISE_S), loop: true });
    const level = new GainNode(context, { gain: 10 ** (AWAKE_NOISE_DBFS / 20) });
    source.connect(level);
    level.connect(context.destination);
    source.start();
    playing = { source, level };
  }
  holders++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders--;
    if (holders > 0 || !playing) return;
    playing.source.stop();
    playing.level.disconnect();
    playing = null;
  };
}

/**
 * Keeps the output awake while `on`. A window whose audio cannot start
 * plays on without it: the failure goes to the log, never to the screen.
 */
export function useKeepOutputAwake(on: boolean) {
  useEffect(() => {
    if (!on) return;
    try {
      return keepOutputAwake();
    } catch (error) {
      void api.logProblem(`keeping the sound output awake failed: ${thrownText(error)}`).catch(() => undefined);
    }
  }, [on]);
}
