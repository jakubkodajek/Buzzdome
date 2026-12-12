// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { measureParts } from "./measure";

/** Gives `element` a drawn box on the screen, as a browser lays it out. */
function drawAt(element: Element, x: number, y: number, w: number, h: number) {
  element.getBoundingClientRect = () => new DOMRect(x, y, w, h);
}

afterEach(() => document.body.replaceChildren());

describe("measuring a question's answers on the canvas", () => {
  it("takes their tiles, not the block that fills the rest of the screen, with the gap a free layout draws", () => {
    const style = document.createElement("style");
    style.textContent = ".free-fit > .answers { row-gap: 34px; padding: 18px 18px 0; }";
    document.head.append(style);
    // A stage drawn at half its size: a stage pixel is half a screen pixel.
    document.body.innerHTML = `<div class="design-area"><div class="stage"><div class="question-screen"><div class="answers">
      <div class="answer"></div><div class="answer"></div><div class="answer"></div><div class="answer"></div></div></div></div></div>`;
    const stage = document.querySelector(".stage")!;
    drawAt(stage, 0, 0, 960, 540);
    // The block takes the screen down to its foot; its tiles only its top.
    drawAt(document.querySelector(".answers")!, 35, 154, 890, 356);
    const tiles = [...document.querySelectorAll(".answer")];
    drawAt(tiles[0], 55, 154, 414, 85);
    drawAt(tiles[1], 492, 154, 414, 85);
    drawAt(tiles[2], 55, 251, 414, 85);
    drawAt(tiles[3], 492, 251, 414, 85);
    const { answers } = measureParts(document.querySelector(".design-area"));
    // In stage pixels: from the first tile less the free layout's room (18), two rows of 170 and the free gap of 34.
    expect(answers).toEqual({ x: 110 - 18, y: 308 - 18, w: 1702 + 36, h: 18 + 2 * 170 + 34 });
    style.remove();
  });
});
