import { describe, expect, it } from "vitest";
import { FIT_FLOOR, fitScale, overflowsBox } from "./fit-text";

describe("fitScale", () => {
  it("keeps text that fits at its size", () => {
    expect(fitScale(() => false)).toBe(1);
  });

  it("draws text that does not fit as large as it fits", () => {
    expect(fitScale((scale) => scale > 0.8)).toBe(0.8);
    expect(fitScale((scale) => scale > 0.75)).toBe(0.75);
  });

  it("stops at the floor when nothing fits", () => {
    const tried: number[] = [];
    expect(
      fitScale((scale) => {
        tried.push(scale);
        return true;
      }),
    ).toBe(FIT_FLOOR);
    expect(Math.min(...tried)).toBeGreaterThan(FIT_FLOOR);
  });
});

describe("overflowsBox", () => {
  // A one-line title at 80px in a box of line-height 1.1: the theme fonts' glyphs reach a few pixels past the line box.
  it("does not count a single line's glyphs reaching past its line box", () => {
    expect(overflowsBox({ scrollHeight: 92, clientHeight: 88, fontSizePx: 80 })).toBe(false);
    expect(overflowsBox({ scrollHeight: 55, clientHeight: 53, fontSizePx: 48 })).toBe(false);
    // Fonts with taller letters reach further: Sunset's title by 20px at 80px.
    expect(overflowsBox({ scrollHeight: 108, clientHeight: 88, fontSizePx: 80 })).toBe(false);
    expect(overflowsBox({ scrollHeight: 88, clientHeight: 88, fontSizePx: 80 })).toBe(false);
  });

  it("counts a line that wrapped below the box", () => {
    expect(overflowsBox({ scrollHeight: 180, clientHeight: 88, fontSizePx: 80 })).toBe(true);
    expect(overflowsBox({ scrollHeight: 130, clientHeight: 88, fontSizePx: 80 })).toBe(true);
  });

  it("counts a part of the box reaching past its top or bottom, as a tile's text centred in it does", () => {
    const tile = { scrollHeight: 150, clientHeight: 140, fontSizePx: 52 };
    // Three lines of 62px centred in a 140px tile reach 23px past both its edges.
    expect(overflowsBox(tile, [{ top: -23, bottom: 163 }])).toBe(true);
    expect(overflowsBox(tile, [{ top: 8, bottom: 132 }])).toBe(false);
    expect(overflowsBox(tile, [{ top: -0.5, bottom: 140.5 }])).toBe(false);
  });

  it("counts a box whose content is wider than it, as one long word that does not wrap is", () => {
    // An 80-character word at 110px in a title 1640px wide.
    expect(overflowsBox({ scrollHeight: 121, clientHeight: 121, fontSizePx: 110, scrollWidth: 4700, clientWidth: 1640 })).toBe(true);
    // An italic letter's overhang is not a word that does not fit.
    expect(overflowsBox({ scrollHeight: 121, clientHeight: 121, fontSizePx: 110, scrollWidth: 1644, clientWidth: 1640 })).toBe(false);
    expect(overflowsBox({ scrollHeight: 121, clientHeight: 121, fontSizePx: 110, scrollWidth: 1640, clientWidth: 1640 })).toBe(false);
  });

  it("counts a part of the box reaching past its padding at either side, as an answer's long word does", () => {
    // A tile 868px wide with its text between 110px and 798px (its padding keeps the letter and the tick clear).
    const tile = { scrollHeight: 170, clientHeight: 170, fontSizePx: 52, clientWidth: 868, paddingLeft: 110, paddingRight: 70 };
    expect(overflowsBox(tile, [{ top: 50, bottom: 120, left: 110, right: 2380 }])).toBe(true);
    expect(overflowsBox(tile, [{ top: 50, bottom: 120, left: 110, right: 798 }])).toBe(false);
    expect(overflowsBox(tile, [{ top: 50, bottom: 120, left: 300, right: 600 }])).toBe(false);
    expect(overflowsBox(tile, [{ top: 50, bottom: 120, left: 40, right: 600 }])).toBe(true);
  });

  it("leaves a one-line title at its size", () => {
    // The title's box and content both grow with the scale; the glyphs overflow by about 4% of the font size.
    const title = (scale: number) => ({ scrollHeight: Math.ceil(92 * scale), clientHeight: Math.round(88 * scale), fontSizePx: 80 * scale });
    expect(fitScale((scale) => overflowsBox(title(scale)))).toBe(1);
  });
});
