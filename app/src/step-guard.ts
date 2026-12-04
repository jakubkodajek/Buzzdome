// One step of the show per key press or click. A double press, a double
// click or a press made before the new step is on screen must not run the
// step after it unseen: a Space too many on a question starts its clock
// and closes it with no answers.

import type { Command } from "./types";

/**
 * Commands that move the show on, each meant for the step the quizmaster
 * saw. Not `restartQuestion`: the quizmaster confirms it first, so no press
 * runs it unseen, and the clock paused just before it does not hold it up.
 */
const STEP_COMMANDS: ReadonlySet<Command["type"]> = new Set([
  "next",
  "goTo",
  "goToFinal",
  "startOver",
  "closeQuestion",
  "judgeRight",
  "judgeWrong",
  "pauseClock",
  "resumeClock",
  "playVideo",
  "showLeaderboard",
]);

/**
 * How long after a step command is answered another one is dropped: less
 * than a person takes to see the new step and react to it. Counted from the
 * answer, so a slow journal write does not use it up.
 */
export const STEP_PAUSE_MS = 300;

export interface StepGuard {
  /**
   * Sends `command` with `send`, unless it moves the show on while the last
   * such command is unanswered or less than `STEP_PAUSE_MS` after its
   * answer: it is dropped then, and the result is null. A command that
   * moves the show on is sent with the step on screen (`seen`), so the show
   * drops it if it took another step before the window showed it.
   */
  send(command: Command, send: (seen: number | null) => Promise<void>): Promise<void> | null;
  /**
   * A new step (`GameView.stepNo`) is on screen, whoever took it: a step
   * command less than `STEP_PAUSE_MS` after it was meant for the step
   * before, as when the show took a step by itself (time up, or everyone
   * answered).
   */
  shown(step: number): void;
  /**
   * Flips a switch of the running show with `flip` (reading out on or off),
   * unless the last flip was less than `STEP_PAUSE_MS` ago: a double click
   * would switch it back, and a switch that the show waits on would also
   * take the step after it. Steps do not hold it up. Returns whether it
   * flipped.
   */
  flip(flip: () => void): boolean;
}

// eslint-disable-next-line no-restricted-properties -- the spacing of this window's own presses, not the show clock
export function createStepGuard(now: () => number = () => performance.now()): StepGuard {
  let unanswered = false;
  /** When the last step command was answered. */
  let lastMs = -Infinity;
  /** The step on screen; null until the first view. */
  let seen: number | null = null;
  /** When a switch was last flipped (`flip`). */
  let flippedMs = -Infinity;
  return {
    send(command, send) {
      if (!STEP_COMMANDS.has(command.type)) return send(null);
      if (unanswered || now() - lastMs < STEP_PAUSE_MS) return null;
      unanswered = true;
      return send(seen).finally(() => {
        unanswered = false;
        lastMs = now();
      });
    },
    shown(step) {
      seen = step;
      lastMs = Math.max(lastMs, now());
    },
    flip(flip) {
      if (now() - flippedMs < STEP_PAUSE_MS) return false;
      flippedMs = now();
      flip();
      return true;
    },
  };
}
