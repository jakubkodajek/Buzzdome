import { describe, expect, it } from "vitest";
import type { Quiz, Slide } from "../types";
import { fontsOfQuiz, mostUsedFonts } from "./fonts";
import { newSlide } from "./slides";

describe("the most used fonts", () => {
  it("are the ones the quiz's texts and text boxes use, the most used first", () => {
    const styled = (font: string): Slide => ({ ...newSlide("billboard", font), style: { headline: { font }, text: { font: "Georgia" } } });
    const boxed: Slide = { ...newSlide("billboard", "b"), layout: [{ kind: "text", text: "A", style: { font: "Impact" }, x: 0, y: 0, w: 200, h: 100 }] };
    const quiz = { slides: [styled("Arial"), styled("Verdana"), boxed], categories: [{ style: { answers: { font: "Tahoma" } } }] } as unknown as Quiz;
    expect(fontsOfQuiz(quiz)).toEqual(["Georgia", "Arial", "Impact", "Tahoma", "Verdana"]);
    expect(fontsOfQuiz(null)).toEqual([]);
  });

  it("put the quiz's before popular ones, only those this computer has", () => {
    expect(mostUsedFonts(["Georgia", "Lost Font"], ["Arial", "Georgia", "Zapfino"])).toEqual(["Georgia", "Arial"]);
    expect(mostUsedFonts([], ["Zapfino"])).toEqual([]);
  });
});
