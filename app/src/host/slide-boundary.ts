// What the projector's slide error boundary starts afresh on, kept apart
// from its component so it can be tested without a window.

import type { GameView } from "../types";

/**
 * The key of the boundary round the projector's slide: one per slide and
 * phase, as the welcome screen, the registration and the first slide all
 * have slide 0. The steps of a slide keep the key; the boundary tries
 * again on each of them through its `resetOn` (`GameView.stepNo`).
 */
export function slideBoundaryKey(view: GameView): string {
  return `${view.slideIndex}:${view.phase.phase}`;
}
