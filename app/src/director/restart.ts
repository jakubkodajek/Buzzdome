import type { StringKey } from "../i18n";
import type { Command, GameView } from "../types";

/**
 * What answering "Restart the question?" does: a command to give, a notice
 * to show, or nothing. A notice that the question did not start again is
 * a caution (`warn`); one that it already had is news (`info`).
 */
export type RestartOutcome = { command: Command } | { notice: StringKey; tone: "info" | "warn" } | null;

/** The question a restart was asked for: its slide, and whether asking paused its clock. */
export type RestartAsked = { slideIndex: number; pausedClock: boolean };

/**
 * The pause that asking "Restart the question?" gives first, so time cannot
 * run out while the quizmaster decides; null while the clock does not run.
 * It goes past the window's step guard, which would drop it right after
 * another step, so it carries the step it was meant for (`seen`): the
 * backend drops it once the show has taken another step since.
 */
export function restartPause(view: GameView): { command: Command; seen: number } | null {
  return view.controls.pauseClock ? { command: { type: "pauseClock" }, seen: view.stepNo } : null;
}

/**
 * What the quizmaster's answer to "Restart the question?" does, decided
 * from the show as it is once they answer (`now`): it may have moved on
 * while the dialog was open, also to another question (the projector's
 * keys step the show), which the answer never touches. No resumes only a
 * clock that asking paused, and only while it is still paused; if the
 * question closed meanwhile on that paused clock, the step the quiz takes
 * by itself once everyone answered is held (rules version 9), so No tells
 * that it now waits for Next (`restartStepHeld`). Yes
 * restarts the question if it still can start again, else tells why it
 * does not (`tooLateNotice`).
 */
export function restartOutcome(yes: boolean, asked: RestartAsked, now: GameView | null): RestartOutcome {
  const same = now !== null && now.slideIndex === asked.slideIndex ? now : null;
  if (!yes) return noOutcome(asked, same);
  if (same?.controls.restartQuestion) return { command: { type: "restartQuestion" } };
  const notice = tooLateNotice(same);
  return { notice, tone: notice === "restartAlreadyDone" ? "info" : "warn" };
}

/** What No does on the question asked about, as it is now (`same`, null once the show left it). */
function noOutcome(asked: RestartAsked, same: GameView | null): RestartOutcome {
  if (!asked.pausedClock || !same) return null;
  if (same.controls.resumeClock) return { command: { type: "resumeClock" } };
  const held = same.phase.phase === "question" && same.phase.step === "closed" && same.autoStep === null && same.settings.allAnswered !== "wait";
  return held ? { notice: "restartStepHeld", tone: "warn" } : null;
}

/** Why the question asked about no longer starts again, worded from where it is now: none once the show left it. */
function tooLateNotice(now: GameView | null): StringKey {
  if (now?.phase.phase !== "question") return "restartMovedOn";
  return now.phase.step === "ready" ? "restartAlreadyDone" : "restartTooLate";
}
