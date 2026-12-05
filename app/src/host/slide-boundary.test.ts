import { describe, expect, it } from "vitest";
import { DEFAULT_WELCOME } from "../bindings/Constants";
import { newSlide } from "../editor/slides";
import { previewView, registrationPreviewView, welcomePreviewView } from "./preview";
import { slideBoundaryKey } from "./slide-boundary";

describe("the projector's slide boundary", () => {
  const welcome = welcomePreviewView({ ...DEFAULT_WELCOME, on: true }, "Quiz", 3);
  const lobby = registrationPreviewView("Quiz", 3);
  const first = previewView(newSlide("question", "q"), 0, 3, "Quiz");

  it("starts afresh on the welcome screen, the registration and the first slide, which share slide 0", () => {
    expect([welcome.slideIndex, lobby.slideIndex, first.slideIndex]).toEqual([0, 0, 0]);
    expect(new Set([slideBoundaryKey(welcome), slideBoundaryKey(lobby), slideBoundaryKey(first)]).size).toBe(3);
  });

  it("keeps one boundary through the steps of a slide", () => {
    const ready = { ...first, phase: { phase: "question" as const, step: "ready" as const }, stepNo: 4 };
    const revealed = { ...first, phase: { phase: "question" as const, step: "revealed" as const, winner: null }, stepNo: 5 };
    expect(slideBoundaryKey(ready)).toBe(slideBoundaryKey(revealed));
    expect(slideBoundaryKey({ ...ready, slideIndex: 1 })).not.toBe(slideBoundaryKey(ready));
  });
});
