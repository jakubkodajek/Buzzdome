import { describe, expect, it } from "vitest";
import { translator } from "../i18n";
import type { Slide } from "../types";
import { newSlide, setTimer } from "./slides";
import { styleProperties } from "./style-properties";

const t = translator("en");

describe("a question's clock design", () => {
  it("is chosen from every design through its row, the default stored as none", () => {
    let slide: Slide = newSlide("question", "q");
    const choice = () => {
      const value = styleProperties(t, { slide, update: (change) => (slide = change(slide)) }).timer.value;
      if (value?.kind !== "choice") throw new Error("the clock design is a choice");
      return value;
    };
    expect(choice()).toMatchObject({ value: "ring", initial: "ring", options: ["ring", "bar", "digital", "hourglass", "stopwatch"] });
    choice().set("digital");
    expect(slide.style).toEqual({ timer: "digital" });
    expect(choice().value).toBe("digital");
    choice().set("ring");
    expect(slide.style).toBeUndefined();
    expect(styleProperties(t, { slide: setTimer(slide, "bar"), update: () => {} }).timer.value?.value).toBe("bar");
  });
});

describe("a heading's level and size on several slides", () => {
  it("are set for each slide's text at its own size, so each is drawn as the panel says", () => {
    let slides: Slide[] = [newSlide("billboard", "b"), newSlide("question", "q")];
    const rows = () => styleProperties(t, { slide: slides[0], update: (change) => (slides = slides.map(change)) }).look("headline");
    const level = rows().find((row) => row.id === "headline.level")?.value;
    if (level?.kind !== "choice") throw new Error("the level is a choice");
    level.set("h2");
    // 160 % of a slide's 48 px text: 77 px, a 110 px title at 70 %, a 66 px question at 116 %.
    expect(slides.map((s) => s.style?.headline?.size)).toEqual([70, 116]);
    expect(slides.map((s) => styleProperties(t, { slide: s, update: () => {} }).look("headline").find((row) => row.id === "headline.level")?.value?.value)).toEqual(["h2", "h2"]);
  });

  it("offer normal text only where it differs from the theme's look", () => {
    const options = (slide: Slide, part: "headline" | "text") => {
      const value = styleProperties(t, { slide, update: () => {} }).look(part).find((row) => row.id === `${part}.level`)?.value;
      return value?.kind === "choice" ? value.options : [];
    };
    expect(options(newSlide("billboard", "b"), "text")).not.toContain("normal");
    expect(options(newSlide("question", "q"), "headline")).toContain("normal");
  });
});
