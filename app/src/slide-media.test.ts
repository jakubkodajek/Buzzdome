import { describe, expect, it } from "vitest";
import { newSlide } from "./editor/slides";
import { drawnMedia, firstFailure } from "./slide-media";
import type { Slide } from "./types";

const toUrl = (reference: string | null) => (reference ? `asset://${reference}` : null);
const none = () => false;

describe("drawnMedia", () => {
  const question = newSlide("question", "q");
  const withPicture = { ...question, picture: "media/a.png" } as Slide;
  const withBoth = { ...withPicture, video: { file: "media/b.webm" } } as Slide;

  it("draws the slide's video, else its picture, else nothing", () => {
    expect(drawnMedia(question, toUrl, none)).toBeNull();
    expect(drawnMedia(withPicture, toUrl, none)).toEqual({ kind: "picture", url: "asset://media/a.png", file: "media/a.png" });
    expect(drawnMedia(withBoth, toUrl, none)).toEqual({ kind: "video", url: "asset://media/b.webm", file: "media/b.webm" });
  });

  // AD-34: a file that failed to load leaves no empty frame, so the screen lays out as without it.
  it("leaves out a file that failed: a failed video gives way to the picture, a failed picture to nothing", () => {
    const failed = (url: string) => url.endsWith(".webm") || url.endsWith(".png");
    expect(drawnMedia(withBoth, toUrl, (url) => url.endsWith(".webm"))?.kind).toBe("picture");
    expect(drawnMedia(withBoth, toUrl, failed)).toBeNull();
    expect(drawnMedia(withPicture, toUrl, failed)).toBeNull();
  });

  it("draws nothing without a media folder", () => {
    expect(drawnMedia(withBoth, () => null, none)).toBeNull();
  });
});

describe("firstFailure", () => {
  it("is true once for each file with each media folder", () => {
    expect(firstFailure("/quiz-1", "asset://zero.png")).toBe(true);
    expect(firstFailure("/quiz-1", "asset://zero.png")).toBe(false);
    expect(firstFailure("/quiz-2", "asset://zero.png")).toBe(true);
    expect(firstFailure("/quiz-1", "asset://other.png")).toBe(true);
  });
});
