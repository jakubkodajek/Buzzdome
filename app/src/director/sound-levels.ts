// The level each sound channel was last heard at in this window, so that
// a muted channel comes back where it was: from its name in the sound
// controls, or from the check before a show.

import { MAX_PLAYER_VOLUME } from "../bindings/Constants";
import type { SoundChannel } from "../types";

export interface LevelMemory {
  /** Notes `level` as the channel's, kept when it is heard (above 0). */
  note(channel: SoundChannel, level: number): void;
  /** The level a muted channel comes back at: the last one heard, else full. */
  back(channel: SoundChannel): number;
}

export function createLevelMemory(): LevelMemory {
  const heard: Partial<Record<SoundChannel, number>> = {};
  return {
    note(channel, level) {
      if (level > 0) heard[channel] = level;
    },
    back: (channel) => heard[channel] ?? MAX_PLAYER_VOLUME,
  };
}

/** The Director's memory of the levels, shared by the sound controls and the check before a show. */
export const levelMemory = createLevelMemory();
