import { describe, expect, it } from "vitest";
// @ts-expect-error type error without @types/node package
import { readFileSync } from "node:fs";
import { levelFits, levelOf, levelStyle, shownRange, shownSize, storedSize, TEXT_PX, type TextSizing } from "./text-size";

describe("a text's size", () => {
  it("knows how large slide.css draws each text", () => {
    const css = (readFileSync(new URL("../host/slide.css", import.meta.url), "utf8") as string).replace(/\/\*[\s\S]*?\*\//g, "");
    const selectors: Record<TextSizing, string> = {
      title: ".slide-title",
      smallTitle: ".slide-title.small",
      question: ".question-text",
      mediaQuestion: ".question-screen.has-media .question-text",
      text: ".slide-text",
      explanation: ".explanation-text",
      answer: ".answer",
    };
    for (const [sizing, selector] of Object.entries(selectors) as [TextSizing, string][]) {
      const sizes = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
        .filter(([, head]) => head.split(",").some((part: string) => part.trim() === selector))
        .flatMap(([, , body]) => [...body.matchAll(/font-size:\s*calc\((\d+)px \* [^;]*--text-scale/g)].map((m) => Number(m[1])));
      expect(sizes, selector).toEqual([TEXT_PX[sizing]]);
    }
  });

  it("shows as a share of the slide's normal text, so a heading at its theme size reads more than 100 %", () => {
    expect(shownSize(undefined, "text")).toBe(100);
    expect(shownSize(undefined, "title")).toBe(230);
    expect(shownSize(150, "text")).toBe(150);
    expect(shownSize(50, "title")).toBe(115);
  });

  it("is stored as a share of the text's theme size, within what a quiz file holds", () => {
    expect(storedSize(100, "text")).toBeUndefined();
    expect(storedSize(230, "title")).toBeUndefined();
    expect(storedSize(200, "title")).toBe(87);
    expect(storedSize(400, "text")).toBe(200);
    expect(storedSize(10, "title")).toBe(50);
    expect(shownRange("text")).toEqual({ min: 50, max: 200 });
    expect(shownRange("title")).toEqual({ min: 115, max: 455 });
    expect(shownRange("question")).toEqual({ min: 70, max: 275 });
  });
});

describe("a typed size", () => {
  it("reads back as typed, for every text", () => {
    for (const sizing of Object.keys(TEXT_PX) as TextSizing[]) {
      const { min, max } = shownRange(sizing);
      for (let typed = Math.ceil(min / 5) * 5; typed <= max; typed += 5) {
        expect(shownSize(storedSize(typed, sizing), sizing), `${sizing} ${typed}`).toBe(typed);
      }
    }
  });
});

describe("the size box", () => {
  it("steps by 5 from round values, each step changing the size", () => {
    for (const sizing of Object.keys(TEXT_PX) as TextSizing[]) {
      const { min, max } = shownRange(sizing);
      expect(min % 5, sizing).toBe(0);
      expect(max % 5, sizing).toBe(0);
      for (let shown = min; shown + 5 <= max; shown += 5) {
        expect(storedSize(shown + 5, sizing) ?? 100, `${sizing} ${shown}`).toBeGreaterThan(storedSize(shown, sizing) ?? 100);
      }
    }
  });

  it("shows every stored size within its range", () => {
    for (const sizing of Object.keys(TEXT_PX) as TextSizing[]) {
      const { min, max } = shownRange(sizing);
      for (let stored = 50; stored <= 200; stored++) {
        const shown = shownSize(stored, sizing);
        expect(shown >= min && shown <= max, `${sizing} ${stored}: ${shown}`).toBe(true);
      }
    }
  });
});

describe("a text's level", () => {
  it("sets the size of a heading as a share of the normal text, and bold", () => {
    expect(levelStyle("h1", "text", false)).toEqual({ size: 200, bold: true });
    expect(levelStyle("h1", "title", true)).toEqual({ size: 87, bold: undefined });
    expect(levelStyle("normal", "text", false)).toEqual({ size: undefined, bold: undefined });
    expect(levelStyle("normal", "question", true)).toEqual({ size: 73, bold: false });
  });

  it("is offered only where the size fits what a quiz file holds", () => {
    expect(levelFits("normal", "title")).toBe(false);
    expect(levelFits("h4", "title")).toBe(true);
    expect(levelFits("h1", "text")).toBe(true);
  });

  it("is read back from the style it set, the theme's without one, and custom for another", () => {
    expect(levelOf(undefined, "text", false)).toBe("theme");
    for (const level of ["h1", "h2", "h3", "h4"] as const) {
      expect(levelOf(levelStyle(level, "text", false), "text", false)).toBe(level);
      expect(levelOf(levelStyle(level, "title", true), "title", true)).toBe(level);
    }
    expect(levelOf(levelStyle("normal", "question", true), "question", true)).toBe("normal");
    expect(levelOf({ size: 120 }, "text", false)).toBe("custom");
  });
});
