import { describe, expect, it } from "vitest";
import { STAGE_HEIGHT } from "../bindings/Constants";
import { newSlide } from "../editor/slides";
import type { QuestionSlide, Slide } from "../types";
import { answersClearOf, BUZZ_BAR_HEIGHT, clearOfBand, heldAboveBand, footBand, FOOT_GAP, JOKER_STRIP_HEIGHT, partsOf, placedObjects } from "./layout";

const everyone = newSlide("question", "q") as QuestionSlide;
const fastest: QuestionSlide = { ...everyone, mode: "fastestFinger" };

describe("the band a bar slides into", () => {
  it("is the buzz bar's on a fastest-finger question, the joker strip's when jokers are on, else none", () => {
    expect(footBand(fastest, false)).toEqual({ x: 0, y: STAGE_HEIGHT - BUZZ_BAR_HEIGHT, w: 1920, h: BUZZ_BAR_HEIGHT });
    expect(footBand(fastest, true)?.h).toBe(BUZZ_BAR_HEIGHT);
    expect(footBand(everyone, true)).toEqual({ x: 0, y: STAGE_HEIGHT - JOKER_STRIP_HEIGHT, w: 1920, h: JOKER_STRIP_HEIGHT });
    expect(footBand(everyone, false)).toBeNull();
    expect(footBand(newSlide("billboard", "b"), true)).toBeNull();
  });

  it("is clear of a question's default frames", () => {
    const band = footBand(fastest, true)!;
    for (const { frame } of partsOf("question")) expect(frame.y + frame.h).toBeLessThanOrEqual(band.y - FOOT_GAP);
  });
});

describe("answers kept clear of the band", () => {
  const band = footBand(fastest, false)!;
  const limit = band.y - FOOT_GAP;

  it("stay where they are above it", () => {
    const frame = { x: 100, y: 500, w: 1700, h: limit - 500 };
    expect(clearOfBand(frame, band)).toBe(frame);
    expect(clearOfBand({ x: 0, y: 900, w: 10, h: 180 }, null)).toEqual({ x: 0, y: 900, w: 10, h: 180 });
  });

  it("are cut at the gap when most of them stays, else lifted", () => {
    expect(clearOfBand({ x: 110, y: 700, w: 1700, h: 380 }, band)).toEqual({ x: 110, y: 700, w: 1700, h: limit - 700 });
    expect(clearOfBand({ x: 110, y: 800, w: 1700, h: 280 }, band)).toEqual({ x: 110, y: limit - 280, w: 1700, h: 280 });
    // Lifted no higher than the stage's top: cut there.
    expect(clearOfBand({ x: 0, y: 600, w: 1920, h: 1080 }, band)).toEqual({ x: 0, y: 0, w: 1920, h: limit });
    // Never cut below the smallest frame: a small one just under the limit is lifted.
    expect(clearOfBand({ x: 0, y: limit - 12, w: 200, h: 24 }, band)).toEqual({ x: 0, y: limit - 24, w: 200, h: 24 });
  });

  it("stop at the band as they are moved or resized", () => {
    expect(heldAboveBand({ x: 110, y: 800, w: 1700, h: 280 }, band, false)).toEqual({ x: 110, y: limit - 280, w: 1700, h: 280 });
    expect(heldAboveBand({ x: 110, y: 700, w: 1700, h: 380 }, band, true)).toEqual({ x: 110, y: 700, w: 1700, h: limit - 700 });
    expect(heldAboveBand({ x: 110, y: 300, w: 1700, h: 280 }, band, false)).toEqual({ x: 110, y: 300, w: 1700, h: 280 });
  });

  it("only the answers move, in a free layout", () => {
    const slide: Slide = {
      ...fastest,
      layout: [
        { kind: "part", part: "answers", x: 40, y: 760, w: 1840, h: 320 },
        { kind: "text", text: "foot note", x: 40, y: 1000, w: 600, h: 60 },
      ],
    };
    const objects = answersClearOf(placedObjects(slide)!, band);
    const answers = objects.find((o) => o.kind === "part" && o.part === "answers")!;
    expect(answers.frame.y + answers.frame.h).toBe(limit);
    expect(objects.find((o) => o.kind === "text")!.frame).toEqual({ x: 40, y: 1000, w: 600, h: 60 });
  });
});
