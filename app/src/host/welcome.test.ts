import { describe, expect, it } from "vitest";
import { DEFAULT_WELCOME } from "../bindings/Constants";
import type { NowPlaying } from "../types";
import { welcomePreviewView } from "./preview";
import { introSounds } from "./welcome";

describe("the welcome video's sound", () => {
  const welcome = { ...DEFAULT_WELCOME, on: true, intro: "media/loop.mp4", introSound: true };
  const view = { ...welcomePreviewView(welcome, "Quiz", 3), introSound: true };
  const playing = (kind: NowPlaying["kind"], sinceMs: number | null): NowPlaying => ({ id: 1, reference: "media/x", kind, positionMs: 0, sinceMs });

  it("sounds only when the core says so and nothing else plays", () => {
    expect(introSounds(view, null)).toBe(true);
    expect(introSounds({ ...view, introSound: false }, null)).toBe(false);
    // The media player's sound or video takes its place; a picture or a paused sound does not.
    expect(introSounds(view, playing("audio", 0))).toBe(false);
    expect(introSounds(view, playing("video", 0))).toBe(false);
    expect(introSounds(view, playing("image", 0))).toBe(true);
    expect(introSounds(view, playing("audio", null))).toBe(true);
  });
});
