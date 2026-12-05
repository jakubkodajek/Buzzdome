// What the welcome screen decides on the projector, kept apart from its
// component so it can be tested without a window.

import { otherSoundPlays } from "../audio/show-sounds";
import type { GameView, NowPlaying } from "../types";

/**
 * Whether the welcome screen's intro video plays with its sound now: when
 * the core says it sounds (`GameView.introSound`, `Game::intro_sound`) and
 * no other sound plays, here the media player's sound or video.
 */
export function introSounds(view: GameView, now: NowPlaying | null): boolean {
  return view.introSound && !otherSoundPlays(view, false, now);
}
